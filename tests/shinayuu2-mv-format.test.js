'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const file = path.resolve(__dirname, '../music-providers.js');
const providers = new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
const id = 'testvideo01';
const url = name => 'https://video.invalid/' + name;
const avc = { url: url('test.mp4'), format_id: '137', vcodec: 'avc1.640028', acodec: 'none',
  width: 1920, height: 1080, fps: 30, protocol: 'https', ext: 'mp4' };
const av1 = { ...avc, url: url('large.mp4'), format_id: '401', vcodec: 'av01.0.12M.08',
  width: 3840, height: 2160, fps: 60, dynamic_range: 'HDR10' };

function fixture(input = {}) {
  let now = Date.now();
  const ctx = vm.createContext({
    __dirname: path.dirname(file), module: { exports: {} }, require: createRequire(file),
    process: { env: {}, versions: {}, platform: 'win32' }, URLSearchParams, URL, Buffer,
    structuredClone, setTimeout, clearTimeout,
    Date: class extends Date { static now() { return now; } },
    fetch: async () => { throw new Error('External requests are disabled'); },
  });
  providers.runInContext(ctx);
  const calls = [];
  const state = {
    api: ctx.module.exports, input, ctx, calls,
    advance: ms => { now += ms; },
  };
  ctx.findNodeRuntime = () => '';
  ctx.prepareYouTubeEngine = async () => ({ executable: 'dummy' });
  ctx.youtubeBrowserCookieBundle = async () => ({});
  ctx.ytDlpBrowserCookieSources = () => [];
  ctx.runChild = async (command, args, options) => {
    calls.push({ command, args, options });
    if (state.input instanceof Error) throw state.input;
    return { stdout: JSON.stringify(state.input) };
  };
  ctx.getYouTubeClient = async () => {
    if (!state.client) throw new Error('No fixture client');
    return state.client;
  };
  return state;
}

test('MV selects a direct video when the preferred format is an HLS or DASH manifest', async () => {
  for (const bad of [
    { ...av1, protocol: 'm3u8_native' },
    { ...av1, url: url('api/manifest/hls_playlist/test') },
    { ...av1, url: url('test.m3u8?x=1') },
    { ...av1, url: url('test.mpd') },
    { ...av1, protocol: 'http_dash_segments', fragments: [{ url: url('segment') }] },
    { ...av1, has_drm: true },
  ]) {
    const { api } = fixture({ ...bad, requested_downloads: [bad], formats: [bad, avc] });
    const result = await api.resolveYouTubeVideoBackground(id, 'max');
    assert.equal(result.url, avc.url);
    assert.equal(result.mimeType, 'video/mp4');
    assert.equal(result.formatId, avc.format_id);
    assert.equal(result.proxyUrl, '/api/media?stream=' + result.streamToken);
    assert.equal(api.getYouTubeStreamDescriptor(result.streamToken).url, avc.url);
  }
});

test('Audio-only, artwork and unusable wrappers cannot masquerade as MV streams', async () => {
  for (const bad of [
    { ...av1, vcodec: 'none' },
    { ...av1, mime_type: 'audio/mp4' },
    { ...av1, url: url('stream?mime=audio%2Fwebm') },
    { ...av1, ext: 'mhtml' },
    { ...av1, url: url('stream?expire=10') },
    { url: url('unknown') },
  ]) {
    const { api } = fixture({ ...bad, requested_downloads: [bad], formats: [bad] });
    await assert.rejects(api.resolveYouTubeVideoBackground(id), { code: 'YOUTUBE_BACKGROUND_VIDEO_UNAVAILABLE' });
  }
  const { api } = fixture({ requested_formats: [{ url: url('audio'), vcodec: 'none' }, avc] });
  const result = await api.resolveYouTubeVideoBackground(id, 'fhd');
  assert.equal(result.url, avc.url);
});

test('Maximum and compatibility retries use distinct selections and cache entries', async () => {
  const { api, calls } = fixture({ ...av1, formats: [av1, avc] });
  const full = await api.resolveYouTubeVideoBackground(id, 'max');
  const compat = await api.resolveYouTubeVideoBackground(id, 'max', { compatibility: true });
  assert.equal(full.height, 2160);
  assert.equal(compat.height, 1080);
  assert.equal(compat.videoCodec, avc.vcodec);
  assert.equal(compat.availableMaxHeight, 2160);
  const next = await api.resolveYouTubeVideoBackground(id, 'max');
  assert.equal(next.url, full.url);
  assert.notEqual(next.streamToken, full.streamToken);
  assert.equal(calls.length, 2);
});

