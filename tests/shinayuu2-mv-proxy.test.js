'use strict';

// Exercise the actual app server and Node HTTP stack. The upstream only
// serves synthetic bytes on loopback, never a provider or a music service.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const fixture = Buffer.from('abcdefghijklmnopqrstuvwxyz');
const tokens = new Map();
const requests = [];
const dataDir = mkdtempSync(join(tmpdir(), 'shinayuu-mv-'));
let app, appUrl, origin, upstream, nextRefresh, cancelStarted, cancelClosed;
const proxy = (token, options = {}) => fetch(appUrl + '/api/media?stream=' + token, {
  signal: AbortSignal.timeout(5000), ...options,
});
function video(path, overrides = {}) {
  return { mediaKind: 'video', videoId: 'video-id', url: origin + path, mimeType: 'video/mp4',
    requestedQuality: 'fhd', compatibility: false, formatId: '137', ...overrides };
}

before(async () => {
  upstream = http.createServer((req, res) => {
    requests.push({ path: req.url, method: req.method, headers: req.headers });
    if (req.url === '/out-of-range') return res.writeHead(416, { 'Content-Range': 'bytes */26' }).end();
    if (req.url === '/playing') {
      res.on('close', () => cancelClosed());
      res.writeHead(200, { 'Content-Type': 'video/mp4' });
      res.write(fixture);
      return;
    }
    if (req.url === '/pending') {
      res.on('close', () => cancelClosed());
      cancelStarted();
      return;
    }
    if (req.url === '/expired') return res.writeHead(403).end();
    if (req.url === '/manifest') return res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }).end('#EXTM3U');
    if (req.url === '/html') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html/>');
    if (req.url === '/bad-offset') {
      return res.writeHead(206, { 'Content-Range': 'bytes 0-3/26', 'Content-Length': 4 }).end('abcd');
    }
    const range = req.headers.range && req.headers.range.match(/^bytes=(\d+)-(\d*)$/);
    if (req.headers.range && !range) return res.writeHead(416).end();
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Number(range[2]) : fixture.length - 1;
    const bytes = fixture.subarray(start, end + 1);
    if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + fixture.length);
    res.writeHead(range ? 206 : 200, {
      'Content-Type': req.url === '/webm' ? 'video/webm' : 'application/octet-stream',
      'Content-Length': bytes.length,
    });
    res.end(bytes);
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  origin = 'http://127.0.0.1:' + upstream.address().port;
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '0';
  process.env.SHINAYUU_DATA_DIR = dataDir;
  const providers = require('../music-providers');
  providers.prepareYouTubeEngine = async () => ({ engine: 'mock' });
  providers.getYouTubeStreamDescriptor = key => tokens.get(key);
  providers.refreshYouTubeStreamDescriptor = (key, descriptor) => {
    tokens.set(key, descriptor);
    return descriptor;
  };
  providers.resolveYouTubeVideoBackground = async (id, quality, opts) => {
    const streamToken = opts.refresh ? nextRefresh : 'first';
    const data = tokens.get(streamToken);
    return { ...data, streamToken, proxyUrl: '/api/media?stream=' + streamToken, playable: true };
  };
  app = require('../server');
  await once(app, 'listening');
  appUrl = 'http://127.0.0.1:' + app.address().port;
});

