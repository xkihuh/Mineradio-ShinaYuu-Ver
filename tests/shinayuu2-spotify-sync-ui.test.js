'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.resolve(__dirname, '../public/js/modules', file), 'utf8');
const shell = read('06-lyrics/01-playlist-panel-shell.js');
const startup = read('10-shell/05-startup-bindings.js');
const panel = read('06-lyrics/02-playlist-detail.js');
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { resolve, promise };
}

// Exercise the real account, pagination, and footer functions with isolated
// transport and clock implementations. No live credentials or service calls.
function fixture() {
  const timers = new Set();
  const requests = [];
  const failures = [];
  const ui = vm.createContext({
    AbortController, document: { getElementById: () => null, body: { classList: { contains: () => true } } },
    window: {}, console: { warn: (...args) => failures.push(args) },
    setTimeout(run, delay) { const timer = { run, delay }; timers.add(timer); return timer; },
    clearTimeout: timer => timers.delete(timer),
    spotifyLoginStatus: { loggedIn: false }, youtubeLoginStatus: { loggedIn: false },
    loginStatus: {}, activeAccountProvider: 'spotify', loginProvider: 'spotify',
    spotifyLoginWasLoggedIn: false, youtubeLoginWasLoggedIn: false,
    hasPlatformLogin: () => true, firstLoggedProvider: () => 'youtube',
    hasAnyPlatformLogin: () => true, restoredPlaybackAtStartup: false,
    showToast() {}, localizeUiMessage: text => text, escHtml: text => text,
    playlistCatalogSyncState: { providers: {} }, playlistCatalogRevision: 0,
    playlistPanelDetailState: { key: '', token: 3 }, cancelPlaylistPanelDetailRequest() {},
    queueViewTab: 'queue', playQueue: [{ id: 'now-playing' }], currentIdx: 0,
    spotifyPlaylists: [], youtubePlaylists: [], userPlaylists: [],
    PLAYLIST_CATALOG_FIRST_PAGE_SIZE: 36, PLAYLIST_CATALOG_BACKGROUND_PAGE_SIZE: 200,
    emptyHomeActive: false, shelfManager: null, renderUserPlaylistsList() {},
    isPlaylistPanelVisibleForRender: () => false, scheduleShelfRebuild() {}
  });
  const run = text => vm.runInContext(text, ui);
  run(shell.slice(shell.indexOf('var appPlaylists =')));
  run(panel.slice(panel.indexOf('function playlistCatalogFooterHtml('), panel.indexOf('function schedulePlaylistPanelVirtualRender(')));
  run(read('08-account/02-login-status.js'));
  run(read('08-account/03-login-modal-flows.js'));
  run(read('08-account/04-user-modal-logout.js'));
  run(startup.slice(startup.indexOf('var deferredStartupBootstrapStarted'), startup.indexOf('var collectNameInput')));
  const responses = {
    spotify: () => ({ loggedIn: true, userId: 'alice' }),
    youtube: () => ({ loggedIn: true, userId: 'youtube' }),
    page: () => ({ playlists: [{ id: 'first' }], hasMore: false })
  };
  Object.assign(ui, {
    startYouTubeLoginStatusAutoRefresh() {}, startSpotifyLoginStatusAutoRefresh() {},
    updateLoginProviderUi() {}, updateUserModalUi() {}, loadProviderConfig() {},
    providerConfigured: () => true, loadHomeDiscover: async () => {},
    async apiJson(raw, options) {
      const url = new URL(raw, 'http://fixture.invalid');
      requests.push({ url, signal: options && options.signal });
      switch (url.pathname) {
        case '/api/spotify/status': return responses.spotify();
        case '/api/youtube-music/status': return responses.youtube();
        case '/api/spotify/user/playlists': return responses.page(Number(url.searchParams.get('offset')));
        case '/api/youtube-music/user/playlists': return { playlists: [{ id: 'youtube' }] };
        case '/api/app/playlists': return { playlists: [{ id: 'local' }] };
        case '/api/spotify/logout': return { ok: true };
        default: throw Error('Unexpected request ' + raw);
      }
    }
  });
  async function advance(ms) {
    const timer = [...timers].find(item => item.delay === ms);
    assert.ok(timer, 'No scheduled step at ' + ms);
    timers.delete(timer);
    timer.run();
    await tick();
  }
  const pages = () => requests.filter(req => req.url.pathname === '/api/spotify/user/playlists');
  const ids = () => Array.from(ui.userPlaylists, row => row.id);
  return { ui, responses, ids, pages, advance, timers, failures };
}

