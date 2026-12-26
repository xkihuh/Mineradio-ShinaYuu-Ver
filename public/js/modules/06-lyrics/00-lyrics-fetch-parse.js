function hasUsableLyricLines(lines) {
  return (Array.isArray(lines) ? lines : []).some(function (line) {
    return line && !line.fallback && !isNoLyricText(line.text);
  });
}
var lyricQueuePrefetchTimer = 0;
var lyricQueuePrefetchToken = 0;
var lyricQueuePrefetchBusy = false;
var lyricQueuePrefetchKeys = {};
function lyricTranslationTextFromAliases(source) {
  source = source || {};
  return source.tlyric || source.trans || source.translatedLyric || source.translation || source.translated_lyric || '';
}
function lyricEndpointForSong(songOrId) {
  var song = (songOrId && typeof songOrId === 'object') ? songOrId : { id: songOrId };
  var provider = typeof songProviderKey === 'function' ? songProviderKey(song) : (song.source || song.provider || 'youtube');
  if (provider === 'local') {
    return '/api/local/lyrics?id=' + encodeURIComponent(song.localKey || song.id || song.providerSongId || '');
  }
  if (provider === 'spotify') {
    var exactSpotifyId = song.currentTrackId || song.actualSpotifyId || song.spotifyId || song.providerSongId || song.id || '';
    return '/api/spotify/lyric?id=' + encodeURIComponent(exactSpotifyId) +
      '&track=' + encodeURIComponent(song.name || song.title || '') + '&artist=' + encodeURIComponent(song.artist || '') +
      '&album=' + encodeURIComponent(song.album || '') + '&duration=' + encodeURIComponent(lyricSongDurationSeconds(song) || '') +
      '&currentTrackId=' + encodeURIComponent(song.currentTrackId || song.actualSpotifyId || song.spotifyId || '') + '&language=' + encodeURIComponent(window.appLanguage || 'vi');
  }
  var youtubeId = song.youtubeId || song.videoId || song.id || song.mid || song.songmid || '';
  var mid = song.youtubeId || song.videoId || song.mid || song.songmid || song.id || '';
  var sourceType = provider === 'youtube-video' ? 'video' : (song.youtubeSourceType || song.sourceType || 'music');
  var endpoint = provider === 'youtube-video' ? '/api/youtube-video/lyric' : '/api/youtube-music/lyric';
  return endpoint + '?mid=' + encodeURIComponent(mid) + '&id=' + encodeURIComponent(youtubeId) +
    '&track=' + encodeURIComponent(song.name || song.title || '') + '&artist=' + encodeURIComponent(song.artist || '') +
    '&album=' + encodeURIComponent(song.album || '') + '&duration=' + encodeURIComponent(lyricSongDurationSeconds(song) || '') +
    '&sourceType=' + encodeURIComponent(sourceType) + '&language=' + encodeURIComponent(window.appLanguage || 'vi');
}

function lyricRecordingKey(song) {
  song = song || {};
  var provider = typeof songProviderKey === 'function' ? songProviderKey(song) : (song.source || song.provider || 'youtube');
  var id = provider === 'spotify'
    ? (song.currentTrackId || song.actualSpotifyId || song.spotifyId || song.providerSongId || song.id)
    : provider === 'local' ? (song.localKey || song.id || song.providerSongId)
      : (song.youtubeId || song.videoId || song.mid || song.songmid || song.id || song.hash);
  var variant = provider === 'youtube-video' ? 'video' : (song.youtubeSourceType || song.sourceType || '');
  return JSON.stringify([provider, variant, String(id || ''), window.appLanguage || 'vi']);
}
function persistentLyricCacheKey(song) {
  song = song || {};
  var artist = song.artist || song.singer || song.artists || '';
  return JSON.stringify(['lyrics-v2', lyricRecordingKey(song), song.name || song.title || '', artist,
    song.album || '', Math.round(lyricSongDurationSeconds(song))]);
}

function readPersistentLyricCache(song) {
  if (!window.desktopWindow || typeof window.desktopWindow.readLyricCache !== 'function') return Promise.resolve(null);
  return window.desktopWindow.readLyricCache(persistentLyricCacheKey(song)).then(function (result) {
    return result && result.ok && result.hit && result.payload ? result.payload : null;
  }).catch(function () { return null; });
}

function writePersistentLyricCache(song, payload) {
  if (!window.desktopWindow || typeof window.desktopWindow.writeLyricCache !== 'function' || !payload || typeof payload !== 'object') return;
  window.desktopWindow.writeLyricCache(persistentLyricCacheKey(song), payload).catch(function () {});
}

function lyricQueuePrefetchCandidate(song) {
  if (!song || song.type === 'podcast' || song.type === 'local' || song.source === 'local' || song.localUrl) return false;
  return !!(song.id || song.mid || song.songmid || song.hash || song.name || song.title);
}

function nextQueueLyricPrefetchSong(fromIndex) {
  if (!Array.isArray(playQueue) || playQueue.length < 2) return null;
  var total = playQueue.length;
  var from = isFinite(Number(fromIndex)) ? Math.round(Number(fromIndex)) : currentIdx;
  for (var step = 1; step < total; step++) {
    var index = (from + step + total) % total;
    if (index === currentIdx) continue;
    var song = playQueue[index];
    if (!lyricQueuePrefetchCandidate(song)) continue;
    var key = persistentLyricCacheKey(song);
    if (!key || lyricQueuePrefetchKeys[key]) continue;
    return { song: song, key: key };
  }
  return null;
}

function scheduleQueueLyricPrefetch(fromIndex, delay) {
  if (lyricQueuePrefetchTimer) clearTimeout(lyricQueuePrefetchTimer);
  lyricQueuePrefetchTimer = 0;
  if (lyricQueuePrefetchBusy || !Array.isArray(playQueue) || playQueue.length < 2) return false;
  var token = ++lyricQueuePrefetchToken;
  var wait = Math.max(240, Number(delay) || 520);
  lyricQueuePrefetchTimer = setTimeout(function () {
    lyricQueuePrefetchTimer = 0;
    runQueueLyricPrefetch(fromIndex, token);
  }, wait);
  return true;
}

