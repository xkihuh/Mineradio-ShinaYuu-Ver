'use strict';

const crypto = require('node:crypto');
const { handleKugouSearch, handleKugouLyric } = require('../kugou-api');
const { handleQishuiSearch, handleQishuiLyric } = require('../qishui-api');

const DEFAULT_TIMEOUT_MS = 3200;
const CACHE_TTL_MS = 30 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 3 * 60 * 1000;
const QQ_MUSICU_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const QQ_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150 Safari/537.36',
  Referer: 'https://y.qq.com/',
  Origin: 'https://y.qq.com',
  Accept: 'application/json, text/plain, */*',
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Number(value) || 0));
}

function normalizeDurationSeconds(value) {
  let duration = Number(value) || 0;
  if (duration > 10000) duration /= 1000;
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokenSet(value) {
  return new Set(normalizeText(value).split(' ').filter(Boolean));
}

function overlapScore(left, right) {
  const a = tokenSet(left);
  const b = tokenSet(right);
  if (!a.size || !b.size) return 0;
  let hits = 0;
  for (const token of a) if (b.has(token)) hits += 1;
  return (2 * hits) / (a.size + b.size);
}

function artistCredits(value) {
  return String(value || '').normalize('NFKC')
    .replace(/\s+[-–—]\s*topic\s*$/iu, '')
    .split(/\s*(?:[,、;；&]|\s+[/x×]\s+|\b(?:feat(?:uring)?|ft)\.?\s+)\s*/iu)
    .map(normalizeText).filter(Boolean);
}

// Strip YouTube packaging only at the edge. Never discard arbitrary bracketed
// content: a version name, mix, live venue or language can identify a recording.
function recordingTitle(value, credits) {
  let title = String(value || '').normalize('NFKC').trim();
  for (const separator of title.matchAll(/[-–—|]/gu)) {
    if (credits.includes(normalizeText(title.slice(0, separator.index)))) {
      title = title.slice(separator.index + 1).trim();
      break;
    }
  }
  const raw = normalizeText(title)
    .replace(/\s+(?:(?:official\s+)?(?:music video|lyrics? video|audio|mv|visuali[sz]er|lyrics?)|official video)(?:\s+(?:hd|4k))?$/u, '');
  // A performer credit may appear in the other provider's artist column.
  const feature = raw.match(/\s+(?:feat(?:uring)?|ft) (.+)$/u);
  return feature && credits.includes(feature[1]) ? raw.slice(0, feature.index) : raw;
}

function recordingIdentityMatches(candidate, target) {
  if (!candidate || !target) return false;
  const candidateIsrc = normalizeText(candidate.isrc).replace(/\s/g, '');
  const targetIsrc = normalizeText(target.isrc).replace(/\s/g, '');
  if (candidateIsrc && targetIsrc && candidateIsrc !== targetIsrc) return false;
  const left = artistCredits(candidate.artist);
  const right = artistCredits(target.artist);
  if (!left.length || !right.length || left[0] !== right[0]) return false;
  if (left.length > 1 && right.length > 1 && !left.slice(1).some(name => right.includes(name))) return false;
  const credits = [...left, ...right];
  const title = recordingTitle(candidate.name || candidate.track || candidate.title, credits);
  const wanted = recordingTitle(target.track || target.name || target.title, credits);
  return !!title && title === wanted;
}

function durationCompatibility(sourceDuration, targetDuration) {
  const source = normalizeDurationSeconds(sourceDuration);
  const target = normalizeDurationSeconds(targetDuration);
  if (!source || !target) return { known: false, compatible: true, delta: 0, ratio: 1 };
  const delta = Math.abs(source - target);
  const ratio = source / target;
  const tolerance = Math.min(2, target * 0.025);
  return {
    known: true,
    compatible: delta <= tolerance,
    delta,
    ratio,
  };
}


function formatLrcTimestamp(totalMs, bracket) {
  const ms = Math.max(0, Math.round(Number(totalMs) || 0));
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${bracket === '<' ? '<' : '['}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}${bracket === '<' ? '>' : ']'}`;
}

function scaleLrcTiming(text, scale) {
  const factor = Number(scale) || 1;
  if (!text || Math.abs(factor - 1) < 0.0001) return String(text || '');
  return String(text).replace(/([\[<])(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?([\]>])/g, (full, open, min, sec, frac, close) => {
    if ((open === '[' && close !== ']') || (open === '<' && close !== '>')) return full;
    const fraction = String(frac || '0');
    const fractionMs = fraction.length === 1 ? Number(fraction) * 100 : (fraction.length === 2 ? Number(fraction) * 10 : Number(fraction.slice(0, 3)));
    const sourceMs = (Number(min) * 60 + Number(sec)) * 1000 + fractionMs;
    return formatLrcTimestamp(sourceMs * factor, open);
  });
}

function scaleMillisecondTiming(text, scale) {
  const factor = Number(scale) || 1;
  if (!text || Math.abs(factor - 1) < 0.0001) return String(text || '');
  return String(text)
    .replace(/^\[(\d+),(\d+)\]/gm, (full, start, duration) => `[${Math.max(0, Math.round(Number(start) * factor))},${Math.max(1, Math.round(Number(duration) * factor))}]`)
    .replace(/\((\d+),(\d+)(,\d+)?\)/g, (full, start, duration, suffix) => `(${Math.max(0, Math.round(Number(start) * factor))},${Math.max(1, Math.round(Number(duration) * factor))}${suffix || ''})`);
}

function scaleTimedPayloadField(text, scale) {
  const raw = String(text || '');
  if (!raw) return '';
  if (/^\[\d+,\d+\]/m.test(raw) || /\(\d+,\d+(?:,\d+)?\)/.test(raw)) return scaleMillisecondTiming(raw, scale);
  if (/^[\s\S]*?[\[<]\d{1,3}:\d{1,2}/m.test(raw)) return scaleLrcTiming(raw, scale);
  return raw;
}

function calibrateTimedPayload(best, useTiming, targetDuration) {
  const sourceDuration = normalizeDurationSeconds(best && best.candidate && best.candidate.duration || 0);
  const target = normalizeDurationSeconds(targetDuration);
  const confidence = Number(best && best.confidence || 0);
  const duration = best && best.durationMatch || durationCompatibility(sourceDuration, target);
  const scale = sourceDuration > 0 && target > 0 ? target / sourceDuration : 1;
  const eligible = !!useTiming
    && confidence >= 92
    && duration && duration.compatible
    && sourceDuration > 0 && target > 0
    && scale >= 0.975 && scale <= 1.025
    && Math.abs(target - sourceDuration) >= 0.35;
  if (!eligible) {
    return {
      lyric: String(best && best.lyric || ''),
      tlyric: String(best && best.tlyric || ''),
      yrc: String(best && (best.yrc || best.qrc) || ''),
      qrc: String(best && best.qrc || ''),
      ytlrc: String(best && best.ytlrc || ''),
      romalrc: String(best && (best.romalrc || best.roma) || ''),
      yromalrc: String(best && best.yromalrc || ''),
      timingCalibration: { applied: false, scale: 1, sourceDuration, targetDuration: target },
    };
  }
  return {
    lyric: scaleTimedPayloadField(best.lyric, scale),
    tlyric: scaleTimedPayloadField(best.tlyric, scale),
    yrc: scaleTimedPayloadField(best.yrc || best.qrc, scale),
    qrc: scaleTimedPayloadField(best.qrc, scale),
    ytlrc: scaleTimedPayloadField(best.ytlrc, scale),
    romalrc: scaleTimedPayloadField(best.romalrc || best.roma, scale),
    yromalrc: scaleTimedPayloadField(best.yromalrc, scale),
    timingCalibration: {
      applied: true,
      scale: Number(scale.toFixed(6)),
      sourceDuration,
      targetDuration: target,
      durationDelta: Number((target - sourceDuration).toFixed(3)),
    },
  };
}

function scoreCandidate(candidate, target) {
  const duration = durationCompatibility(candidate && candidate.duration, target && target.duration);
  if (!duration.compatible || !recordingIdentityMatches(candidate, target)) {
    return { score: -Infinity, confidence: 0, duration };
  }
  // Rank only candidates that passed every identity check. A timed transcript
  // or exact album title cannot make up for an unrelated performer or edition.
  let score = 80;
  if (candidate.isrc && target.isrc) score += 30;
  if (duration.known) score += 20 - duration.delta * 3;
  if (candidate.album && target.album) score += overlapScore(candidate.album, target.album) * 3;
  if (candidate.hasWordTiming) score += 2;
  else if (candidate.hasSyncedLyrics) score += 1;
  return { score, confidence: clamp(Math.round(score), 0, 100), duration };
}

function parseJsonText(text) {
  const raw = String(text || '').trim().replace(/^callback\(([^]*)\);?$/, '$1');
  return JSON.parse(raw);
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');
}

function decodeQQLyricText(text) {
  let raw = decodeHtmlEntities(String(text || '').trim());
  if (!raw) return '';
  const compact = raw.replace(/\s+/g, '');
  const looksBase64 = compact.length >= 8 && compact.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(compact);
  if (looksBase64 && !/^\s*\[/.test(raw)) {
    try {
      const decoded = Buffer.from(compact, 'base64').toString('utf8').replace(/^\uFEFF/, '');
      if (decoded && (decoded.includes('[') || /\p{L}/u.test(decoded))) raw = decoded;
    } catch (_) {}
  }
  return decodeHtmlEntities(raw).replace(/\r\n/g, '\n').trim();
}

function normalizeQrcToYrc(text) {
  // QQ puts timestamps *after* each token. The player reads NetEase-style
  // prefix cues and would otherwise lose the first word and shift the rest.
  const lines = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const row = line.trim().match(/^(\[\d+,\d+\])(.+)$/);
    if (!row) continue;
    const body = row[2].replace(/\((\d+),(\d+)\)/g, '($1,$2,0)');
    if (/^\(\d+,\d+,\d+\)/.test(body)) {
      lines.push(row[1] + body);
      continue;
    }
    let offset = 0;
    let converted = '';
    for (const cue of body.matchAll(/\(\d+,\d+,\d+\)/g)) {
      converted += cue[0] + body.slice(offset, cue.index);
      offset = cue.index + cue[0].length;
    }
    lines.push(row[1] + converted + body.slice(offset));
  }
  return lines.join('\n');
}

function lyricTextWithoutTiming(payload) {
  const raw = String(payload && (payload.plainLyric || payload.lyric || payload.yrc || payload.qrc) || '');
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim()
      .replace(/^(?:\[(?:\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?|\d+,\d+)\])+/g, '')
      .replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '')
      .replace(/\(\d+,\d+(?:,\d+)?\)/g, '')
      .trim())
    .filter((line) => line && !/^\[(ar|al|ti|by|offset|length|re|ve):/i.test(line) && !/^\{.*\}$/.test(line))
    .join('\n');
}

function validLyricTimeline(text, durationSeconds, wordTimed = false, allowLineOnly = false) {
  const duration = normalizeDurationSeconds(durationSeconds);
  const limit = duration ? duration * 1000 : Infinity;
  let last = -1;
  const starts = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!/^\[\d/.test(line)) continue;
    const row = wordTimed
      ? line.match(/^\[(\d+),(\d+)\](.*)$/)
      : line.match(/^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\](.*)$/);
    if (!row || (!wordTimed && Number(row[2]) >= 60)) return false;
    const start = wordTimed ? Number(row[1]) :
      (Number(row[1]) * 60 + Number(row[2])) * 1000 + Number((row[3] || '').padEnd(3, '0'));
    const body = wordTimed ? row[3] : row[4];
    const cueText = lyricTextWithoutTiming({ lyric: body });
    if (!/[\p{L}\p{N}]/u.test(cueText)) continue;
    if (!Number.isSafeInteger(start) || start < last || start >= limit) return false;
    if (!wordTimed) {
      // A repeated line may have multiple leading time tags. Validate all
      // of them but compare only the first tag to the next row's start.
      for (const next of body.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)) {
        const position = (Number(next[1]) * 60 + Number(next[2])) * 1000 + Number((next[3] || '').padEnd(3, '0'));
        if (Number(next[2]) >= 60 || position < start || position >= limit) return false;
        starts.add(position);
      }
    } else {
      const end = start + Number(row[2]);
      if (!Number.isSafeInteger(end) || end <= start || end > limit + 500) return false;
      let previous = -1;
      for (const cue of body.matchAll(/\((\d+),(\d+)(?:,\d+)?\)/g)) {
        const t = Number(cue[1]);
        // Both absolute and line-relative offsets occur in karaoke data.
        const absolute = t < start - 500 ? start + t : t;
        if (absolute < previous || absolute < start - 500 || Number(cue[2]) <= 0 ||
            absolute >= end || absolute + Number(cue[2]) > Math.min(end, limit) + 500) return false;
        previous = absolute;
      }
      // YouTube captions can mix line-only and word-timed rows.
      if (previous < 0 && (!allowLineOnly || /\(\d+,/.test(body))) return false;
    }
    starts.add(start);
    last = start;
  }
  return starts.size >= 2;
}

function withTimeout(promise, timeoutMs, code) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(code || 'CROSS_PROVIDER_TIMEOUT');
        error.code = code || 'CROSS_PROVIDER_TIMEOUT';
        reject(error);
      }, Math.max(1000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
    }),
  ]).finally(() => clearTimeout(timer));
}

function qqSearchSign(text) {
  const hash = crypto.createHash('sha1').update(text).digest('hex');
  const part1 = [23, 14, 6, 36, 16, 40, 7, 19].map((index) => hash[index]).join('');
  const part2 = [16, 1, 32, 12, 19, 27, 8, 5].map((index) => hash[index]).join('');
  const scramble = [89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179];
  const bytes = scramble.map((value, index) => value ^ parseInt(hash.slice(index * 2, index * 2 + 2), 16));
  const middle = Buffer.from(bytes).toString('base64').replace(/[\\/+=]/g, '');
  return `zzc${part1}${middle}${part2}`.toLowerCase();
}

function mapQQArtists(raw) {
  return (Array.isArray(raw) ? raw : []).map((item) => String(item && (item.name || item.title) || '').trim()).filter(Boolean);
}

function mapQQTrack(raw) {
  const track = raw && (raw.track_info || raw.songInfo || raw.songinfo || raw.song) || raw || {};
  const artists = mapQQArtists(track.singer);
  const album = track.album || {};
  const mid = String(track.mid || track.songmid || '').trim();
  return {
    provider: 'qq',
    id: String(track.id || ''),
    mid,
    name: String(track.title || track.name || '').trim(),
    artist: artists.join(' / '),
    album: String(album.name || album.title || '').trim(),
    duration: (Number(track.interval) || 0),
    isrc: String(track.isrc || '').trim(),
  };
}

function createDefaultQQAdapter(options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch;
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;
  const requestTimeoutMs = Math.min(2400, timeoutMs);
  if (typeof fetchImpl !== 'function') throw new Error('FETCH_UNAVAILABLE');

  async function requestText(url, init = {}, timeout = requestTimeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1000, timeout));
    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      if (!response.ok) throw new Error(`QQ_HTTP_${response.status}`);
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function musicu(payload) {
    const body = JSON.stringify(payload);
    const text = await requestText(QQ_MUSICU_URL, {
      method: 'POST',
      headers: { ...QQ_HEADERS, 'Content-Type': 'application/json;charset=UTF-8' },
      body,
    });
    return parseJsonText(text);
  }

  async function search(query, limit = 8) {
    const payload = {
      comm: {
        ct: '11', cv: '14090508', v: '14090508', tmeAppID: 'qqmusic',
        phonetype: 'EBG-AN10', os_ver: '12', OpenUDID: '0', QIMEI36: '0',
        udid: '0', chid: '0', aid: '0', oaid: '0', taid: '0', tid: '0',
        wid: '0', uid: '0', sid: '0', modeSwitch: '6', teenMode: '0',
        ui_mode: '2', nettype: '1020',
      },
      req: {
        module: 'music.search.SearchCgiService',
        method: 'DoSearchForQQMusicMobile',
        param: {
          search_type: 0,
          searchid: `${Date.now()}${String(Math.random()).slice(2, 8)}`,
          query,
          page_num: 1,
          num_per_page: Math.max(1, Math.min(12, Number(limit) || 8)),
          highlight: 0,
          nqc_flag: 0,
          multi_zhida: 0,
          cat: 2,
          grp: 1,
          sin: 0,
          sem: 0,
        },
      },
    };
    const body = JSON.stringify(payload);
    const response = await requestText(`${QQ_MUSICU_URL}?sign=${qqSearchSign(body)}`, {
      method: 'POST',
      headers: {
        'User-Agent': 'QQMusic 14090508(android 12)',
        'Content-Type': 'application/json',
      },
      body,
    });
    const json = parseJsonText(response);
    const data = json && json.req && json.req.data;
    const block = data && (data.body || data);
    const items = block && (block.item_song || block.song && block.song.list || block.list);
    return (Array.isArray(items) ? items : []).map(mapQQTrack).filter((item) => item.mid && item.name);
  }

  async function lyrics(candidate) {
    const mid = String(candidate && candidate.mid || '').trim();
    const id = Number(String(candidate && candidate.id || '').replace(/\D/g, '')) || 0;
    if (!mid && !id) return null;
    let lyric = '';
    let tlyric = '';
    let qrc = '';
    let roma = '';
    let source = 'qq-musicu';
    try {
      const param = {};
      if (mid) param.songMID = mid;
      if (id) param.songID = id;
      const json = await musicu({
        comm: { ct: 24, cv: 0 },
        lyric: {
          module: 'music.musichallSong.PlayLyricInfo',
          method: 'GetPlayLyricInfo',
          param,
        },
      });
      const data = json && json.lyric && json.lyric.data;
      lyric = decodeQQLyricText(data && data.lyric);
      tlyric = decodeQQLyricText(data && data.trans);
      qrc = decodeQQLyricText(data && data.qrc);
      roma = decodeQQLyricText(data && data.roma);
    } catch (_) {}

    if (!lyric && mid) {
      const url = new URL('https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg');
      const params = {
        songmid: mid, songtype: '0', format: 'json', nobase64: '1', g_tk: '5381',
        loginUin: '0', hostUin: '0', inCharset: 'utf8', outCharset: 'utf-8',
        notice: '0', platform: 'yqq.json', needNewCode: '0',
      };
      Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
      try {
        const body = parseJsonText(await requestText(url.toString(), { headers: QQ_HEADERS }));
        lyric = decodeQQLyricText(body && body.lyric);
        tlyric = decodeQQLyricText(body && (body.trans || body.tlyric)) || tlyric;
        source = 'qq-legacy';
      } catch (_) {}
    }
    const yrc = normalizeQrcToYrc(qrc);
    return {
      provider: 'qq',
      lyric,
      tlyric,
      yrc,
      qrc,
      romalrc: roma,
      source,
    };
  }

  return { search, lyrics };
}

function createDefaultNeteaseAdapter(options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch;
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;
  const requestTimeoutMs = Math.min(2400, timeoutMs);
  if (typeof fetchImpl !== 'function') throw new Error('FETCH_UNAVAILABLE');
  const headers = {
    'User-Agent': options.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150 Safari/537.36',
    Referer: 'https://music.163.com/',
    Origin: 'https://music.163.com',
    Accept: 'application/json, text/plain, */*',
    Cookie: 'os=pc; appver=2.10.13; channel=netease;',
  };

  async function requestJson(url, init = {}, timeout = requestTimeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1000, timeout));
    try {
      const response = await fetchImpl(url, {
        ...init,
        headers: { ...headers, ...(init.headers || {}) },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`NETEASE_HTTP_${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function mapSong(song) {
    song = song || {};
    const artists = song.ar || song.artists || [];
    const album = song.al || song.album || {};
    return {
      provider: 'netease',
      id: String(song.id || ''),
      name: String(song.name || '').trim(),
      artist: (Array.isArray(artists) ? artists : []).map((item) => item && item.name).filter(Boolean).join(' / '),
      album: String(album.name || '').trim(),
      duration: normalizeDurationSeconds(Number(song.dt || song.duration || 0) / 1000),
      isrc: String(song.isrc || song.resourceState && song.resourceState.isrc || '').trim(),
    };
  }

  async function search(query, limit = 8) {
    const count = Math.max(1, Math.min(12, Number(limit) || 8));
    const encoded = encodeURIComponent(String(query || '').trim());
    if (!encoded) return [];
    const endpoints = [
      `https://music.163.com/api/search/get/web?csrf_token=&s=${encoded}&type=1&offset=0&total=true&limit=${count}`,
      `https://music.163.com/api/cloudsearch/pc?s=${encoded}&type=1&offset=0&limit=${count}`,
    ];
    for (const endpoint of endpoints) {
      try {
        const body = await requestJson(endpoint);
        const songs = body && body.result && body.result.songs;
        const mapped = (Array.isArray(songs) ? songs : []).map(mapSong).filter((item) => item.id && item.name);
        if (mapped.length) return mapped;
      } catch (_) {}
    }
    try {
      const form = new URLSearchParams({
        s: String(query || ''),
        type: '1',
        offset: '0',
        total: 'true',
        limit: String(count),
      });
      const body = await requestJson('https://music.163.com/api/search/get/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: form,
      });
      const songs = body && body.result && body.result.songs;
      return (Array.isArray(songs) ? songs : []).map(mapSong).filter((item) => item.id && item.name);
    } catch (_) {
      return [];
    }
  }

  function nodeLyric(body, key) {
    const value = body && body[key];
    if (typeof value === 'string') return value;
    return value && typeof value.lyric === 'string' ? value.lyric : '';
  }

  async function lyrics(candidate) {
    const id = String(candidate && candidate.id || '').trim();
    if (!/^\d+$/.test(id)) return null;
    const params = `id=${encodeURIComponent(id)}&cp=false&lv=-1&kv=-1&tv=-1&rv=-1&yv=-1&ytv=-1&yrv=-1`;
    const endpoints = [
      `https://interface3.music.163.com/api/song/lyric?${params}`,
      `https://music.163.com/api/song/lyric?${params}`,
    ];
    let body = null;
    let source = 'netease-public-lyric';
    for (const endpoint of endpoints) {
      try {
        const candidateBody = await requestJson(endpoint);
        if (candidateBody && (nodeLyric(candidateBody, 'lrc') || nodeLyric(candidateBody, 'yrc') || nodeLyric(candidateBody, 'klyric'))) {
          body = candidateBody;
          source = endpoint.includes('interface3') ? 'netease-interface3-lyric' : 'netease-public-lyric';
          break;
        }
      } catch (_) {}
    }
    if (!body) return null;
    const yrc = nodeLyric(body, 'yrc') || nodeLyric(body, 'klyric');
    return {
      provider: 'netease',
      lyric: nodeLyric(body, 'lrc'),
      tlyric: nodeLyric(body, 'tlyric'),
      yrc,
      ytlrc: nodeLyric(body, 'ytlrc'),
      romalrc: nodeLyric(body, 'romalrc'),
      yromalrc: nodeLyric(body, 'yromalrc'),
      source,
    };
  }

  return { search, lyrics };
}


