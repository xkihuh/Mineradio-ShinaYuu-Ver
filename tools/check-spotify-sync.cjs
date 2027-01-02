'use strict';
// Run after prepare:renderer. All requests terminate here, including the SDK.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const defaultRoot = path.resolve(__dirname, '../public');
const userId = 'synthetic-user';
const device = 'synthetic-sdk';
const album = { id: 'SyntheticPlaylist00001', name: 'Fixture shelf', provider: 'spotify',
  ownedByCurrentUser: true, trackCount: 4 };
const first = { ...album, id: 'SyntheticPlaylist00002', name: 'Other shelf' };
// A repeated occurrence across pages is permitted on Spotify. Keep both positions.
const songs = [1, 2, 1, 3].map(n => {
  const id = 'SyntheticTrack0000000' + n;
  return { id, spotifyId: id, spotifyUri: 'spotify:track:' + id, provider: 'spotify',
    realProvider: 'spotify', playbackTransport: 'spotify', playable: true, source: 'spotify',
    name: 'Fixture track ' + n, duration: 185000, artist: 'Sample', artists: [{ name: 'Sample' }] };
});

async function check(page, root = defaultRoot, componentReady = true) {
  const contextUri = 'spotify:playlist:' + first.id;
  const contextRequests = [];
  let denyContext = false;
  const errors = [], plays = [], pages = [], tracks = [], expectedPlays = [];
  page.setDefaultTimeout(18000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const json = value => route.fulfill({ json: value });
    if (url.origin !== 'http://localhost') return route.abort();
    const offset = Number(url.searchParams.get('offset'));
    switch (url.pathname) {
      case '/api/spotify/status':
        return json({ loggedIn: true, product: 'premium', userId, configured: true, searchReady: true,
          playlistReadScopesReady: true, playbackScopesReady: true, playbackKeyReady: true });
      case '/api/spotify/user/playlists':
        // One filtered row occupies a provider slot. Its cursor must survive deduplication.
        pages.push(offset);
        return json({ loggedIn: true, userId, playlists: offset === 0 ? [first] : offset === 2 ? [first, album] : [],
          hasMore: offset === 0, total: 4, nextOffset: offset === 0 ? 2 : 4 });
      case '/api/spotify/playlist/tracks':
        tracks.push([url.searchParams.get('id'), offset]);
        if (url.searchParams.get('id') === first.id) {
          return json({tracks:[],hasMore:false,playlist:{...first,itemAccess:'restricted',contextUri}});
        }
        if (url.searchParams.get('id') !== album.id) return json({ tracks: [] });
        return json({ userId, playlist: { ...album, itemAccess: 'available' },
          tracks: songs.slice(offset, offset + 2), total: songs.length,
          hasMore: offset === 0, nextOffset: offset + 2 });
      case '/api/spotify/player/play': {
        const body = req.postDataJSON();
        if (body.contextUri) {
          contextRequests.push(body);
          if (denyContext) return route.fulfill({status:403,json:{error:'Forbidden'}});
          await page.evaluate(({uri, tracks}) => {
            const player = window.sdkFixture;
            // A stale SDK event from the previous item must be ignored.
            player.context = {uri: 'spotify:playlist:old'};
            setTimeout(() => {
              player.context = {uri};
              player.tracks = tracks;
              player.index = 0;
              player.play(tracks[0]);
            }, 300);
          }, {uri:body.contextUri,tracks:songs});
          return json({ok:true});
        }
        plays.push({ method: req.method(), uri: body.uri, deviceId: body.deviceId });
        const track = songs.find(s => s.spotifyUri === body.uri);
        if (!track) return route.fulfill({ status: 400, json: { error: 'Unknown URI' } });
        await page.evaluate(track => window.sdkFixture.play(track), track);
        return json({ ok: true });
      }
      case '/api/app/playlists': return json({ playlists: [] });
    }
    const local = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (local.startsWith(root + path.sep) && fs.statSync(local, { throwIfNoEntry: false })?.isFile()) {
      return route.fulfill({ path: local });
    }
    return json({});
  });
  await page.addInitScript(({device, componentReady}) => {
    localStorage.setItem('mineradio-startup-fast-skip-v1', '1');
    localStorage.setItem('mineradio-visual-guide-seen-v2', '1');
    localStorage.setItem('mineradio-playlist-panel-pinned-v1', '1');
    window.desktopWindow = { isDesktop: true, onStateChange() {},
      async getShinaYuuRuntimeStatus() {
        return {widevineReady:componentReady,castlabsComponentsReady:componentReady,castlabsComponentsSupported:true};
      }
    };
    window.Spotify = { Player: class {
      constructor() { window.sdkFixture = this; this.handlers = {}; }
      addListener(event, fn) { this.handlers[event] = fn; }
      async connect() { this.handlers.ready({ device_id: device }); return true; }
      async activateElement() {}
      async setVolume() {}
      async pause() { this.paused = true; }
      async resume() { this.paused = false; }
      play(track) { this.track = track; this.started = performance.now(); this.paused = false; }
      async nextTrack() { this.play(this.tracks[++this.index]); this.handlers.player_state_changed(await this.getCurrentState()); }
      async previousTrack() { this.play(this.tracks[--this.index]); this.handlers.player_state_changed(await this.getCurrentState()); }
      async getCurrentState() {
        const track = this.track;
        if (!track) return null;
        return { context:this.context, paused: this.paused, position: Math.floor(performance.now() - this.started),
          duration: track.duration, track_window: { current_track: {
            id: track.id, uri: track.spotifyUri, name: track.name, artists: track.artists, duration_ms: track.duration
          } } };
      }
    } };
  }, {device,componentReady});
  const card = page.locator('.pl-card[data-playlist-provider="spotify"][data-playlist-id="' + album.id + '"]');
  const titles = page.locator('.pl-detail-row-title');
  async function openPlaylist() {
    await page.locator('#tab-pl').click();
    if (await card.getAttribute('aria-expanded') !== 'true') await card.click();
    await titles.nth(3).waitFor();
    assert.deepEqual(await titles.allTextContents(), songs.map(song => song.name));
  }
  async function confirm(index) {
    await page.waitForFunction(({ index, uri }) => {
      const state = window.spotifyDirectState;
      return window.currentIdx === index && state?.isPlaying && state.currentUri === uri && !state.switchingTrack;
    }, { index, uri: songs[index].spotifyUri });
    assert.deepEqual(await page.evaluate(() => window.playQueue.map(s => [s.provider, s.spotifyUri])),
      songs.map(s => [s.provider, s.spotifyUri]));
    expectedPlays.push({ method: 'POST', deviceId: device, uri: songs[index].spotifyUri });
    assert.deepEqual(plays, expectedPlays);
  }
  try {
    await page.goto('http://localhost/?runtime=castlabs-electron', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('body.empty-home-active #empty-home.sy-orbit-on');
    await page.waitForFunction(() => window.spotifyPlaylists?.length === 2);
    assert.deepEqual(await page.evaluate(() => spotifyPlaylists.map(pl => pl.id)), [first.id, album.id]);
    assert.deepEqual(pages.slice(0, 2), [0, 2]);
    await openPlaylist();
    assert.deepEqual(tracks.slice(0, 2), [[album.id, 0], [album.id, 2]]);
    await page.getByRole('button', { name: 'Phát playlist', exact: true }).click();
    await confirm(0);
    assert.equal(tracks.length,2,'play should reuse the visible detail rows');
    await page.locator('#next-btn').click();
    await confirm(1);
    await openPlaylist();
    // Skip over the repeated first track. A plain next command would choose the wrong URI.
    await titles.nth(3).click();
    await confirm(3);
    await page.locator('#tab-pl').click();
    await page.locator('.pl-card[data-playlist-id="' + first.id + '"]').click();
    await page.waitForFunction(()=>window.playlistPanelDetailState?.playlist?.itemAccess==='restricted');
    denyContext=true;
    assert.equal(await page.evaluate(()=>playPlaylistPanelDetail()),false);
    assert.deepEqual(await page.evaluate(()=>playQueue.map(s=>s.id)),songs.map(s=>s.id));
    denyContext=false;
    assert.equal(await page.evaluate(()=>playPlaylistPanelDetail()),true);
    assert.deepEqual(contextRequests.map(b=>[b.deviceId,b.contextUri]), [[device,contextUri],[device,contextUri]]);
    const assertContext = async index => {
      await page.waitForFunction(({uri,ctx})=> {
        const playing=window.spotifyDirectState;
        return playQueue.length===1 && playQueue[0].radioContext?.contextUri===ctx &&
          playing.currentUri===uri && playing.isPlaying && playQueue[0].spotifyUri===uri;
      },{uri:songs[index].spotifyUri,ctx:contextUri});
    };
    await assertContext(0);
    await page.locator('#next-btn').click();
    await assertContext(1);
    await page.evaluate(()=>window.prevTrack(true));
    await assertContext(0);
    assert.deepEqual(plays,expectedPlays);
    assert.deepEqual(errors, []);
    console.log('Spotify context verified on the in-app device, including denied playback, stale state, next and previous.');
    console.log('Spotify catalog, pagination, duplicate tracks, playlist play, next and row selection passed.');
  } catch (error) {
    console.error({ errors, pages, tracks, plays, state: await page.evaluate(() => ({
      body: document.body.className, panel: document.querySelector('#playlist-panel')?.className,
      tab: window.queueViewTab, index: window.currentIdx, song: window.spotifyDirectState?.currentUri
    })) });
    throw error;
  }
}

module.exports = check;
if (require.main === module) (async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--disable-webgl', '--disable-background-networking'] });
  try { await check(await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