test('Innertube fallback chooses an available format for Auto and a compatible format after failure', async () => {
  const f = fixture(new Error('No video engine'));
  const rows = [
    { ...avc, itag: 137, has_video: true, quality_label: '1080p', mime_type: 'video/mp4; codecs="avc1.640028"' },
    { ...av1, itag: 401, has_video: true, quality_label: '2160p60 HDR', mime_type: 'video/mp4; codecs="av01.0.12M.08"' },
  ];
  const requests = [];
  f.client = {
    getBasicInfo: async () => ({ streaming_data: { adaptive_formats: rows } }),
    getStreamingData: async (_, options) => {
      requests.push(options);
      const choice = rows.find(row => options.itag === row.itag);
      if (!choice) throw new Error('No exact quality_label match');
      return choice;
    },
  };
  for (const [quality, settings] of [['auto', {}], ['max', { compatibility: true }]]) {
    const result = await f.api.resolveYouTubeVideoBackground(id, quality, settings);
    assert.equal(result.url, avc.url);
    assert.equal(result.engine, 'youtubei.js-video-fast');
    assert.equal(requests.at(-1).itag, 137);
  }
  f.client.getStreamingData = async () => ({ url: url('wrong'), mime_type: 'audio/webm', has_video: false });
  await assert.rejects(f.api.resolveYouTubeVideoBackground(id, 'max'), { code: 'YOUTUBE_BACKGROUND_VIDEO_UNAVAILABLE' });
});

test('Expired stream refresh keeps the original token tied to this video and original expiry', async () => {
  const f = fixture(avc);
  const original = await f.api.resolveYouTubeVideoBackground(id);
  const old = f.api.getYouTubeStreamDescriptor(original.streamToken);
  f.advance(60000);
  f.input = { ...avc, url: url('fresh.mp4') };
  const fresh = await f.api.resolveYouTubeVideoBackground(id, 'auto', { refresh: true });
  const descriptor = f.api.getYouTubeStreamDescriptor(fresh.streamToken);
  const update = row => f.api.refreshYouTubeStreamDescriptor(original.streamToken, row);
  assert.equal(update({ ...descriptor, videoId: 'other' }), null);
  assert.equal(update({ ...descriptor, mediaKind: 'audio' }), null);
  assert.equal(update(descriptor).expiresAt, old.expiresAt);
  assert.equal(f.api.getYouTubeStreamDescriptor(original.streamToken).url, fresh.url);
  f.advance(11 * 60000);
  assert.equal(update(descriptor), null);
});

test('All video extraction attempts share a deadline shorter than the renderer timeout', async () => {
  const f = fixture();
  const budgets = [];
  f.ctx.runChild = async (_, args, options) => {
    budgets.push(options.timeoutMs);
    f.advance(6500);
    throw new Error('requested format is not available');
  };
  f.client = { getStreamingData: async () => avc };
  const fallback = await f.api.resolveYouTubeVideoBackground(id, 'max');
  assert.equal(fallback.url, avc.url);
  assert.deepEqual(budgets, [12000, 5500]);
});

test('Stalled video engine preparation reaches the fallback without starting a late extractor', async () => {
  const f = fixture();
  f.ctx.prepareYouTubeEngine = () => new Promise(() => {});
  f.ctx.setTimeout = callback => setTimeout(callback, 5);
  f.client = { getStreamingData: async () => avc };
  const result = await f.api.resolveYouTubeVideoBackground(id, 'max');
  assert.equal(result.engine, 'youtubei.js-video-fast');
  assert.equal(f.calls.length, 0);
});

test('Short proxy refresh budget leaves time for playback fallback', async () => {
  const f = fixture(avc);
  await f.api.resolveYouTubeVideoBackground(id, 'auto', { refresh: true, deadlineAt: f.ctx.Date.now() + 6000 });
  assert.equal(f.calls[0].options.timeoutMs, 4000);
  await assert.rejects(f.api.resolveYouTubeVideoBackground(id, 'auto', {
    refresh: true, deadlineAt: f.ctx.Date.now() - 100,
  }), /MV_RESOLVER_TIMEOUT/);
  assert.equal(f.calls.length, 1);
});

test('A direct WebM within the requested tier outranks an oversized AVC stream', async () => {
  const webm = { ...avc, ext: 'webm', height: 720, width: 1280, fps: 60, url: url('sample.webm'), vcodec: 'vp9' };
  const f = fixture({ ...avc, formats: [webm, avc] });
  const result = await f.api.resolveYouTubeVideoBackground(id, '720p', { compatibility: true });
  assert.equal(result.height, 720);
  assert.equal(result.mimeType, 'video/webm');
});

const hlsRow = { ...avc, url: 'https://manifest.googlevideo.com/api/manifest/hls_playlist/95/index.m3u8',
  protocol: 'm3u8_native', format_id: '95' };

test('HLS-only first result cannot suppress a later direct source', async () => {
  const f = fixture({id, formats:[hlsRow]});
  const run = f.ctx.runChild;
  f.ctx.runChild = async (...args) => {
    const result = await run(...args);
    f.input = {id, formats:[avc]};
    return result;
  };
  const stream = await f.api.resolveYouTubeVideoBackground(id, 'fhd');
  assert.equal(f.calls.length, 2);
  assert.equal(stream.url, avc.url);
  assert.equal(stream.hasHlsFallback, true);
  const second = await f.api.resolveYouTubeVideoBackground(id, 'fhd', {hls:true});
  assert.equal(second.transport, 'hls');
  assert.equal(f.calls.length, 2);
});

