'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('HTML playback uses the provider-owned proxy URL before rebuilding a raw upstream URL', () => {
  const start = read('public/js/modules/05-playback/13-playback-start-audio.js');
  assert.match(start, /function playbackMediaUrlFromDescriptor\(data\)/);
  assert.match(start, /return String\(data\.proxyUrl \|\| data\.url \|\| ''\)\.trim\(\);/);
  assert.match(start, /var proxyAudioUrl = opts\.preloadedProxyAudioUrl \|\| playbackMediaUrlFromDescriptor\(data\);/);
  assert.doesNotMatch(start, /opts\.preloadedProxyAudioUrl \|\| '\/api\/audio\?url=' \+ encodeURIComponent\(data\.url\)/);
});

test('Cuefield and beat prefetch preserve the provider-owned playback proxy', async () => {
  const vm = require('node:vm');
  const automix = read('public/js/modules/05-playback/18-cuefield-automix-integration.js');
  const beat = read('public/js/modules/03-beat/00-tempo-worker-cache-prefetch.js');
  const player = read('public/js/modules/05-playback/13-playback-start-audio.js');
  const extract = (body, name) => body.match(new RegExp('^(?:async )?function ' + name + '[(][^]*?^}', 'm'))[0];
  const ctx = vm.createContext({ songProviderKey: () => 'youtube' });
  vm.runInContext(extract(player, 'playbackMediaUrlFromDescriptor') + '\n' + extract(beat, 'fetchBeatPrefetchAudioUrl'), ctx);
  assert.match(automix, /window\.playbackMediaUrlFromDescriptor\(data\)/);
  for (const data of [{ proxyUrl: '/api/audio?stream=example' },
    { proxyUrl: '/api/audio?stream=example', url: 'https://test.invalid/media' }]) {
    ctx.resolveAlbumGaplessPlaybackData = async () => data;
    assert.equal(await ctx.fetchBeatPrefetchAudioUrl({ id: 'fixture' }), data.proxyUrl);
  }
  assert.equal(ctx.playbackMediaUrlFromDescriptor({url:'/api/local/audio'}), '/api/local/audio');
  assert.equal(ctx.playbackMediaUrlFromDescriptor({url:'https://test.invalid/media'}),
    '/api/audio?url=https%3A%2F%2Ftest.invalid%2Fmedia');
});

test('generated renderer bundle contains the same proxy ownership fix', () => {
  const bundle = read('public/js/shinayuu-index-bundle.js');
  assert.match(bundle, /function playbackMediaUrlFromDescriptor\(data\)/);
  assert.match(bundle, /var proxyAudioUrl = opts\.preloadedProxyAudioUrl \|\| playbackMediaUrlFromDescriptor\(data\);/);
});