function createDefaultKugouAdapter(options = {}) {
  const cookie = String(options.cookie || process.env.KUGOU_COOKIE || '');
  async function search(query, limit = 8) {
    const rows = await handleKugouSearch(String(query || ''), Math.max(1, Math.min(12, Number(limit) || 8)), cookie, 0);
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      ...row,
      provider: 'kugou',
      id: String(row.id || row.hash || row.fileHash || ''),
      hash: String(row.hash || row.fileHash || row.id || ''),
      albumAudioId: String(row.albumAudioId || row.album_audio_id || row.mixSongId || ''),
      duration: normalizeDurationSeconds(row.duration || 0),
      hasSyncedLyrics: true,
    })).filter((row) => row.id && row.name);
  }
  async function lyrics(candidate) {
    const hash = String(candidate && (candidate.hash || candidate.fileHash || candidate.id) || '').trim();
    if (!hash) return null;
    const duration = normalizeDurationSeconds(candidate && candidate.duration || 0);
    const payload = await handleKugouLyric(
      hash,
      String(candidate && (candidate.albumAudioId || candidate.album_audio_id || candidate.mixSongId) || ''),
      duration
    );
    if (!payload) return null;
    return {
      provider: 'kugou',
      lyric: String(payload.lyric || ''),
      tlyric: String(payload.tlyric || payload.trans || ''),
      yrc: String(payload.yrc || ''),
      qrc: String(payload.qrc || ''),
      plainLyric: String(payload.plainLyric || ''),
      source: String(payload.source || 'kugou-lyric'),
    };
  }
  return { search, lyrics };
}