test('Startup loads connected Spotify while its profile and YouTube login are pending', async () => {
  const f = fixture();
  const late = deferred();
  f.responses.youtube = () => late.promise;
  f.responses.spotify = () => ({ loggedIn: true, authorized: true, userId: '', profilePending: true });
  f.ui.runDeferredStartupBootstrap();
  await f.advance(520);
  assert.deepEqual(f.ids(), ['local', 'first']);
  late.resolve({ loggedIn: true });
  await tick();
  assert.deepEqual(f.ids(), ['local', 'youtube', 'first']);
  await f.ui.refreshSpotifyLoginStatus();
  assert.equal(f.pages().length, 1);
  assert.equal(f.ui.queueViewTab, 'queue');
  assert.equal(f.ui.playQueue[0].id, 'now-playing');
  assert.deepEqual(f.failures, []);
});

test('Forced refresh discovers a new login even with local rows, and respects a confirmed empty catalog', async () => {
  const f = fixture();
  await f.ui.refreshUserPlaylists(false, 'app');
  await f.ui.refreshUserPlaylists(true);
  assert.deepEqual(f.ids(), ['local', 'youtube', 'first']);
  f.responses.page = () => ({ playlists: [], total: 0, nextOffset: 0, hasMore: false });
  await f.ui.refreshUserPlaylists(true, 'spotify');
  assert.deepEqual(f.ids(), ['local', 'youtube']);
  assert.equal(f.ui.playlistCatalogSyncState.loading, false);
  assert.equal(f.ui.playlistCatalogFooterHtml(), '');
});

test('Explicit refresh wins over a pending page, then account changes reject stale results', async () => {
  const f = fixture();
  const old = deferred();
  f.responses.page = () => old.promise;
  const first = f.ui.refreshUserPlaylists(true);
  await tick();
  f.responses.page = () => ({ playlists: [{ id: 'new' }], userId: 'alice' });
  await f.ui.refreshUserPlaylists(true, 'spotify');
  assert.equal(f.pages()[0].signal.aborted, true);
  old.resolve({ playlists: [{ id: 'old' }] });
  await first;
  assert.deepEqual(f.ids(), ['local', 'youtube', 'new']);
  f.responses.spotify = () => ({ loggedIn: true, userId: 'bob' });
  await f.ui.refreshSpotifyLoginStatus();
  await tick();
  assert.deepEqual(f.ids(), ['local', 'youtube']);
  assert.equal(f.ui.playlistCatalogSyncState.providers.spotify.error, 'SPOTIFY_SESSION_CHANGED');
  f.responses.page = () => ({ playlists: [{ id: 'bob-list' }], userId: 'bob' });
  await f.ui.refreshUserPlaylists(true, 'spotify');
  assert.deepEqual(f.ids(), ['local', 'youtube', 'bob-list']);
});

test('Logout cancels active details and stale status and page responses, preserving other providers', async () => {
  const f = fixture();
  await f.ui.refreshUserPlaylists(true);
  const latePage = deferred(), lateStatus = deferred();
  f.responses.page = () => latePage.promise;
  const pendingPage = f.ui.refreshUserPlaylists(true, 'spotify');
  await tick();
  f.responses.spotify = () => lateStatus.promise;
  const pendingStatus = f.ui.refreshSpotifyLoginStatus();
  Object.assign(f.ui.playlistPanelDetailState, { key: 'spotify:first', tracks: [{ id: 'cached' }] });
  assert.equal((await f.ui.logoutSelectedLoginProvider()).ok, true);
  latePage.resolve({ playlists: [{ id: 'late' }] });
  lateStatus.resolve({ loggedIn: true, userId: 'alice' });
  await Promise.all([pendingPage, pendingStatus]);
  assert.equal(f.ui.spotifyLoginStatus.loggedIn, false);
  assert.equal(f.ui.playlistPanelDetailState.key, '');
  assert.equal(f.ui.playlistPanelDetailState.tracks.length, 0);
  assert.deepEqual(f.ids(), ['local', 'youtube']);
  assert.equal(f.ui.playlistCatalogSyncState.loading, false);
});

test('Provider offsets survive filtered pages and duplicates, stop on a repeated cursor', async () => {
  const f = fixture();
  f.responses.page = offset => ({
    0: { playlists: [], nextOffset: 36, hasMore: true },
    36: { playlists: [{ id: 'one' }, { uri: 'spotify:playlist:one' }], nextOffset: 86, hasMore: true },
    86: { playlists: [{ id: 'two' }], nextOffset: 87, hasMore: false }
  })[offset];
  await f.ui.refreshUserPlaylists(true);
  await f.advance(180);
  await f.advance(180);
  assert.deepEqual(f.ids(), ['local', 'youtube', 'one', 'two']);
  assert.deepEqual(f.pages().map(({url}) => url.search), ['?limit=36&offset=0', '?limit=50&offset=36', '?limit=50&offset=86']);
  assert.equal(f.ui.playlistCatalogSyncState.loading, false);
  f.responses.page = () => ({ playlists: [], hasMore: true, nextOffset: 0 });
  await f.ui.refreshUserPlaylists(true, 'spotify');
  assert.equal(f.ui.playlistCatalogSyncState.error, 'SPOTIFY_PLAYLIST_INVALID_OFFSET');
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.ids(), ['local', 'youtube', 'one', 'two']);
});

