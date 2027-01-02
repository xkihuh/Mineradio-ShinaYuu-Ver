'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sy-spotify-sync-'));
const tokenFile = process.env.SPOTIFY_TOKEN_FILE = path.join(root, 'token.json');
process.env.MUSIC_SOURCE_CONFIG_FILE = path.join(root, 'providers.json');
process.env.SPOTIFY_CLIENT_ID = 'fixture-client';
delete process.env.SPOTIFY_REDIRECT_URI;
const api = require('../music-providers');
const scope = 'playlist-read-private playlist-read-collaborative streaming';
const catalog = '/v1/me/playlists';
const metadata = '/v1/playlists/example';
const items = metadata + '/items';
const contextUri = 'spotify:playlist:example';
const token = () => JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
const owned = { id:'example', name:'Owned', owner:{ id:'alice' }, items:{ total:150 } };
const followed = { id:'followed', name:'Followed', owner:{ id:'bob' }, tracks:{ total:17 } };
const response = Response.json.bind(Response);
const denied = () => response({ error:{ message:'Forbidden' } }, { status:403 });
const track = i => ({
  id: String(i).padStart(22, '0'), name:'Test ' + i, type:'track',
  artists:[{ name:'Fixture' }], duration_ms:150000,
});
function seed(patch = {}) {
  fs.writeFileSync(tokenFile, JSON.stringify({
    access_token:'fixture-access', refresh_token:'fixture-refresh', clientId:'fixture-client',
    expiresAt:Date.now() + 3600000, profile:{ id:'alice', country:'US' }, scope, ...patch,
  }));
}

let handle;
test.beforeEach(t => {
  api.clearSpotifyToken();
  seed();
  handle = async url => { throw new Error('Unexpected request ' + url); };
  t.mock.method(global, 'fetch', (url, options) => handle(new URL(url), options));
});
test.after(() => {
  api.clearSpotifyToken();
  fs.rmSync(root, {recursive:true, force:true});
});

test('catalog distinguishes owned, collaborative and followed rows and counts removed slots', async () => {
  handle = async url => {
    assert.equal(url.pathname, catalog);
    assert.equal(url.search, '?limit=50&offset=50');
    return response({ items:[owned, null, {...followed, collaborative:true}], offset:50, total:60, next:catalog + '?offset=53' });
  };
  const result = await api.spotifyUserPlaylistsPage(100, 50);
  assert.equal(result.userId, 'alice');
  assert.equal(result.total, 60);
  assert.equal(result.nextOffset, 53);
  assert.equal(result.hasMore, true);
  assert.deepEqual(result.playlists.map(p => [p.id,p.trackCount,p.ownedByCurrentUser,p.subscribed,p.collaborative]), [
    ['example',150,true,false,false], ['followed',17,false,true,true],
  ]);
  assert.equal(result.playlists[0].contextUri, contextUri);
  assert.equal(result.reauthRequired, false);
  assert(!JSON.stringify(result).includes('fixture-access'));
});

test('a stalled profile lookup never blocks a valid catalog page', async () => {
  seed({profile:null});
  let resolve;
  const profile = new Promise(done => { resolve = done; });
  handle = async url => url.pathname === '/v1/me' ? profile : response({items:[followed]});
  assert.equal((await api.spotifyLoginStatus()).profilePending, true);
  const page = api.spotifyUserPlaylistsPage();
  try {
    const result = await Promise.race([page, new Promise(done => setImmediate(() => done(null)))]);
    assert.equal(result?.playlists[0].id, 'followed');
  } finally {
    resolve(response({id:'alice'}));
    await new Promise(done => setImmediate(done));
  }
});