async function runQueueLyricPrefetch(fromIndex, token) {
  if (token !== lyricQueuePrefetchToken || lyricQueuePrefetchBusy) return false;
  var spotifyRunning = false;
  try {
    spotifyRunning = typeof window.isSpotifyPlaybackActive === 'function' && window.isSpotifyPlaybackActive();
  } catch (_) { spotifyRunning = false; }
  var htmlRunning = !!(audio && !audio.paused && !audio.ended);
  // Spotify playback lives in the Web Playback SDK, so the legacy HTML audio
  // element is intentionally paused. Do not use that paused element as a
  // reason to disable queue lyric prefetch for mixed-provider queues.
  if (!spotifyRunning && !htmlRunning) return false;
  var candidate = nextQueueLyricPrefetchSong(fromIndex);
  if (!candidate) return false;
  lyricQueuePrefetchKeys[candidate.key] = true;
  lyricQueuePrefetchBusy = true;
  try {
    var cached = await readPersistentLyricCache(candidate.song);
    if (token !== lyricQueuePrefetchToken || candidate.key !== persistentLyricCacheKey(candidate.song)) return false;
    if (cached) return true;
    if (candidate.song === currentLyricSong()) return false;
    var response = await apiJson(lyricEndpointForSong(candidate.song));
    if (token !== lyricQueuePrefetchToken || candidate.key !== persistentLyricCacheKey(candidate.song)) return false;
    if (candidate.song === currentLyricSong()) return false;
    var merged = mergeInlineLyricResponseForSong(candidate.song, response || {});
    var state = parseLyricResponseToOriginalState(candidate.song, merged);
    if (!state || !state.usableLyric) return false;
    writePersistentLyricCache(candidate.song, merged);
    return true;
  } catch (_) {
    return false;
  } finally {
    lyricQueuePrefetchBusy = false;
  }
}

var lyricRequestSerial = 0;
var acceptedLyricFetchState = { token: -1, score: 0, identity: '' };
function lyricFetchIdentity(song, token) {
  return String(Number(token) || 0) + ':' + lyricRecordingKey(song);
}
function lyricFetchStateScore(state) {
  if (!state || !Array.isArray(state.lines)) return 0;
  var realLines = state.lines.filter(function (line) {
    return line && !line.fallback && !isNoLyricText(line.text);
  });
  if (!realLines.length) return state.lines.some(function (line) { return line && line.fallback; }) ? 20 : 0;
  var timing = String(state.timingSource || '');
  if (timing === 'plain-estimated' || timing === 'adaptive-estimated') return 0;
  var score = timing === 'yrc-word' || timing === 'spotify-word' ? 900
    : timing === 'yrc-line' ? 780
      : timing === 'lrc-line' ? 680
        : 300;
  score += Math.min(120, realLines.length * 3);
  if (state.hasNativeKaraoke) score += 80;
  if (Array.isArray(state.translationLines) && state.translationLines.length) score += 20;
  if (state.durationCompatible === false && !(state.syncProfile && state.syncProfile.exact)) score -= 420;
  score += Math.min(120, Math.max(0, Number(state.matchScore) || 0));
  // Native line timestamps outrank imported word timing from a different source.
  if (state.syncProfile && state.syncProfile.exact) score += 640;
  return Math.max(0, score);
}
function currentAppliedLyricFetchScore() {
  var lines = originalLyricsState && Array.isArray(originalLyricsState.lines) ? originalLyricsState.lines : [];
  return lyricFetchStateScore({
    lines: lines,
    hasNativeKaraoke: !!(originalLyricsState && originalLyricsState.hasNativeKaraoke),
    timingSource: originalLyricsState && originalLyricsState.timingSource || lyricsTimingSource || '',
    translationLines: originalLyricsState && originalLyricsState.translationLines || lyricsTranslationLines || []
  });
}
function resetAcceptedLyricFetchState(token, song) {
  acceptedLyricFetchState = { token: Number(token) || 0, score: 0, identity: lyricFetchIdentity(song, token) };
}
function applyFetchedLyricResponse(song, token, response, options) {
  options = options || {};
  if (token !== trackSwitchToken) return null;
  var identity = lyricFetchIdentity(song, token);
  if (acceptedLyricFetchState.token !== Number(token) || acceptedLyricFetchState.identity !== identity) {
    resetAcceptedLyricFetchState(token, song);
  }
  var mergedResponse = mergeInlineLyricResponseForSong(song, response || {});
  var state = parseLyricResponseToOriginalState(song, mergedResponse);
  var incomingScore = lyricFetchStateScore(state);
  var appliedScore = Math.max(Number(acceptedLyricFetchState.score) || 0, currentAppliedLyricFetchScore());
  var currentlyUsable = hasUsableLyricLines(originalLyricsState && originalLyricsState.lines);

  // Spotify can issue an initial metadata request and a second exact-SDK-ID
  // request. Their responses may finish in the opposite order. Never let a
  // late empty/plain/fallback response replace synchronized lyrics that are
  // already on stage for the same track token.
  if (currentlyUsable && incomingScore === appliedScore && options.serial < acceptedLyricFetchState.serial) {
    state.ignoredStaleResponse = true;
    return state;
  }
  if (currentlyUsable && incomingScore < appliedScore) {
    state.ignoredLowerQuality = true;
    state.usableLyric = true;
    // The ignored response must not downgrade the next playback via disk cache.
    return state;
  }
  if (!state.usableLyric && currentlyUsable) {
    state.ignoredEmptyResponse = true;
    state.usableLyric = true;
    return state;
  }

  cancelPendingTrackFallbackLyrics();
  if (typeof setLyricAutomaticSyncProfile === 'function') {
    setLyricAutomaticSyncProfile(state.syncProfile || {}, { reason: 'lyrics-response' });
  }
  setOriginalLyricsState(state.lines, state.hasNativeKaraoke, state.timingSource, state.translationLines, state.translationSource);
  acceptedLyricFetchState.score = Math.max(appliedScore, incomingScore);
  acceptedLyricFetchState.serial = options.serial || 0;
  applyPreferredLyricsForCurrent(true);
  if (state.usableLyric && options.persist !== false) writePersistentLyricCache(song, mergedResponse);
  return state;
}