after(async () => {
  for (const server of [app, upstream]) {
    if (!server) continue;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  rmSync(dataDir, { recursive: true, force: true });
});

test('MV endpoint retains the local proxy URL and keeps upstream headers on the server', async () => {
  tokens.set('first', video('/first', { headers: { Cookie: 'dummy' } }));
  const result = await (await fetch(appUrl + '/api/youtube-video/song/video?id=video-id')).json();
  assert.equal(result.proxyUrl, '/api/media?stream=first');
  assert.equal(result.mediaKind, 'video');
  assert.equal(result.headers, undefined);
  assert.notEqual(result.url, origin + '/first');
});

test('MV proxy preserves the actual browser byte range and a single client identity', async () => {
  tokens.set('seek', video('/seek', {
    headers: { range: 'bytes=0-1', 'user-agent': 'fixture', 'Accept-Encoding': 'gzip, deflate', 'Content-Length': '100' },
  }));
  const res = await proxy('seek', { headers: { Range: 'bytes=6-9' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 6-9/26');
  assert.equal(res.headers.get('content-length'), '4');
  assert.equal(res.headers.get('content-type'), 'video/mp4');
  assert.equal(await res.text(), 'ghij');
  const headers = requests.at(-1).headers;
  assert.equal(headers.range, 'bytes=6-9');
  assert.equal(headers['user-agent'], 'fixture');
  assert.doesNotMatch(headers['accept-encoding'] || '', /gzip|deflate/);
});

test('MV metadata probes honor HEAD and explicit upstream video type', async () => {
  tokens.set('head', video('/webm'));
  const res = await proxy('head', { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'video/webm');
  assert.equal(requests.at(-1).method, 'HEAD');
  assert.equal(await res.text(), '');
});

test('MV proxy cannot mislabel an HTML page, manifest or misplaced chunk as an MP4', async () => {
  for (const path of ['/html', '/manifest', '/bad-offset']) {
    tokens.set('reject', video(path));
    const res = await proxy('reject', { headers: { Range: 'bytes=4-7' } });
    assert.equal(res.status, 502, path);
    assert.doesNotMatch(res.headers.get('content-type'), /^video/);
    await res.text();
  }
});

test('A renewed URL is used for subsequent range reads of the original video token', async () => {
  const before = requests.length;
  tokens.set('old', video('/expired'));
  tokens.set('new', video('/fresh'));
  nextRefresh = 'new';
  for (const start of [2, 10]) {
    const res = await proxy('old', { headers: { Range: 'bytes=' + start + '-' } });
    assert.equal(res.status, 206);
    assert.equal(await res.text(), fixture.subarray(start).toString());
  }
  assert.deepEqual(requests.slice(before).map(item => item.path), ['/expired', '/fresh', '/fresh']);
});

test('A seek cannot splice an incompatible encoding into a partially loaded video', async () => {
  tokens.set('old-format', video('/expired'));
  tokens.set('new-format', video('/webm', { formatId: '248', mimeType: 'video/webm' }));
  nextRefresh = 'new-format';
  const res = await proxy('old-format', { headers: { Range: 'bytes=9-' } });
  assert.ok(res.status >= 400);
  await res.text();
});

test('An invalid seek returns 416 with the actual length without refreshing credentials', async () => {
  const before = requests.length;
  tokens.set('oor', video('/out-of-range'));
  const res = await proxy('oor', { headers: { Range: 'bytes=99-' } });
  assert.equal(res.status, 416);
  assert.equal(res.headers.get('content-range'), 'bytes */26');
  assert.equal(requests.length, before + 1);
  await res.text();
});

test('Unknown tokens fail locally instead of silently changing URL', async () => {
  const before = requests.length;
  const res = await fetch(appUrl + '/api/media?stream=unknown&url=' + encodeURIComponent(origin + '/other'));
  assert.equal(res.status, 410);
  assert.equal(requests.length, before);
  await res.text();
});

async function assertClosed(closed) {
  let timer;
  try {
    await Promise.race([closed, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('upstream still open')), 1500);
    })]);
  } finally { clearTimeout(timer); }
}

test('Stopping an MV aborts a pending upstream request before headers arrive', {timeout: 5000}, async () => {
  const controller = new AbortController();
  const started = new Promise(resolve => { cancelStarted = resolve; });
  const closed = new Promise(resolve => { cancelClosed = resolve; });
  tokens.set('stop', video('/pending'));
  const done = assert.rejects(proxy('stop', { signal: controller.signal }), { name: 'AbortError' });
  await started;
  controller.abort();
  await done;
  await assertClosed(closed);
});

test('Stopping after the first frame closes the still-streaming upstream', async () => {
  const closed = new Promise(resolve => { cancelClosed = resolve; });
  tokens.set('playing', video('/playing'));
  const res = await proxy('playing');
  const reader = res.body.getReader();
  assert.equal(Buffer.from((await reader.read()).value).toString(), fixture.toString());
  await reader.cancel();
  await assertClosed(closed);
});