test('100-row requests span Spotify pages without skipping offsets or collapsing repeated tracks', async () => {
  const requested = [];
  handle = async url => {
    if (url.pathname === metadata) return response(owned);
    assert.equal(url.pathname, items);
    const offset = Number(url.searchParams.get('offset'));
    requested.push(offset);
    assert.equal(url.searchParams.get('limit'), '50');
    assert.equal(url.searchParams.get('market'), 'US');
    const rows = Array.from({length:50}, (_, i) => ({item:track(i + offset)}));
    if (!offset) {
      rows[0] = {item:null};
      rows[1] = {track:{...track(1),type:'episode'}};
      rows[2] = {is_local:true,item:track(2)};
      rows[3] = {track:track(4)};
      rows[5] = {item:{...track(5),is_playable:false}};
    }
    return response({items:rows, offset, total:150, next:offset < 100 ? items + '?offset=' + (offset + 50) : null});
  };
  const first = await api.spotifyPlaylistTracks('example');
  assert.deepEqual([first.offset, first.nextOffset, first.total, first.hasMore], [0,100,150,true]);
  assert.equal(first.tracks.length, 97);
  assert.deepEqual(first.tracks.slice(0,3).map(t => t.name), ['Test 4','Test 4','Test 5']);
  assert.equal(first.tracks[2].playable, false);
  assert.equal(first.tracks.at(-1).name, 'Test 99');
  const last = await api.spotifyPlaylistTracks('example',100,first.nextOffset);
  assert.deepEqual(requested, [0,50,100]);
  assert.equal(last.tracks[0].name, 'Test 100');
  assert.deepEqual([last.offset,last.nextOffset,last.hasMore], [100,150,false]);
  assert.equal(last.playlist.name, owned.name);
});

test('legacy embedded rows and sparse item hydration preserve track details', async () => {
  handle = async url => {
    if (url.pathname === metadata) return response({id:'example',tracks:{total:2,items:[{track:{id:track(10).id}},{track:track(11)}]}});
    if (url.pathname === items) return response({items:[]});
    assert.equal(url.pathname, '/v1/tracks/' + track(10).id);
    return response(track(10));
  };
  const page = await api.spotifyPlaylistTracks('example',1);
  assert.equal(page.tracks[0].spotifyUri, 'spotify:track:' + track(10).id);
  assert.equal(page.diagnostics.itemSource, 'playlist-embedded-items');
  assert.deepEqual([page.nextOffset,page.hasMore], [1,true]);
});

test('a followed playlist without item access retains official context playback and honors playback denials', async () => {
  const calls = [];
  handle = async (url, options) => {
    calls.push(url.pathname);
    if (url.pathname === metadata) return response({id:'example', name:'Followed', owner:{id:'bob'}});
    if (url.pathname === items) return denied();
    if (url.pathname === '/v1/me/player') return response({context:{uri:contextUri}, device:{id:'speaker'}, item:track(1), is_playing:true});
    assert.equal(url.pathname, '/v1/me/player/play');
    assert.equal(url.searchParams.get('device_id'), 'speaker');
    assert.equal(options.method, 'PUT');
    assert.deepEqual(JSON.parse(options.body), {context_uri:contextUri,position_ms:0});
    return calls.length === 3 ? new Response(null, {status:204}) : denied();
  };
  const page = await api.spotifyPlaylistTracks('example');
  assert.deepEqual(calls, [metadata,items]);
  assert.equal(page.playlist.itemAccess, 'restricted');
  assert.equal(page.reauthRequired, false);
  assert.equal(page.hasMore, false);
  const play = {deviceId:'speaker', contextUri:page.playlist.contextUri};
  await api.spotifyStartPlayback(play);
  const state = await api.spotifyPlaybackState();
  assert.deepEqual([state.contextUri,state.track.spotifyId,state.device.id], [contextUri,track(1).id,'speaker']);
  await assert.rejects(api.spotifyStartPlayback(play), {status:403});
});

test('missing items retain the authorized playlist context without requesting another login', async () => {
  handle = async url => url.pathname === metadata ? response(owned) : response({}, {status:404});
  const page = await api.spotifyPlaylistTracks('example');
  assert.equal(page.playlist.itemAccess, 'unavailable');
  assert.equal(page.playlist.contextUri, contextUri);
  assert.equal(page.playlist.trackCount, 150);
  assert.equal(page.hasMore, false);
  assert.equal(page.reauthRequired, false);
  assert.equal(page.diagnostics.itemEndpointStatus, 404);
});