function createDefaultQishuiAdapter(options = {}) {
  const cookie = String(options.cookie || process.env.QISHUI_COOKIE || '');
  async function search(query, limit = 8) {
    const result = await handleQishuiSearch(String(query || ''), Math.max(1, Math.min(12, Number(limit) || 8)), cookie, 0);
    const rows = result && Array.isArray(result.songs) ? result.songs : [];
    return rows.map((row) => ({
      ...row,
      provider: 'qishui',
      id: String(row.id || row.trackId || row.mediaId || ''),
      duration: normalizeDurationSeconds(row.duration || row.durationMs || row.duration_ms || 0),
      hasSyncedLyrics: true,
    })).filter((row) => row.id && row.name);
  }
  async function lyrics(candidate) {
    const id = String(candidate && (candidate.id || candidate.trackId || candidate.mediaId) || '').trim();
    if (!id) return null;
    const payload = await handleQishuiLyric(id, cookie);
    if (!payload) return null;
    return {
      provider: 'qishui',
      lyric: String(payload.lyric || ''),
      tlyric: String(payload.tlyric || payload.trans || ''),
      yrc: String(payload.yrc || ''),
      qrc: String(payload.qrc || ''),
      plainLyric: String(payload.plainLyric || ''),
      source: String(payload.source || 'qishui-lyric'),
    };
  }
  return { search, lyrics };
}