function mergeInlineLyricResponseForSong(song, response) {
  response = Object.assign({}, response || {});
  if (!response.tlyric) response.tlyric = lyricTranslationTextFromAliases(response);
  if (!song || typeof song !== 'object') return response;
  // Do not splice an old album YRC into an exact, newly returned LRC.
  var local = song.provider === 'local' || song.source === 'local' || song.type === 'local' || song.localKey || song.localUrl;
  if (response.lyric || response.yrc || (!local && (response.source || response.alignment || response.plainLyric))) return response;
  if (song.lyric) response.lyric = song.lyric;
  if (!response.tlyric) response.tlyric = lyricTranslationTextFromAliases(song);
  if (!response.yrc && (song.yrc || song.qrc)) response.yrc = song.yrc || song.qrc;
  if (!response.ytlrc && song.ytlrc) response.ytlrc = song.ytlrc;
  return response;
}
function lyricFallbackTextForSong(song) {
  song = song || {};
  var title = String(song.name || song.title || '').trim();
  var artist = String(song.artist || '').trim();
  if (!title && document) title = String(document.getElementById('thumb-title') && document.getElementById('thumb-title').textContent || '').trim();
  if (!artist && document) artist = String(document.getElementById('thumb-artist') && document.getElementById('thumb-artist').textContent || '').trim();
  if (!title) return '';
  return artist ? title + ' - ' + artist : title;
}
function currentStageTextModeForLyrics() {
  var mode = String(window.shinayuuStageTextMode || '').trim();
  if (!mode) {
    var button = document && document.getElementById ? document.getElementById('lyrics-toggle-btn') : null;
    mode = String(button && button.dataset && button.dataset.mode || '').trim();
  }
  if (!mode) {
    try { mode = String(localStorage.getItem('shinayuu-stage-text-mode-v1') || '').trim(); } catch (_) { mode = ''; }
  }
  return mode;
}
function lyricTitleFallbackAllowed() {
  // In Lyrics mode a delayed title is useful only when every provider truly has
  // no lyric. Real timed lyrics always outrank it through the response-quality
  // guard above. Translation/Title/Hidden own their stage content separately.
  var mode = currentStageTextModeForLyrics();
  return !mode || mode === 'lyrics';
}
function withLyricFallbackForSong(song, lines) {
  lines = Array.isArray(lines) ? lines.filter(function (line) { return line && String(line.text || '').trim(); }) : [];
  if (lines.length && !lines.every(function (line) { return isNoLyricText(line.text); })) return lines;
  if (!lyricTitleFallbackAllowed()) return [];
  var text = lyricFallbackTextForSong(song);
  return text ? [{ t: 0, text: text, duration: 9999, charCount: Math.max(1, text.length), fallback: true }] : [];
}
function parsePlainLyricText(text) {
  // Text-only responses are kept as text, never divided into made-up timestamps.
  return String(text || '').split(/\r?\n/).map(function (line) {
    return line.trim();
  }).filter(function (line) { return !isNoLyricText(line); }).join('\n');
}
function lyricAlignmentIsPending(response) {
  response = response || {};
  return String(response.source || '').indexOf('alignment-pending') >= 0 || !!(response.alignment && response.alignment.status === 'processing');
}
function lyricResponseDurationSeconds(response) {
  response = response || {};
  var values = [
    response.match && response.match.duration,
    response.sourceDuration,
    response.lyricDuration,
    response.metadata && response.metadata.lyricDuration,
    response.metadata && response.metadata.duration,
    response.duration
  ];
  for (var i = 0; i < values.length; i++) {
    var duration = Number(values[i] || 0);
    if (!(duration > 0)) continue;
    if (duration > 10000) duration /= 1000;
    return Math.max(0, duration);
  }
  return 0;
}
function lyricSongDurationSeconds(song) {
  song = song || {};
  var seconds = Number(song.durationSec);
  if (isFinite(seconds) && seconds > 0) return seconds;
  var ms = Number(song.durationMs || song.duration_ms || song.dt);
  if (isFinite(ms) && ms > 0) return ms / 1000;
  var duration = typeof playbackDurationFromSong === 'function'
    ? Number(playbackDurationFromSong(song)) : Number(song.duration);
  return isFinite(duration) && duration > 0 ? duration : 0;
}
function lyricTargetDurationSeconds(song) {
  // A queue-prefetch request cannot use the clock of the outgoing track.
  if (song && typeof currentLyricSong === 'function' && song === currentLyricSong()) {
    try {
      var duration = typeof getPlaybackDurationSeconds === 'function' ? Number(getPlaybackDurationSeconds()) : 0;
      if (isFinite(duration) && duration > 0) return duration;
    } catch (_) {}
  }
  return lyricSongDurationSeconds(song);
}
function lyricResponseMatchScore(response) {
  response = response || {};
  var values = [
    response.match && response.match.score,
    response.crossProviderLyrics && response.crossProviderLyrics.confidence,
    response.confidence
  ];
  var best = 0;
  values.forEach(function (value) {
    var score = Number(value) || 0;
    // Some brokers use 0..1 confidence, while the rest use 0..100.
    if (score > 0 && score <= 1) score *= 100;
    best = Math.max(best, score);
  });
  return Math.max(0, Math.min(100, best));
}
function lyricResponseHasExactTiming(response, timingSource) {
  if (!response || timingSource === 'fallback' || response.exactVideoTiming === false) return false;
  if (response.exactVideoTiming === true) return true;
  if (response.alignment && response.alignment.status === 'ready') return true;
  return response.source === 'spotify-native';
}
function buildLyricAutomaticSyncProfile(song, response, lines, timingSource) {
  var helper = window.ShinaYuuLyricsSync;
  var targetDuration = lyricTargetDurationSeconds(song);
  var sourceDuration = lyricResponseDurationSeconds(response);
  var score = lyricResponseMatchScore(response);
  var exact = lyricResponseHasExactTiming(response, timingSource);
  var compatibility = helper && typeof helper.durationCompatibility === 'function'
    ? helper.durationCompatibility(sourceDuration, targetDuration)
    : { compatible: !sourceDuration || !targetDuration || Math.abs(sourceDuration - targetDuration) <= Math.max(8, targetDuration * 0.055), delta: Math.abs(sourceDuration - targetDuration), tolerance: Math.max(8, targetDuration * 0.055) };
  // Exact selected-video captions and completed forced alignment already use
  // the audible MV clock. Stretching that authored timeline by metadata duration
  // introduces progressive drift, so exact timing always runs at rate 1.
  var calibrated = !!(response && response.timingCalibration && response.timingCalibration.applied);
  var rate = exact
    ? 1
    : (!calibrated && helper && typeof helper.automaticTimelineRate === 'function'
      ? helper.automaticTimelineRate(sourceDuration, targetDuration, score)
      : 1);
  var anchorValue = helper && typeof helper.lyricTimelineAnchor === 'function'
    ? helper.lyricTimelineAnchor(lines)
    : 0;
  return {
    rate: rate,
    anchor: anchorValue,
    offset: 0,
    confidence: exact ? 100 : score,
    source: String(response && (response.source || response.metadataProvider) || timingSource || 'unknown'),
    exact: exact,
    sourceDuration: sourceDuration,
    targetDuration: targetDuration,
    compatible: compatibility.compatible !== false,
    durationDelta: Number(compatibility.delta) || 0,
    durationTolerance: Number(compatibility.tolerance) || 0
  };
}
function lyricTimingAllowed(song, response, profile) {
  song = song || {};
  var metadata = response.metadata || {};
  var provider = typeof songProviderKey === 'function' ? songProviderKey(song) : (song.source || song.provider || 'youtube');
  var selectedId = provider !== 'spotify' && provider !== 'local'
    && (song.youtubeId || song.videoId || song.mid || song.songmid || song.id);
  var returnedId = response.videoId || metadata.videoId;
  if (selectedId && returnedId && String(selectedId) !== String(returnedId)) return false;
  var sdkId = song.currentTrackId || song.actualSpotifyId;
  if (sdkId && metadata.currentTrackId && sdkId !== metadata.currentTrackId) return false;
  var video = provider === 'youtube-video'
    || song.sourceType === 'video' || song.youtubeSourceType === 'video'
    || response.metadataProvider === 'youtube-video' || metadata.youtubeSourceType === 'video';
  if (video) {
    // Album timecodes do not describe introductions, edits or cutscenes.
    return response.exactVideoTiming === true || (response.exactVideoTiming !== false
      && response.alignment && response.alignment.status === 'ready');
  }
  if (profile.exact) return true;
  if (response.timingSafe === false || (response.match && response.match.timingSafe === false)) return false;
  if (response.crossProviderLyrics && response.crossProviderLyrics.textOnly
      && !(response.match && response.match.synced)) return false;
  return profile.compatible;
}
function applySpotifyNativeTiming(lines, payload) {
  if (!payload || !payload.timed || !Array.isArray(payload.lines)) return false;
  var byStart = new Map();
  payload.lines.forEach(function (row) {
    if (row && row.words) byStart.set(Number(row.startTimeMs), row);
  });
  var hasWords = false;
  lines.forEach(function (line) {
    var start = Math.round(line.t * 1000);
    var row = byStart.get(start);
    if (!row || row.words !== line.text) return;
    if (row.endTimeMs > start) line.duration = (row.endTimeMs - start) / 1000;
    // Only add syllables if they reproduce the whole row and use its clock.
    var syllables = row.syllables;
    if (!Array.isArray(syllables) || !syllables.length) return;
    var offset = 0, previous = start, words = [];
    for (var i = 0; i < syllables.length; i++) {
      var part = syllables[i] || {};
      var text = String(part.text || '');
      var t = Number(part.startTimeMs), end = Number(part.endTimeMs);
      if (!text || line.text.slice(offset, offset + text.length) !== text
        || !(t >= previous && end > t && isFinite(end)) || (row.endTimeMs > start && end > row.endTimeMs)) return;
      words.push({ text: text, t: t / 1000, d: (end - t) / 1000, c0: offset, c1: offset + text.length });
      offset += text.length;
      previous = t;
    }
    if (offset !== line.text.length) return;
    line.words = words;
    hasWords = true;
  });
  return hasWords;
}
function parseLyricResponseToOriginalState(song, response) {
  response = response || {};
  var nativeLines = parseYrcText(response.yrc || '');
  var lrcLines = parseLyricText(response.lyric || '');
  var alignmentPending = lyricAlignmentIsPending(response);
  var plainText = !nativeLines.length && !lrcLines.length && !alignmentPending
    ? parsePlainLyricText(response.plainLyric) : '';
  var hasNativeKaraoke = nativeLines.some(function (line) { return line.words && line.words.length; });
  var timingSource = hasNativeKaraoke ? 'yrc-word' : (nativeLines.length ? 'yrc-line' : (lrcLines.length ? 'lrc-line' : 'fallback'));
  if (!nativeLines.length && response.source === 'spotify-native' && applySpotifyNativeTiming(lrcLines, response.spotifyLyrics)) {
    hasNativeKaraoke = true;
    timingSource = 'spotify-word';
  }
  var primaryLines = nativeLines.length ? nativeLines : lrcLines;
  var syncProfile = buildLyricAutomaticSyncProfile(song, response, primaryLines, timingSource);
  var timed = hasUsableLyricLines(primaryLines) && lyricTimingAllowed(song, response, syncProfile);
  var translationPayload = timed ? buildLyricTranslationPayload(response) : { lines: [], source: 'none' };
  if (!timed) {
    primaryLines = [];
    timingSource = 'fallback';
    hasNativeKaraoke = false;
    syncProfile.exact = false;
    syncProfile.rate = 1;
    syncProfile.anchor = 0;
  }
  var lines = withLyricFallbackForSong(song, attachLyricTranslations(primaryLines, translationPayload.lines));
  return {
    lines: cloneLyricLines(lines),
    plainText: plainText,
    hasNativeKaraoke: hasNativeKaraoke,
    timingSource: timingSource,
    translationLines: cloneLyricLines(translationPayload.lines),
    translationSource: translationPayload.source,
    usableLyric: hasUsableLyricLines(lines),
    durationCompatible: syncProfile.compatible,
    matchScore: lyricResponseMatchScore(response),
    syncProfile: syncProfile,
    cachedAt: Date.now()
  };
}
function shouldRetryStartupLyricFetch(song, token, attempt) {
  if (!song || token !== trackSwitchToken || (attempt || 0) >= 3) return false;
  if (song.type === 'local' || song.source === 'local' || song.localKey || song.type === 'podcast') return false;
  return !!(startupAutoplayPreference || restoredLastPlaybackSnapshot || pendingPlaybackResumeAt > 0);
}
function scheduleStartupLyricFetchRetry(song, token, attempt) {
  var delays = [700, 1600, 3200];
  var delay = delays[Math.max(0, Math.min(delays.length - 1, attempt || 0))];
  setTimeout(function () {
    if (token === trackSwitchToken) fetchLyric(song, token, (attempt || 0) + 1);
  }, delay);
}
function shouldRetryPendingLyricAlignment(song, token, response, attempt) {
  if (!song || token !== trackSwitchToken || (attempt || 0) >= 10) return false;
  if (song.type === 'local' || song.source === 'local' || song.localKey || song.type === 'podcast') return false;
  return lyricAlignmentIsPending(response);
}
function schedulePendingLyricAlignmentRetry(song, token, attempt) {
  // Local alignment can legitimately take longer than the former ~18-second
  // window on a busy machine. Keep polling in the background without inventing
  // a temporary timeline from plain text.
  var delays = [500, 850, 1300, 1900, 2800, 4000, 5500, 7000, 9000, 11000];
  var delay = delays[Math.max(0, Math.min(delays.length - 1, attempt || 0))];
  setTimeout(function () {
    if (token === trackSwitchToken) fetchLyric(song, token, (attempt || 0) + 1, { alignmentRetry: true });
  }, delay);
}
var pendingTrackFallbackLyricTimer = 0;
function cancelPendingTrackFallbackLyrics() {
  if (pendingTrackFallbackLyricTimer) {
    clearTimeout(pendingTrackFallbackLyricTimer);
    pendingTrackFallbackLyricTimer = 0;
  }
}
function resetLyricsForTrackSwitch(song, token) {
  cancelPendingTrackFallbackLyrics();
  resetAcceptedLyricFetchState(token == null ? trackSwitchToken : token, song || currentLyricSong());
  if (typeof setLyricAutomaticSyncProfile === 'function') {
    setLyricAutomaticSyncProfile({}, { reason: 'track-switch' });
  }
  setOriginalLyricsState([], false, 'pending', [], 'none');
  lyricsHasNativeKaraoke = false;
  lyricsTimingSource = 'pending';
  lyricsTranslationLines = [];
  lyricsTranslationSource = 'none';
  lyricsLines = [];
  if (typeof invalidateStageLyricPayloadForNewLyrics === 'function') invalidateStageLyricPayloadForNewLyrics('track-switch-pending');
  else if (typeof clearStageLyrics === 'function') clearStageLyrics();
  updateCustomLyricControls();
}
function scheduleTrackSwitchFallbackLyrics(song, token, delay) {
  cancelPendingTrackFallbackLyrics();
  // No configurable song-title wait. Keep only the renderer warmup so the title
  // placeholder cannot postpone the real lyric timeline. Synchronized lyrics
  // still replace this fallback immediately through the original 2.0.13 path.
  var multiLineDelay = (typeof stageLyricMultiLineWarmupLoad === 'function' && stageLyricMultiLineWarmupLoad()) ? 220 : 110;
  var fallbackDelay = multiLineDelay;
  pendingTrackFallbackLyricTimer = setTimeout(function () {
    pendingTrackFallbackLyricTimer = 0;
    if (token != null && token !== trackSwitchToken) return;
    if (hasUsableLyricLines(originalLyricsState && originalLyricsState.lines)) return;
    setOriginalLyricsState(withLyricFallbackForSong(song || currentLyricSong(), []), false, 'fallback', [], 'none');
    applyPreferredLyricsForCurrent(true);
  }, Math.max(multiLineDelay, fallbackDelay));
}
async function fetchLyric(songOrId, token, attempt, fetchOptions) {
  attempt = Math.max(0, Number(attempt) || 0);
  fetchOptions = fetchOptions || {};
  var song = (songOrId && typeof songOrId === 'object') ? songOrId : null;
  // Spotify updates the same queue object in place after an SDK relink.
  // Keep a value snapshot across the IPC read, the network and any late result.
  var identity = lyricFetchIdentity(song, token);
  var serial = ++lyricRequestSerial;
  function isCurrentRequest() {
    if (token !== trackSwitchToken || identity !== lyricFetchIdentity(song, token)) return false;
    var active = typeof currentLyricSong === 'function' && currentLyricSong();
    return !song || !active || active === song || identity === lyricFetchIdentity(active, token);
  }
  try {
    var endpoint = lyricEndpointForSong(song || songOrId);
    endpoint += (endpoint.indexOf('?') >= 0 ? '&' : '?') + 'alignmentPoll=' + encodeURIComponent(fetchOptions.alignmentRetry ? '1' : '0') + '&t=' + Date.now();
    // Start cache IPC and the provider request together. Previously the network
    // did not begin until the persistent cache read completed, making every
    // uncached song visibly wait before QQ/NetEase were even contacted.
    var networkPromise = apiJson(endpoint);
    // A fast failure can occur while waiting for the 72ms cache race.
    networkPromise.catch(function () {});
    var cachePromise = song && !fetchOptions.forceNetwork ? readPersistentLyricCache(song) : Promise.resolve(null);
    // Disk/IPC cache is an optimization, never a gate before QQ/NetEase or the
    // Spotify live session. A slow cache read continues in the background and
    // may fill the stage only while no better response has arrived.
    var cachedResponse = await Promise.race([
      cachePromise,
      new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 72); })
    ]);
    if (!isCurrentRequest()) return null;
    if (cachedResponse) {
      var cachedState = applyFetchedLyricResponse(song, token, cachedResponse, { persist: false, serial: serial });
      if (cachedState && cachedState.usableLyric) {
        networkPromise.then(function (freshResponse) {
          if (!isCurrentRequest()) return;
          applyFetchedLyricResponse(song, token, freshResponse, { persist: !lyricAlignmentIsPending(freshResponse), serial: serial });
          if (shouldRetryPendingLyricAlignment(song, token, freshResponse, attempt)) schedulePendingLyricAlignmentRetry(song, token, attempt);
        }).catch(function () {});
        return cachedState;
      }
    } else if (song && !fetchOptions.forceNetwork) {
      cachePromise.then(function (lateCachedResponse) {
        if (!lateCachedResponse || !isCurrentRequest()) return;
        if (hasUsableLyricLines(originalLyricsState && originalLyricsState.lines)) return;
        applyFetchedLyricResponse(song, token, lateCachedResponse, { persist: false, serial: serial });
      }).catch(function () {});
    }
    var r = await networkPromise;
    if (!isCurrentRequest()) return null;
    var state = applyFetchedLyricResponse(song, token, r, { persist: !lyricAlignmentIsPending(r), serial: serial });
    if (!state) return null;
    if (shouldRetryPendingLyricAlignment(song, token, r, attempt)) schedulePendingLyricAlignmentRetry(song, token, attempt);
    else if (!state.usableLyric && shouldRetryStartupLyricFetch(song, token, attempt)) scheduleStartupLyricFetchRetry(song, token, attempt);
    return state;
  } catch (e) {
    if (!isCurrentRequest()) return;
    // A secondary exact-ID retry may fail after QQ/NetEase already supplied
    // usable lyrics. Do not erase the good state or put the title back on top.
    if (!hasUsableLyricLines(originalLyricsState && originalLyricsState.lines)) {
      // Keep the stage in a neutral pending state while startup/alignment
      // retries continue. The title follows the stage display preference.
      if (!pendingTrackFallbackLyricTimer) {
        scheduleTrackSwitchFallbackLyrics(song || currentLyricSong(), token, 0);
      }
    }
    if (shouldRetryStartupLyricFetch(song, token, attempt)) scheduleStartupLyricFetchRetry(song, token, attempt);
    return null;
  }
}
function currentLyricFallbackText() {
  return lyricFallbackTextForSong(currentLyricSong() || {});
}
function isNoLyricText(text) {
  var compact = String(text || '').replace(/\s+/g, '').replace(/[，,。.!！?？、~～]/g, '');
  return !compact ||
    compact === '纯音乐请欣赏' ||
    compact === '暂无歌词' ||
    compact === '暂无歌词敬请期待' ||
    compact === '此歌曲为没有填词的纯音乐请您欣赏';
}
function withLyricFallback(lines) {
  return withLyricFallbackForSong(currentLyricSong(), lines);
}
function lyricsAreFallbackTitleOnly(lines) {
  lines = Array.isArray(lines) ? lines.filter(function (line) { return line && String(line.text || '').trim(); }) : [];
  return lines.length === 1 && !!lines[0].fallback;
}
function lyricTagTimeToSeconds(min, sec, frac) {
  var t = (parseInt(min, 10) || 0) * 60 + (parseInt(sec, 10) || 0);
  if (frac) t += (parseInt(frac, 10) || 0) / Math.pow(10, Math.min(3, frac.length));
  return t;
}
function finalizeLyricLineDurations(lines) {
  lines.sort(function (a, b) { return a.t - b.t; });
  for (var i = 0; i < lines.length; i++) {
    var next = lines[i + 1];
    var inferred = next && next.t > lines[i].t ? next.t - lines[i].t : 4.8;
    if (!isFinite(lines[i].duration) || lines[i].duration <= 0) lines[i].duration = inferred;
    lines[i].duration = Math.max(0.45, Math.min(12, lines[i].duration));
    lines[i].charCount = Math.max(1, lines[i].charCount || String(lines[i].text || '').length);
  }
  return lines;
}
function parseLyricText(text) {
  var lines = [], reg = /\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/g;
  var helper = window.ShinaYuuLyricsSync;
  // LRC providers can include a global [offset:+/-milliseconds] tag. Applying
  // it while parsing prevents every line from being consistently early/late.
  var authoredOffset = helper && typeof helper.parseLrcOffsetSeconds === 'function'
    ? helper.parseLrcOffsetSeconds(text)
    : 0;
  text.split(/\r?\n/).forEach(function (line) {
    var tags = [], times = [], m;
    reg.lastIndex = 0;
    while ((m = reg.exec(line))) {
      var t = Math.max(0, lyricTagTimeToSeconds(m[1], m[2], m[3]) + authoredOffset);
      times.push(t);
      tags.push({ t: t, index: m.index, end: reg.lastIndex });
    }
    if (!times.length) return;
    var hasInterleavedText = false;
    for (var i = 0; i < tags.length - 1; i++) {
      if (line.slice(tags[i].end, tags[i + 1].index).trim()) {
        hasInterleavedText = true;
        break;
      }
    }
    if (hasInterleavedText) {
      for (var si = 0; si < tags.length; si++) {
        var segment = line.slice(tags[si].end, si + 1 < tags.length ? tags[si + 1].index : line.length).trim();
        if (segment) lines.push({ t: tags[si].t, text: segment, source: 'lrc' });
      }
      return;
    }
    var txt = line.replace(reg, '').trim();
    if (!txt) return;
    times.forEach(function (t) { lines.push({ t: t, text: txt, source: 'lrc' }); });
  });
  return finalizeLyricLineDurations(lines);
}
function normalizeLyricTranslationText(text) {
  text = normalizeStageLyricText(text);
  if (!text || isNoLyricText(text)) return '';
  return text;
}
function usableLyricTranslationLines(lines) {
  return (Array.isArray(lines) ? lines : []).filter(function (line) {
    return line && normalizeLyricTranslationText(line.text);
  });
}
function isLyricCreditLineText(text) {
  var raw = normalizeStageLyricText(text);
  if (!raw || raw.length > 96) return false;
  if (/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(raw)) return false;
  var cleaned = raw
    .replace(/^[\s"'([{]+|[\s"'\])}]+$/g, '')
    .replace(/[.:：;；]+$/g, '')
    .trim();
  if (!cleaned) return false;
  var hasCreditPunctuation = /[:：]\s*$/.test(raw);
  var split = cleaned.split(/\s*(?:\/|,|&|\+|;|\band\b|\bfeat\.?\b|\bft\.?\b|\bwith\b)\s*/i);
  var tokens = [];
  split.forEach(function (part) {
    String(part || '').split(/\s+/).forEach(function (token) {
      token = token.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.'-]+$/g, '');
      if (token) tokens.push(token);
    });
  });
  if (!tokens.length || tokens.length > 10) return false;
  var lyricWords = /\b(?:i|me|my|mine|you|your|yours|we|us|our|ours|he|him|his|she|her|they|them|it|love|die|want|need|know|gotta|gonna|wanna|would|could|should|can|cant|can't|dont|don't|ain't|is|are|am|be|been|being|was|were|do|does|did|go|come|make|take|throw|lock|away|world|force|key|place|baby|girl|boy|night|heart|life)\b/i;
  if (!hasCreditPunctuation && tokens.length > 1 && lyricWords.test(cleaned)) return false;
  var nameLike = 0;
  tokens.forEach(function (token) {
    if (/^(?:the|and|feat|ft|with)$/i.test(token)) {
      nameLike++;
    } else if (/^[A-Z0-9][A-Z0-9.'-]*$/.test(token) || /^[A-Z][A-Za-z0-9.'-]*$/.test(token)) {
      nameLike++;
    }
  });
  if (hasCreditPunctuation) return nameLike >= Math.max(1, tokens.length - 1);
  if (tokens.length <= 2 && /^[A-Z0-9 .,'-]+[.:]?$/.test(raw)) return true;
  return tokens.length >= 2 && nameLike >= tokens.length - 1 && /(?:\/|,|&|\+|\band\b|\bfeat\.?\b|\bft\.?\b|\bwith\b)/i.test(cleaned);
}
function markLyricLineSource(lines, source) {
  return usableLyricTranslationLines(lines || []).map(function (line) {
    var copy = Object.assign({}, line);
    if (Array.isArray(line.words)) copy.words = line.words.map(function (w) { return Object.assign({}, w); });
    copy.source = source || copy.source || 'translation';
    return copy;
  });
}
function mergeLyricTranslationLineSources() {
  var out = [];
  function hasSameLine(candidate) {
    var candidateText = normalizeLyricTranslationText(candidate && candidate.text);
    var candidateTime = Number(candidate && candidate.t) || 0;
    for (var i = 0; i < out.length; i++) {
      var item = out[i];
      if (Math.abs((Number(item.t) || 0) - candidateTime) <= 0.12 &&
        normalizeLyricTranslationText(item.text) === candidateText) return true;
    }
    return false;
  }
  for (var s = 0; s < arguments.length; s++) {
    var lines = usableLyricTranslationLines(arguments[s] || []);
    for (var i = 0; i < lines.length; i++) {
      if (!hasSameLine(lines[i])) out.push(lines[i]);
    }
  }
  return finalizeLyricLineDurations(out);
}
function buildLyricTranslationPayload(response) {
  response = response || {};
  var lrcTranslations = markLyricLineSource(parseLyricText(lyricTranslationTextFromAliases(response)), 'tlyric');
  var yrcTranslations = markLyricLineSource(parseYrcText(response.ytlrc || ''), 'ytlrc');
  var lines = mergeLyricTranslationLineSources(lrcTranslations, yrcTranslations);
  var sources = [];
  if (lrcTranslations.length) sources.push('tlyric');
  if (yrcTranslations.length) sources.push('ytlrc');
  return { lines: lines, source: sources.length ? sources.join('+') : 'none' };
}
function attachLyricTranslations(primaryLines, translationLines) {
  var primary = cloneLyricLines(primaryLines || []);
  var translations = usableLyricTranslationLines(translationLines || []);
  if (!primary.length || !translations.length) return primary;
  var assignments = {};
  var usedTranslations = {};
  function translationToleranceForLine(line) {
    var lineDuration = Math.max(0.9, Math.min(5.5, Number(line && line.duration) || 3.2));
    return Math.max(0.55, Math.min(2.4, lineDuration * 0.62 + 0.18));
  }
  function canUseTranslation(line, tr) {
    var translated = normalizeLyricTranslationText(tr && tr.text);
    return !!(line && tr && translated &&
      !isLyricCreditLineText(line.text) &&
      !isLyricCreditLineText(translated) &&
      translated !== normalizeStageLyricText(line.text));
  }
  function assignTranslation(lineIndex, trIndex, delta, phase) {
    var line = primary[lineIndex];
    var tr = translations[trIndex];
    if (!canUseTranslation(line, tr) || usedTranslations[trIndex]) return false;
    assignments[lineIndex] = { line: tr, delta: delta, index: trIndex, phase: phase || 'time' };
    usedTranslations[trIndex] = true;
    return true;
  }
  primary.forEach(function (line, lineIndex) {
    if (!line || line.fallback) return;
    var bestIndex = -1;
    var bestDelta = Infinity;
    for (var trIndex = 0; trIndex < translations.length; trIndex++) {
      if (usedTranslations[trIndex]) continue;
      var tr = translations[trIndex];
      if (!canUseTranslation(line, tr)) continue;
      var delta = Math.abs((Number(tr.t) || 0) - (Number(line.t) || 0));
      if (delta > translationToleranceForLine(line)) continue;
      if (delta < bestDelta) {
        bestIndex = trIndex;
        bestDelta = delta;
      }
    }
    if (bestIndex >= 0) assignTranslation(lineIndex, bestIndex, bestDelta, 'time');
  });
  if (translations.length >= Math.max(2, primary.length * 0.58)) {
    var orderedPrimaryIndexes = [];
    primary.forEach(function (line, lineIndex) {
      if (line && !line.fallback && !isLyricCreditLineText(line.text)) orderedPrimaryIndexes.push(lineIndex);
    });
    var primaryDen = Math.max(1, orderedPrimaryIndexes.length - 1);
    var translationDen = Math.max(1, translations.length - 1);
    orderedPrimaryIndexes.forEach(function (lineIndex, orderPos) {
      var line = primary[lineIndex];
      if (!line || line.fallback || assignments[lineIndex]) return;
      var expected = Math.round((orderPos / primaryDen) * translationDen);
      var bestIndex = -1;
      var bestScore = Infinity;
      var bestDelta = Infinity;
      for (var trIndex = 0; trIndex < translations.length; trIndex++) {
        if (usedTranslations[trIndex]) continue;
        var tr = translations[trIndex];
        if (!canUseTranslation(line, tr)) continue;
        var orderGap = Math.abs(trIndex - expected);
        if (orderGap > 5 && translations.length <= primary.length * 1.25) continue;
        var delta = Math.abs((Number(tr.t) || 0) - (Number(line.t) || 0));
        var fallbackTolerance = Math.max(translationToleranceForLine(line) * 1.35, 2.8);
        if (delta > fallbackTolerance && orderGap > 2) continue;
        var score = orderGap * 0.72 + Math.min(delta, 8) * 0.22;
        if (score < bestScore) {
          bestIndex = trIndex;
          bestScore = score;
          bestDelta = delta;
        }
      }
      if (bestIndex >= 0) assignTranslation(lineIndex, bestIndex, bestDelta, 'order');
    });
  }
  Object.keys(assignments).forEach(function (key) {
    var lineIndex = Number(key);
    var line = primary[lineIndex];
    var best = assignments[key] && assignments[key].line;
    if (line && best) {
      var translated = normalizeLyricTranslationText(best.text);
      if (translated && translated !== normalizeStageLyricText(line.text)) {
        line.translation = translated;
        line.translationTime = best.t;
        line.translationSource = best.source || 'tlyric';
        line.translationMatch = assignments[key].phase || 'time';
      }
    }
  });
  return primary;
}
function parseYrcText(text) {
  var lines = [];
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var m = line.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!m) return;
    var lineStartMs = parseInt(m[1], 10) || 0;
    var lineDurMs = parseInt(m[2], 10) || 0;
    var body = m[3] || '';
    var words = [], fullText = '';
    var reg = /\((\d+),(\d+),\d+\)([^()]*)/g, wm;
    while ((wm = reg.exec(body))) {
      var txt = (wm[3] || '').replace(/\s+/g, ' ');
      if (!txt) continue;
      var rawStart = parseInt(wm[1], 10) || 0;
      var rawDur = parseInt(wm[2], 10) || 0;
      var absStartMs = rawStart >= lineStartMs - 500 ? rawStart : lineStartMs + rawStart;
      var c0 = fullText.length;
      fullText += txt;
      words.push({ text: txt, t: absStartMs / 1000, d: Math.max(0.06, rawDur / 1000), c0: c0, c1: fullText.length });
    }
    if (!fullText) fullText = body.replace(/\(\d+,\d+,\d+\)/g, '').replace(/\s+/g, ' ');
    var leading = (fullText.match(/^\s+/) || [''])[0].length;
    fullText = fullText.replace(/\s+/g, ' ').trim();
    if (!fullText) return;
    if (words.length) {
      words.forEach(function (w) {
        w.c0 = Math.max(0, Math.min(fullText.length, w.c0 - leading));
        w.c1 = Math.max(w.c0, Math.min(fullText.length, w.c1 - leading));
      });
      words = words.filter(function (w) { return w.c1 > w.c0; });
    }
    lines.push({ t: lineStartMs / 1000, duration: lineDurMs / 1000, text: fullText, words: words, charCount: Math.max(1, fullText.length), source: words.length ? 'yrc-word' : 'yrc-line' });
  });
  return finalizeLyricLineDurations(lines);
}
function renderLyrics(options) {
  options = options || {};
  var renderSignature = typeof stageLyricRenderSignatureForCurrentState === 'function' ? stageLyricRenderSignatureForCurrentState() : '';
  if (options.preserveSame && typeof stageLyricCanPreserveSameRender === 'function' && stageLyricCanPreserveSameRender(renderSignature)) {
    if (typeof markStageLyricsPlaybackResume === 'function') markStageLyricsPlaybackResume(options.reason || 'preserve-same-lyrics');
    return;
  }
  var fallbackTitleOnly = lyricsAreFallbackTitleOnly(lyricsLines);
  var warmupReason = fallbackTitleOnly ? 'renderLyrics-title' : 'renderLyrics';
  var restoreWarmup = typeof stageLyricRestoreWarmupSeconds === 'function' && stageLyricRestoreWarmupSeconds() != null;
  var prewarmReason = restoreWarmup ? 'startup-restore-lyrics' : warmupReason;
  if (typeof invalidateStageLyricPayloadForNewLyrics === 'function') invalidateStageLyricPayloadForNewLyrics('renderLyrics');
  else clearStageLyrics();
  if (typeof stageLyrics !== 'undefined' && stageLyrics && renderSignature) stageLyrics.renderSignature = renderSignature;
  if (typeof requestStageLyricWarmup === 'function') requestStageLyricWarmup(prewarmReason, fallbackTitleOnly ? 120 : 900);
  if (restoreWarmup && typeof scheduleStageLyricRestorePrewarm === 'function') {
    scheduleStageLyricRestorePrewarm(prewarmReason, fallbackTitleOnly ? 40 : 16);
  } else if (typeof scheduleStageLyricPrewarm === 'function') {
    scheduleStageLyricPrewarm(warmupReason, fallbackTitleOnly ? 56 : 32);
  }
  if (!fallbackTitleOnly && typeof scheduleStageLyricSingleLineBootstrapPrewarm === 'function') {
    scheduleStageLyricSingleLineBootstrapPrewarm(prewarmReason, restoreWarmup ? 24 : 44);
  }
  if (!fallbackTitleOnly && typeof scheduleStageLyricFullTrackWarmup === 'function') {
    scheduleStageLyricFullTrackWarmup(restoreWarmup ? 'track-ready-fast' : 'lyrics-ready-preload', restoreWarmup ? 120 : 24);
  }
  // v8: 歌词渲染由 stageLyrics 在每帧 tickLyricsParticles 里推动
}
function toggleLyricsPanel(force) {
  if (force === false) fx.particleLyrics = false;
  else if (force === true) fx.particleLyrics = true;
  else fx.particleLyrics = !fx.particleLyrics;
  if (fx.particleLyrics) {
    createLyricsParticles();
    if (typeof requestStageLyricWarmup === 'function') requestStageLyricWarmup('toggleLyricsPanel', 150);
    if (typeof scheduleStageLyricPrewarm === 'function') scheduleStageLyricPrewarm('toggleLyricsPanel', 48);
    if (typeof scheduleStageLyricFullTrackWarmup === 'function') scheduleStageLyricFullTrackWarmup('track-ready', 220);
  } else {
    clearStageLyrics();
  }
  lyricsVisible = fx.particleLyrics;
}
function updateLyricsHighlight() { /* v8: 由 tickLyricsParticles 接管 */ }

// ============================================================
//  播放列表面板
