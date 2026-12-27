'use strict';
// Offline renderer smoke test. Run after prepare:renderer with Playwright installed.
// --baseline measures the old all-at-once renderer with the same mock delays.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../public');
const baseline = process.argv.includes('--baseline');
const providers = ['spotify', 'youtube-music', 'youtube-video'];
const modes = ['netease', 'ytmusic', 'ytvideo'];
const probe = 'Lumen';
const requests = [];
const errors = [];

function songs(query, provider) {
  return [1, 2].map(n => ({
    id: query + '-' + provider + n, name: query + ' ' + provider + ' ' + n,
    artist: 'Fixture ' + n, duration: 200000, playable: true,
    provider: provider === 'youtube-music' ? 'youtube' : provider
  }));
}

async function check(page) {
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'localhost') return route.fulfill({ json: {} });
    const match = url.pathname.match(/^\/api\/(spotify|youtube-music|youtube-video)\/search$/);
    if (match) {
      const provider = match[1], query = url.searchParams.get('keywords');
      const limit = Number(url.searchParams.get('limit'));
      const offset = Number(url.searchParams.get('offset'));
      requests.push({ query, provider, limit, offset });
      if (query === 'Pages') {
        const rows = Array.from({ length: offset ? 3 : limit }, (_, i) => ({
          id: 'page' + (offset + i), name: query + ' song ' + (offset + i),
          artist: 'Test', duration: 180000, playable: true, provider,
        }));
        return route.fulfill({ json: { songs: rows, limit, nextOffset: offset + rows.length, hasMore: !offset } });
      }
      if (query === 'Partial' && provider === 'spotify') {
        return route.fulfill({ status: 503, json: { error: 'Temporary outage' } });
      }
      const ms = query === probe ? [1200, 70, 160][providers.indexOf(provider)]
        : query === 'Obsolete' || query === 'Dismiss' ? 800 : 60;
      await delay(ms);
      return route.fulfill({ json: { songs: songs(query, provider), limit, hasMore: false } });
    }
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return route.fulfill({ path: file });
    }
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(() => {
    localStorage.setItem('mineradio-startup-fast-skip-v1', '1');
    localStorage.setItem('mineradio-visual-guide-seen-v2', '1');
    window.desktopWindow = { isDesktop: true, onStateChange() {} };
    window.shinayuuLowLatencyPlayback = false;
  });
  page.setDefaultTimeout(12000);
  await page.goto('http://localhost/', { waitUntil: 'domcontentloaded', timeout: 75000 });
  await page.waitForSelector('body.empty-home-active #empty-home.sy-orbit-on');
  await page.waitForSelector('#shinayuu-native-settings-section', { state: 'attached' });
  await page.evaluate(() => {
    window.runLoginGuideParticles = window.showLoginModal = () => {};
    window.shinayuuLowLatencyPlayback = false;
    window.prefetchSearchResultPlayback = () => false;
    window.spotifyLoginStatus = { ...window.spotifyLoginStatus, loggedIn: true, searchReady: true };
    window.queueSongNext = song => { window.queued = song.name; };
    window.playQueueAt = index => { window.played = window.playQueue[index].name; };
    const input = document.querySelector('#search-input');
    const results = document.querySelector('#search-results');
    window.timings = [];
    window.stale = [];
    input.addEventListener('input', () => {
      if (input.value) window.timings.push({ query: input.value, start: performance.now() });
    }, true);
    new MutationObserver(() => {
      const rows = [...results.querySelectorAll('.search-result-title')];
      if (!rows.length || !results.classList.contains('show') || !rows[0].getClientRects().length) return;
      const timing = window.timings.at(-1);
      if (!timing) return;
      if (rows.some(row => !row.textContent.startsWith(timing.query + ' '))) {
        window.stale.push(rows[0].textContent);
        return;
      }
      const elapsed = Math.round(performance.now() - timing.start);
      if (timing.first == null) {
        timing.first = elapsed;
        timing.firstRows = rows.length;
      }
      if (rows.length === 6 && timing.complete == null) timing.complete = elapsed;
    }).observe(results, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  });

  const input = page.locator('#search-input');
  const titles = page.locator('#search-results.show .search-result-title');
  const names = (query, sources = providers) => sources.flatMap(source => songs(query, source).map(song => song.name));
  async function verify(query, sources = providers) {
    const expected = names(query, sources);
    await page.waitForFunction(expected => {
      const rows = [...document.querySelectorAll('#search-results.show .search-result-title')];
      return rows.length === expected.length && rows.every((row, i) => row.textContent.startsWith(expected[i]));
    }, expected);
    assert.deepEqual(await page.evaluate(() => window.playlist.map(song => song.name)), expected);
  }
  await input.fill(probe);
  await verify(probe);
  const first = await page.evaluate(() => timings[0]);
  console.log('All, input to first DOM row including debounce: %d ms (%d rows), all providers: %d ms',
    first.first, first.firstRows, first.complete);
  console.log('Synthetic endpoint delays in ms: Spotify 1200, YouTube Music 70, YouTube Video 160');
  assert.deepEqual(requests.map(r => r.provider).sort(), [...providers].sort());
  if (!baseline) {
    assert.ok(first.firstRows < 6, 'First results must appear before slow Spotify');
    for (const { provider, limit } of requests) assert.equal(limit, provider === 'spotify' ? 10 : 18);
  }
  // Simple mode exposes All. Open the existing DIY controls for provider tabs.
  await page.evaluate(() => applyDiyMode(true, { save: false }));
  for (const [index, mode] of modes.entries()) {
    await page.locator('#search-mode-' + mode).click();
    await verify(probe, [providers[index]]);
  }
  await page.locator('#search-mode-song').click();
  await verify(probe);
  await input.fill('');
  await input.fill(probe);
  await verify(probe);
  const repeat = await page.evaluate(() => timings.at(-1));
  console.log('Repeated query, input to first DOM row including debounce: %d ms', repeat.first);

  if (!baseline) {
    await input.fill('Partial');
    await verify('Partial', providers.slice(1));
    await input.fill('');
    await page.locator('#search-mode-netease').click();
    await input.fill('Pages');
    await page.waitForFunction(() => window.playlist.length >= 10);
    const initial = await page.evaluate(() => playlist.slice(0, 10).map(song => song.id));
    await page.locator('#search-results').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForFunction(() => document.querySelectorAll('#search-results .search-result').length === 13);
    const ids = await page.evaluate(() => playlist.map(song => song.id));
    assert.deepEqual(ids.slice(0, 10), initial);
    assert.equal(new Set(ids).size, 13);
    assert.deepEqual(requests.filter(row => row.query === 'Pages').map(row => row.offset), [0, 10]);
    await input.fill('');
    await page.locator('#search-mode-song').click();
    console.log('Provider outage and pagination without duplicate or reordered rows passed');
  }

  async function beginSlow(query) {
    const started = page.waitForRequest(request => new URL(request.url()).searchParams.get('keywords') === query);
    await input.fill(query);
    await started;
  }
  await beginSlow('Obsolete');
  await input.fill('Interim');
  await input.fill('Current');
  await verify('Current');
  await delay(950);
  await verify('Current');
  assert.deepEqual(await page.evaluate(() => stale), []);
  await beginSlow('Dismiss');
  await input.press('Escape');
  await delay(950);
  assert.equal(await page.locator('#search-results.show').count(), 0);

  await input.fill('Selected');
  await verify('Selected');
  await page.locator('#search-results .add-btn').nth(3).click();
  assert.equal(await page.evaluate(() => queued), names('Selected')[3]);
  await titles.nth(4).click();
  assert.equal(await page.evaluate(() => played), names('Selected')[4]);
  assert.deepEqual(errors, []);
  console.log('Provider tabs, ordering, repeat, rapid changes, Escape, queue and play passed');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-webgl'] });
  try { await check(await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