test('Catalog errors distinguish throttling and access restrictions from an expired grant', async () => {
  const f = fixture();
  await f.ui.refreshUserPlaylists(true);
  for (const status of [429, 403, 401]) {
    f.responses.page = () => {
      throw Object.assign(new Error('fixture'), { status, data: { reauthRequired: status === 401, retryAfterMs: status === 429 ? 5000 : 0 } });
    };
    await f.ui.refreshUserPlaylists(true, 'spotify');
    const state = f.ui.playlistCatalogSyncState.providers.spotify;
    assert.equal(state.authStatus, status);
    assert.equal(state.reauthRequired, status === 401);
    assert.deepEqual(f.ids(), status === 401 ? ['local', 'youtube'] : ['local', 'youtube', 'first']);
    assert.match(f.ui.playlistCatalogFooterHtml(), status === 401 ? /data-pl-spotify-catalog-reauth/ : /data-pl-spotify-retry/);
    if (status === 429) assert.ok(state.retryAt > Date.now());
  }
  f.responses.page = () => ({ playlists: [{ id: 'visible' }], reauthRequired: true });
  await f.ui.refreshUserPlaylists(true, 'spotify');
  assert.deepEqual(f.ids(), ['local', 'youtube', 'visible']);
  assert.match(f.ui.playlistCatalogFooterHtml(), /data-pl-spotify-catalog-reauth/);
});

test('Explicit login and reload discard stale Spotify details without closing another provider', async () => {
  const f = fixture();
  await f.ui.refreshUserPlaylists(true);
  Object.assign(f.ui.playlistPanelDetailState, { key: 'spotify:first', tracks: [{ id: 'cached' }] });
  await f.ui.refreshSpotifyLoginStatus();
  assert.equal(f.ui.playlistPanelDetailState.key, 'spotify:first');
  f.ui.window.desktopWindow = { openSpotifyMusicLogin: async () => ({ ok: true }) };
  assert.equal((await f.ui.beginProviderLogin('spotify')).ok, true);
  await tick();
  assert.equal(f.ui.playlistPanelDetailState.key, '');
  assert.equal(f.ui.playlistPanelDetailState.tracks.length, 0);
  Object.assign(f.ui.playlistPanelDetailState, { key: 'spotify:first', tracks: [{ id: 'outdated' }] });
  await f.ui.refreshUserPlaylists(true, 'spotify');
  assert.equal(f.ui.playlistPanelDetailState.key, '');
  Object.assign(f.ui.playlistPanelDetailState, { key: 'youtube:youtube', tracks: [{ id: 'keep' }] });
  await f.ui.refreshSelectedProviderStatus();
  await tick();
  assert.equal(f.ui.playlistPanelDetailState.key, 'youtube:youtube');
  assert.equal(f.ui.playlistPanelDetailState.tracks[0].id, 'keep');
  assert.deepEqual(f.failures, []);
});

test('A new detail survives a late page unless the full catalog confirms its removal', async () => {
  const f = fixture();
  await f.ui.refreshUserPlaylists(true);
  const late = deferred();
  f.responses.page = () => late.promise;
  const pending = f.ui.refreshUserPlaylists(true, 'spotify');
  await tick();
  Object.assign(f.ui.playlistPanelDetailState, { token: 9, key: 'spotify:first', tracks: [{ id: 'current' }] });
  late.resolve({ playlists: [{ id: 'first' }] });
  await pending;
  assert.equal(f.ui.playlistPanelDetailState.key, 'spotify:first');
  f.responses.spotify = () => ({ userId: 'alice', loggedIn: true, playlistReadScopesReady: true });
  f.responses.page = offset => offset ? { playlists: [], hasMore: false } :
    { playlists: [{ id: 'different' }], hasMore: true, nextOffset: 36 };
  await f.ui.refreshSpotifyLoginStatus();
  await tick();
  assert.equal(f.ui.playlistPanelDetailState.key, 'spotify:first');
  await f.advance(180);
  assert.equal(f.ui.playlistPanelDetailState.key, '');
  assert.equal(f.ui.playlistPanelDetailState.tracks.length, 0);
});
