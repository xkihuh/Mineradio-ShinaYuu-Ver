'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const file = path.resolve(__dirname, '../music-providers.js');
const providers = new vm.Script(fs.readFileSync(file,'utf8'), { filename: file });

// Use the actual search and mapping code with isolated, in-memory transports.
function fixture() {
  const config = { spotifyClientId: 'fixture-client', language: 'vi', spotifyMarket: 'VN' };
  const calls = [], clients = [];
  let now = 0;
  const ctx = vm.createContext({
    __dirname: path.dirname(file), module: { exports: {} }, require: createRequire(file),
    process: { env: {} }, URLSearchParams, URL, Buffer, structuredClone, setTimeout, clearTimeout,
    Date: class extends Date { static now() { return now; } },
    fetch: async () => { throw new Error('Unexpected network request'); },
  });
  providers.runInContext(ctx);
  const state = { config, ctx, api: ctx.module.exports, calls, clients, account: 'first', advance(ms) { now += ms; } };
  ctx.providerConfig = () => ({ ...config });
  ctx.validSpotifyToken = async () => state.account ? { access_token: state.account } : null;
  ctx.spotifyApi = async endpoint => {
    const params = new URL(endpoint,'https://fixture.invalid').searchParams;
    const offset = Number(params.get('offset'));
    const size = Number(params.get('limit'));
    calls.push({ offset, size, market: params.get('market'), query: params.get('q') });
    if (state.rejectMarket && params.has('market')) throw Object.assign(new Error('bad market'), {status: 400});
    if (state.error) throw new Error('provider unavailable');
    const items = Array.from({ length: state.empty ? 0 : size }, (_, i) => ({
      id: String(offset+i).padStart(22,'0'), name: 'result '+(offset+i), artists: [{name:'artist '+(offset+i)}]
    }));
    return { tracks: { items, next: offset + size < 30 ? 'next' : null } };
  };
  ctx.youtubeBrowserCookie = async () => state.account ? 'SID=fixture; SAPISID='+state.account : '';
  ctx.createYouTubeClient = async (full, context) => {
    clients.push({ full, market: context.config.spotifyMarket, lang: context.config.language });
    const search = async (q, { type }) => {
      calls.push({ q, type, full });
      if (state.error || (!full && state.lightError)) throw new Error('provider unavailable');
      const results = Array.from({ length: state.empty ? 0 : 40 }, (_, i) => ({
        id: String(i).padStart(11,'0'), title: 'entry '+i, artists: [{ name:'artist '+i }]
      }));
      return { results };
    };
    return { music: { search }, search };
  };
  return state;
}

test('Spotify shares the first ten rows across suggestions and results and honors explicit offsets', async () => {
  const { api, calls } = fixture();
  const [hint, first] = await Promise.all([api.spotifySearch('  example  ',8), api.spotifySearch('example',10)]);
  assert.equal(hint.length,8);
  assert.equal(first.length,10);
  assert.equal(calls.length,1);
  hint[0].artists[0].name='mutated';
  assert.equal(first[0].artists[0].name,'artist 0');
  const more = await api.spotifySearch('example',18,10);
  assert.equal(more.length,18);
  assert.equal(more[0].name,'result 10');
  assert.equal(more[17].name,'result 27');
  const all = await api.spotifySearch('example',30);
  assert.equal(all[0].artists[0].name,'artist 0');
  assert.deepEqual(calls.map(c=>c.offset),[0,10,20]);
  assert(calls.every(c => c.size <= 10));
});

test('Spotify keeps account, market and language isolated and still retries without a rejected market', async () => {
  const f = fixture();
  f.rejectMarket = true;
  const search = () => f.api.spotifySearch('query',10);
  await search();
  assert.deepEqual(f.calls.map(c=>c.market),['VN', null]);
  f.rejectMarket = false;
  f.config.spotifyMarket='JP';
  await search();
  f.account='second';
  await search();
  f.config.language='en';
  await search();
  assert.equal(f.calls.length,5);
  f.account='';
  assert.deepEqual(Array.from(await search()),[]);
  assert.equal(f.calls.length,5);
});

test('YouTube shares a whole shelf across limits while preserving distinct music and video identities', async () => {
  const { api, calls, clients } = fixture();
  const [s, m, v] = await Promise.all([
    api.youtubeMusicSearch('sample',8), api.youtubeSearch('sample',18), api.youtubeVideoSearch('sample',18)
  ]);
  assert.equal(s.length,8);
  assert.equal(m.length,18);
  assert.equal(v.length,18);
  s[0].artists[0].name='mutated';
  const larger = await api.youtubeMusicSearch('SAMPLE',36);
  assert.equal(larger.length,36);
  assert.equal(larger[0].artists[0].name,'artist 0');
  assert.equal(larger[0].youtubeSourceType,'music');
  assert.equal(v[0].youtubeSourceType,'video');
  assert.equal(larger[0].videoId,v[0].videoId);
  assert.deepEqual(calls.map(c=>c.type).sort(),['song','video']);
  assert.equal(clients.length,1);
});

test('YouTube credentials and locale scope the result page and the actual client, including fallback', async () => {
  const f = fixture();
  f.lightError=true;
  await f.api.youtubeVideoSearch('v');
  assert.deepEqual(f.clients.map(c=>c.full),[false,true]);
  f.lightError=false;
  f.account='second';
  await f.api.youtubeVideoSearch('v');
  f.config.language='en';
  await f.api.youtubeVideoSearch('v');
  f.config.spotifyMarket='JP';
  await f.api.youtubeVideoSearch('v');
  assert.equal(f.calls.length,5);
  assert.equal(f.clients.length,5);
  assert.deepEqual(f.clients.at(-1),{full:false,market:'JP',lang:'en'});
  f.advance(300001);
  await f.api.youtubeVideoSearch('v');
  assert.equal(f.calls.length,6);
});

test('failed and empty pages do not poison later searches, concurrent failures are shared', async () => {
  for (const method of ['spotifySearch','youtubeMusicSearch','youtubeVideoSearch']) {
    const f = fixture();
    const search = () => f.api[method]('retry',10);
    f.error=true;
    await Promise.all([assert.rejects(search(),/provider unavailable/),assert.rejects(search(),/provider unavailable/)]);
    assert.equal(f.calls.length,method==='spotifySearch'?1:2);
    f.error=false;
    f.empty=true;
    assert.equal((await search()).length,0);
    f.empty=false;
    assert.equal((await search()).length,10);
  }
});

test('search pages expire and least recently used queries are evicted', async () => {
  const f = fixture();
  const search = i => f.api.spotifySearch('fixture '+i,10);
  const limit = vm.runInContext('SEARCH_CACHE_LIMIT', f.ctx);
  for(let i=0; i<limit; i++) await search(i);
  await search(0);
  await search(limit);
  await search(0);
  assert.equal(f.calls.length,limit+1);
  await search(1);
  assert.equal(f.calls.length,limit+2);
  f.advance(120001);
  await search(1);
  assert.equal(f.calls.length,limit+3);
});