test('A valid clear HLS rendition uses a scoped loader, never the single-file proxy', async () => {
  const f = fixture({id, formats:[hlsRow]});
  const stream = await f.api.resolveYouTubeVideoBackground(id, 'max');
  assert.equal(f.calls.length, 2);
  assert.equal(stream.proxyUrl, '/api/mv-hls?stream=' + stream.streamToken);
  assert.equal(f.api.getYouTubeStreamDescriptor(stream.streamToken).transport, 'hls');
  f.advance(13 * 60000);
  assert.equal(f.api.getYouTubeStreamDescriptor(stream.streamToken).videoId, id);
  await assert.rejects(f.api.resolveYouTubeVideoBackground('other', 'fhd', {hls:true}));
});

test('HLS rejects unrelated IDs, malformed hosts, expired, encrypted and non-video choices', async () => {
  for (const input of [
    {id:'other',formats:[hlsRow]}, {...hlsRow,has_drm:true}, {...hlsRow,vcodec:'none'},
    {...hlsRow,url:'https://googlevideo.com.example.com/not-allowed'},
    {...hlsRow,url:'http://manifest.googlevideo.com/test.m3u8'},
    {...hlsRow,url:hlsRow.url+'?expire=10'}
  ]) {
    await assert.rejects(fixture(input).api.resolveYouTubeVideoBackground(id,'fhd'));
  }
});

test('Valid video siblings start immediately and a compatibility retry avoids the failed format', async () => {
  const f = fixture(new Error('unexpected'));
  const smaller = {...avc,format_id:'136',height:720,width:1280,url:url('smaller.mp4')};
  f.ctx.rememberMvRenditions(id,{id,formats:[avc,smaller,{...avc,vcodec:'none',url:url('audio')}]});
  const result = await f.api.resolveYouTubeVideoBackground(id,'fhd');
  assert.equal(result.url,avc.url);
  const alternate = await f.api.resolveYouTubeVideoBackground(id,'fhd',{refresh:true,compatibility:true,avoid:'137'});
  assert.equal(alternate.url,smaller.url);
  assert.equal(f.calls.length,0);
  f.input = {id,formats:[{...avc,url:url('fresh.mp4')}]};
  const fresh = await f.api.resolveYouTubeVideoBackground(id,'fhd',{refresh:true});
  assert.equal(f.calls.length,1);
  assert.equal(fresh.url,url('fresh.mp4'));
});

test('The library uses a single fixed-tier response without a second network call', async () => {
  const f = fixture(new Error('offline'));
  const player = {};
  let requested = 0;
  f.client = {session: {player}, getBasicInfo: async () => {
    requested++;
    return {streaming_data: {adaptive_formats: [{...avc,itag:137,mime_type:'video/mp4'}]},
      chooseFormat: opts => {
        assert.equal(opts.itag,137);
        return {...avc, itag:137, decipher: async p=>{assert.equal(p,player);return avc.url;}};
      }};
  }};
  const stream = await f.api.resolveYouTubeVideoBackground(id,'fhd');
  assert.equal(stream.url,avc.url);
  assert.equal(requested,1);
});

test('Late MV lookup is local, scoped to the playing ID, expiring and survives a failed manual refresh', async () => {
  const f = fixture(new Error('offline'));
  const lookup = (key = id) => f.api.resolveYouTubeVideoBackground(key, 'max', {playback:true});
  await assert.rejects(lookup(), {code:'MV_PLAYBACK_UNAVAILABLE'});
  assert.equal(f.calls.length,0);
  await assert.rejects(f.api.resolveYouTubeVideoBackground(id,'max'));
  const before = f.calls.length;
  f.ctx.rememberMvRenditions(id, {id,formats:[avc,hlsRow]});
  await assert.rejects(lookup('another-id'), {code:'MV_PLAYBACK_UNAVAILABLE'});
  assert.equal((await lookup()).url,avc.url);
  assert.equal(f.calls.length,before);
  assert.equal((await f.api.resolveYouTubeVideoBackground(id,'max',{refresh:true})).url,avc.url);
  assert(f.calls.length>before);
  f.advance(10*60*1000+1);
  await assert.rejects(lookup(), {code:'MV_PLAYBACK_UNAVAILABLE'});
});

test('A failed HLS first frame can reach the independent direct client once', async () => {
  const f = fixture({id,formats:[hlsRow]});
  let calls=0;
  f.client={getStreamingData: async () => {
    ++calls;
    return {...avc,itag:137,has_video:true,mime_type:'video/mp4'};
  }};
  const hls = await f.api.resolveYouTubeVideoBackground(id,'max');
  assert.equal(hls.transport,'hls');
  assert.equal(calls,0);
  const direct = await f.api.resolveYouTubeVideoBackground(id,'max',{compatibility:true, refresh:true, avoid:hls.formatId});
  assert.equal(calls,1);
  assert.equal(direct.url,avc.url);
  assert.equal(direct.engine,'youtubei.js-video-fast');
  assert.equal((await f.api.resolveYouTubeVideoBackground(id,'max',{hls:true})).transport,'hls');
});