test('catalog metadata survives a detail denial and insufficient grants prompt reauthorization', async () => {
  seed({scope:'playlist-read-collaborative streaming'});
  handle = async url => url.pathname === catalog ? response({items:[followed]}) : denied();
  const page = await api.spotifyUserPlaylistsPage();
  assert.equal(page.reauthRequired, true);
  const detail = await api.spotifyPlaylistTracks('followed');
  assert.equal(detail.playlist.name, 'Followed');
  assert.equal(detail.playlist.trackCount, 17);
  assert.equal(detail.playlist.itemAccess, 'restricted');
  assert.equal(detail.reauthRequired, true);
  handle = denied;
  await assert.rejects(api.spotifyUserPlaylistsPage(), {
    status:403, reauthRequired:true, code:'SPOTIFY_PLAYLIST_READ_SCOPE_REQUIRED',
    requiredScopes:['playlist-read-private'], grantedScopes:['playlist-read-collaborative','streaming'],
  });
  assert.equal((await api.spotifyLoginStatus()).loggedIn, true);
});

test('playlist 429 cooldown is honored independently of Spotify playback', async () => {
  const paths = [];
  handle = async url => {
    paths.push(url.pathname);
    return url.pathname === catalog ? response({}, {status:429,headers:{'Retry-After':'15'}}) : new Response(null,{status:204});
  };
  await assert.rejects(api.spotifyUserPlaylistsPage(), {status:429, retryAfterMs:15000, reauthRequired:false});
  await assert.rejects(api.spotifyUserPlaylistsPage(), {status:429});
  await api.spotifyStartPlayback({deviceId:'speaker', contextUri});
  await api.spotifyPausePlayback('speaker');
  assert.deepEqual(paths, [catalog,'/v1/me/player/play','/v1/me/player/pause']);
});

test('a 401 refresh retries once, retains omitted scopes, and uses the rotated grant on the next page', async () => {
  let refreshes = 0;
  handle = async (url, options) => {
    if (url.pathname === '/api/token') {
      refreshes++;
      assert.equal(options.body.get('grant_type'), 'refresh_token');
      return response({access_token:'fresh',refresh_token:'rotated',expires_in:3600});
    }
    if (options.headers.Authorization !== 'Bearer fresh') return response({}, {status:401});
    return response({items:[owned]});
  };
  const page = await api.spotifyUserPlaylistsPage();
  assert.equal(page.playlists[0].ownedByCurrentUser, true);
  assert.equal(page.reauthRequired, false);
  assert.equal(token().refresh_token, 'rotated');
  assert.equal(token().scope, scope);
  assert.equal(refreshes, 1);
});

test('temporary refresh failure retains the session and revoked refresh returns a structured 401', async () => {
  seed({expiresAt:0});
  handle = async () => response({}, {status:503});
  await assert.rejects(api.spotifyUserPlaylistsPage(), {status:503,reauthRequired:false});
  assert.equal(token().refresh_token, 'fixture-refresh');
  handle = async () => response({error:'invalid_grant'}, {status:400});
  await assert.rejects(api.spotifyUserPlaylistsPage(), {status:401,reauthRequired:true});
  assert.equal(fs.existsSync(tokenFile), false);
});

test('reconnecting accounts invalidates the previous page, profile and credentials', async () => {
  let release;
  const pending = new Promise(done => { release = done; });
  handle = async url => {
    if (url.pathname === catalog) return pending;
    if (url.pathname === '/api/token') return response({access_token:'bob-access',expires_in:3600});
    return response({id:'bob'});
  };
  const late = api.spotifyUserPlaylistsPage();
  const login = api.beginSpotifyLogin('http://127.0.0.1:9999');
  assert.equal((await api.spotifyLoginResult(login.state)).complete, false);
  const connected = await api.completeSpotifyLogin({state:login.state,code:'synthetic'});
  assert.equal(connected.status.userId, 'bob');
  assert.equal(token().refresh_token, undefined);
  assert.equal(token().scope, undefined);
  release(response({items:[owned]}));
  await assert.rejects(late, {status:409,code:'SPOTIFY_SESSION_CHANGED'});
});

test('logout during a delayed refresh cannot write credentials back to disk', async () => {
  seed({expiresAt:0});
  let release;
  handle = async () => new Promise(done => { release = done; });
  const page = api.spotifyUserPlaylistsPage();
  api.clearSpotifyToken();
  release(response({access_token:'late',expires_in:3600}));
  await assert.rejects(page, {status:409});
  assert.equal(fs.existsSync(tokenFile), false);
});