function searchQueries(target) {
  const output = [];
  const seen = new Set();
  const add = (value) => {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    const key = normalizeText(text);
    if (!text || !key || seen.has(key)) return;
    seen.add(key);
    output.push(text);
  };
  if (target.isrc) add(target.isrc);
  add(`${target.track} ${target.artist}`);
  add(`${target.track} ${String(target.artist || '').split(/\s*(?:\/|,|&|;| feat\.? | ft\.? )\s*/i)[0] || ''}`);
  add(target.track);
  return output.slice(0, 3);
}

function createBroker(options = {}) {
  const logger = options.logger || console;
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;
  const cache = new Map();
  const inFlight = new Map();
  const adapters = {
    netease: options.neteaseAdapter || createDefaultNeteaseAdapter({ fetch: options.fetch, timeoutMs, userAgent: options.userAgent }),
    qq: options.qqAdapter || createDefaultQQAdapter({ fetch: options.fetch, timeoutMs }),
    kugou: options.kugouAdapter || createDefaultKugouAdapter({ timeoutMs, cookie: options.kugouCookie }),
    qishui: options.qishuiAdapter || createDefaultQishuiAdapter({ timeoutMs, cookie: options.qishuiCookie }),
  };

  function cacheKey(target, context, providers, fast) {
    // A music track can also be selected as an MV, which has a different clock.
    return JSON.stringify([target, context.playbackProvider, context.youtubeSourceType, context.language, providers, fast]);
  }

  async function bestFromProvider(providerName, adapter, target, context = {}) {
    const fast = !!context.fast;
    const candidates = [];
    const seen = new Set();
    // An ISRC-only query can be empty on QQ or NetEase. Try the full title
    // and artist as well, within the existing per-provider timeout.
    for (const query of searchQueries(target).slice(0, fast && !target.isrc ? 1 : 2)) {
      let rows = [];
      try { rows = await withTimeout(adapter.search(query, fast ? 6 : 8), Math.min(fast ? 1700 : 3000, timeoutMs), `${providerName.toUpperCase()}_SEARCH_TIMEOUT`); }
      catch (error) {
        logger.warn && logger.warn(`[CrossLyrics:${providerName}] search failed:`, error.message || error);
      }
      for (const candidate of Array.isArray(rows) ? rows : []) {
        if (!candidate || !candidate.name) continue;
        const key = String(candidate.id || candidate.mid || `${candidate.name}|${candidate.artist}|${candidate.duration}`);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const scored = scoreCandidate(candidate, target);
        if (scored.confidence) candidates.push({ candidate, ...scored });
      }
      if (candidates.some((item) => item.confidence >= 92 && item.duration.compatible)) break;
    }

    const ranked = candidates.sort((a, b) => b.score - a.score).slice(0, fast ? 3 : 5);
    let textFallback = null;
    for (const item of ranked) {
      let payload = null;
      try { payload = await withTimeout(adapter.lyrics(item.candidate), Math.min(fast ? 1700 : 2600, timeoutMs), `${providerName.toUpperCase()}_LYRIC_TIMEOUT`); }
      catch (error) {
        logger.warn && logger.warn(`[CrossLyrics:${providerName}] lyric failed:`, error.message || error);
      }
      if (!payload) continue;
      const plainLyric = lyricTextWithoutTiming(payload);
      if (!plainLyric) continue;
      const sourceDuration = item.candidate.duration;
      const qrc = normalizeQrcToYrc(payload.qrc);
      const yrc = validLyricTimeline(payload.yrc, sourceDuration, true) ? payload.yrc
        : validLyricTimeline(qrc, sourceDuration, true) ? qrc : '';
      const synced = validLyricTimeline(payload.lyric, sourceDuration);
      const timingSafe = item.confidence >= 86 && item.duration.known && item.duration.compatible && !!(yrc || synced);
      const result = {
        ...payload,
        lyric: synced ? payload.lyric : '',
        tlyric: validLyricTimeline(payload.tlyric, sourceDuration) ? payload.tlyric : '',
        ytlrc: validLyricTimeline(payload.ytlrc, sourceDuration, true) ? payload.ytlrc : '',
        yrc,
        qrc: qrc && yrc === qrc ? payload.qrc : '',
        provider: providerName,
        plainLyric,
        candidate: item.candidate,
        confidence: item.confidence,
        timingSafe,
        hasWordTiming: !!yrc,
        hasSyncedLyrics: synced,
        durationMatch: item.duration,
      };
      if (timingSafe) return result;
      if (!textFallback) textFallback = result;
    }
    return textFallback;
  }

  async function find(input = {}, context = {}) {
    const target = {
      track: String(input.track || input.name || '').trim(),
      artist: String(input.artist || '').trim(),
      album: String(input.album || '').trim(),
      duration: normalizeDurationSeconds(input.duration || Number(input.durationMs || 0) / 1000),
      isrc: String(input.isrc || '').trim(),
    };
    if (!target.track || !target.artist) return null;

    const providerOrder = ['qq', 'netease', 'kugou', 'qishui'];
    const providers = Array.isArray(context.providers) && context.providers.length
      ? context.providers.filter((name) => providerOrder.includes(name))
      : providerOrder;
    const fast = !!context.fast || String(context.playbackProvider || '') === 'spotify';
    const key = cacheKey(target, context, providers, fast);
    const cached = cache.get(key);
    if (cached) {
      const ttl = cached.value ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS;
      if (Date.now() - cached.at < ttl) return cached.value ? { ...cached.value, cacheHit: true } : null;
      cache.delete(key);
    }
    if (inFlight.has(key)) return inFlight.get(key);

    const job = (async () => {
      let resolvePreferred;
      let preferredResolved = false;
      const preferredResult = new Promise((resolve) => { resolvePreferred = resolve; });
      const completed = [];
      const providerTimeout = fast ? Math.min(2200, timeoutMs) : timeoutMs;
      const jobs = providers.map((name) => withTimeout(
        bestFromProvider(name, adapters[name], target, { fast }),
        providerTimeout,
        `${name.toUpperCase()}_BROKER_TIMEOUT`
      ).then((value) => {
        if (value) completed.push(value);
        // A synchronized duration-compatible QQ/NetEase match can be used
        // immediately. Spotify asks for this fast path so it never waits for a
        // slower sibling provider after a correct result is already ready.
        if (!preferredResolved && value && value.timingSafe && value.confidence >= 86 &&
            value.durationMatch && value.durationMatch.compatible) {
          preferredResolved = true;
          resolvePreferred(value);
        }
        return value;
      }).catch((error) => {
        logger.warn && logger.warn(`[CrossLyrics:${name}] broker failed:`, error.message || error);
        return null;
      }));
      const settledPromise = Promise.all(jobs);
      const preferredWindowMs = fast ? 850 : 1500;
      let waitTimer;
      const fastResult = await Promise.race([
        preferredResult,
        settledPromise.then(() => null),
        new Promise((resolve) => { waitTimer = setTimeout(() => resolve(null), preferredWindowMs); }),
      ]).finally(() => clearTimeout(waitTimer));
      let results = fastResult ? [fastResult] : [];
      if (!results.length) {
        const completion = await Promise.race([
          preferredResult.then((value) => ({ type: 'preferred', value })),
          settledPromise.then((values) => ({ type: 'settled', values })),
          new Promise((resolve) => { waitTimer = setTimeout(() => resolve({ type: 'timeout' }), fast ? 1450 : timeoutMs); }),
        ]).finally(() => clearTimeout(waitTimer));
        if (completion.type === 'preferred' && completion.value) results = [completion.value];
        else if (completion.type === 'settled') results = completion.values.filter(Boolean);
        else results = completed.slice();
      }

      const providerPriority = new Map(providers.map((name, index) => [name, index]));
      results.sort((a, b) => {
        if (a.timingSafe !== b.timingSafe) return a.timingSafe ? -1 : 1;
        if (a.hasWordTiming !== b.hasWordTiming) return a.hasWordTiming ? -1 : 1;
        const confidenceDelta = Number(b.confidence || 0) - Number(a.confidence || 0);
        if (Math.abs(confidenceDelta) > 3) return confidenceDelta;
        return (providerPriority.get(a.provider) ?? 99) - (providerPriority.get(b.provider) ?? 99);
      });
      const best = results[0] || null;
      if (!best || best.confidence < 70) {
        cache.set(key, { at: Date.now(), value: null });
        return null;
      }

      const playbackProvider = String(context.playbackProvider || '').trim();
      const youtubeSourceType = String(context.youtubeSourceType || '').trim();
      const allowForeignTiming = playbackProvider !== 'youtube' || youtubeSourceType !== 'video';
      const useTiming = allowForeignTiming && best.timingSafe;
      const sourceDuration = normalizeDurationSeconds(best.candidate && best.candidate.duration || 0);
      const calibrated = calibrateTimedPayload(best, useTiming, target.duration);
      const result = {
        lyric: useTiming ? calibrated.lyric : '',
        tlyric: useTiming ? calibrated.tlyric : '',
        yrc: useTiming ? calibrated.yrc : '',
        qrc: useTiming ? calibrated.qrc : '',
        ytlrc: useTiming ? calibrated.ytlrc : '',
        romalrc: useTiming ? calibrated.romalrc : '',
        yromalrc: useTiming ? calibrated.yromalrc : '',
        plainLyric: String(best.plainLyric || ''),
        source: `${best.provider}-${useTiming ? (best.hasWordTiming ? 'word-timed' : 'line-timed') : 'text'}`,
        lyricTextProvider: best.provider,
        translationProvider: useTiming && (best.tlyric || best.ytlrc) ? best.provider : '',
        timingProvider: useTiming ? `${best.provider}-${best.hasWordTiming ? 'word' : 'line'}` : '',
        playbackProvider,
        exactTrackMatch: best.confidence >= 92 && best.durationMatch.known && best.durationMatch.compatible,
        confidence: best.confidence,
        timingSafe: useTiming,
        sourceDuration,
        targetDuration: target.duration,
        timingCalibration: calibrated.timingCalibration,
        match: {
          provider: best.provider,
          id: best.candidate && (best.candidate.id || best.candidate.mid) || '',
          track: best.candidate && best.candidate.name || '',
          artist: best.candidate && best.candidate.artist || '',
          album: best.candidate && best.candidate.album || '',
          duration: sourceDuration,
          score: best.confidence,
          durationDelta: best.durationMatch.delta,
          timingSafe: useTiming,
        },
        broker: {
          providersTried: providers,
          selected: best.provider,
          useForeignTiming: useTiming,
          youtubeVideoTextOnly: playbackProvider === 'youtube' && youtubeSourceType === 'video',
          fast,
        },
      };
      cache.set(key, { at: Date.now(), value: result });
      return { ...result };
    })().finally(() => {
      if (inFlight.get(key) === job) inFlight.delete(key);
    });
    inFlight.set(key, job);
    return job;
  }

  return { find, scoreCandidate, clearCache: () => cache.clear() };
}

module.exports = {
  createBroker,
  createDefaultNeteaseAdapter,
  createDefaultQQAdapter,
  createDefaultKugouAdapter,
  createDefaultQishuiAdapter,
  normalizeText,
  recordingIdentityMatches,
  validLyricTimeline,
  normalizeQrcToYrc,
  lyricTextWithoutTiming,
  scoreCandidate,
  durationCompatibility,
  scaleLrcTiming,
  scaleMillisecondTiming,
  calibrateTimedPayload,
};
