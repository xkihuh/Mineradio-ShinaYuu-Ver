'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('The active search dispatcher honors offsets and keeps the legacy alias only when requested', async () => {
  const source = read('server.js');
  const handlers = ['sendCatalogSearch', 'handleModernMusicRoute'].map(name =>
    source.match(new RegExp('^async function ' + name + '[(][^]*?^}', 'm'))[0]);
  const rows = (provider, size, offset = 0) => Array.from({ length: size }, (_, i) => ({ provider, index: i + offset }));
  const route = require('node:vm').runInNewContext(handlers.join('\n') + '\nhandleModernMusicRoute', {
    requestBaseUrl: () => 'http://localhost/',
    sendJSON: (res, body) => { res.body = body; },
    modernProviderError: (_, err) => { throw err; },
    musicProviders: {
      spotifySearch: (_, size, offset) => rows('spotify', size, offset),
      youtubeMusicSearch: (_, size) => rows('youtube-music', size),
      youtubeVideoSearch: (_, size) => rows('youtube-video', size),
    },
  });
  for (const provider of ['spotify', 'youtube-music', 'youtube-video']) {
    const endpoint = '/api/' + provider + '/search';
    for (const compact of [0, 1]) {
      const url = new URL(endpoint + '?keywords=fixture&offset=10&limit=10&compact=' + compact, 'http://localhost');
      const res = {};
      assert.equal(await route({ method: 'GET' }, res, url, endpoint), true);
      assert.equal(res.body.provider, provider);
      assert.equal(res.body.songs.length, 10);
      assert.deepEqual(res.body.songs[0], { provider, index: 10 });
      assert.equal(res.body.nextOffset, 20);
      assert.equal(res.body.hasMore, true);
      assert.equal(res.body.result, compact ? undefined : res.body.songs);
    }
  }
});

test('panel opacity and update controls are registered in the visible task-first console', () => {
  const html = read('public/index.html');
  const layout = read('public/js/modules/07-fx/09-console-workspace.js');
  assert.match(html, /id="fx-ui-panel-opacity"/);
  assert.match(layout, /fxConsoleItem\('fx-ui-panel-opacity'/);
  assert.match(html, /id="shinayuu-update-check-card"/);
  assert.match(layout, /fxConsoleItem\('shinayuu-update-check-card'/);
});

test('search history and results have no artificial vertical offset after the source tabs', () => {
  const css = read('public/css/shinayuu-alpha3.0.5-fixes.css');
  assert.match(css, /#search-stack #search-results\{margin-top:0!important;top:auto!important/);
  assert.match(css, /#search-results\.search-history-surface\{margin-top:0!important\}/);
});

test('custom media selection verifies the file, exits Wallpaper Engine and then applies the media', () => {
  const js = read('public/js/shinayuu-background-media-library.js');
  assert.match(js, /verifyMediaItem/);
  assert.match(js, /window\.deactivateWallpaperEngineBackground/);
  assert.match(js, /await Promise\.resolve\(window\.deactivateWallpaperEngineBackground\(true\)\)/);
  assert.match(js, /window\.setCustomBackgroundMedia\(\{/);
});
