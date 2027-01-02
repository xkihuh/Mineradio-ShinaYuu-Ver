'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path=require('node:path'), vm=require('node:vm');
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');

function queue(pages) {
  let serial = 0;
  const requests = [], started = [];
  const ctx = { playQueue:[], currentIdx:-1, queueHydrationState:{token:1}, playMode:'list', userPlaylists:[],
    updateEmptyHomeVisibility(){}, hideLoading(){}, showLoading(){}, showToast(){}, forcePlaybackControlsInteractive(){},
    safeSwitchPlaylistTab(){}, safeRenderQueuePanel(){}, safeShelfRebuild(){}, setTimeout(){}, clearTimeout(){},
    isLikedPlaylistContext:()=>false, cloneSong:s=>({...s}), userPlaybackSelectionOptions:o=>o,
    beginPlaybackSelectionIntent:o=>{o.playbackIntentSerial=++serial;return true;},
    playbackSelectionIntentIsActive:id=>id===serial,
    playQueueAt:idx=>{started.push(ctx.playQueue[idx].id);return true;},
    playlistTracksEndpoint:(provider,id,opts)=>opts.offset,
    apiJson:async offset=>{requests.push(offset);return pages[offset];},
  };
  vm.runInNewContext(read('public/js/modules/06-lyrics/03-podcast-playlist-loaders.js'),ctx);
  return {ctx,requests,started};
}

test('Spotify queue advances over filtered pages, keeps repeats and respects an explicit end',async()=>{
  const {ctx,requests,started}=queue({
    0: {tracks:[],hasMore:true,nextOffset:50},
    50: {tracks:[{id:1},{id:1}],hasMore:true,nextOffset:100,total:200},
    100: {tracks:[{id:2,playable:false}],hasMore:true,nextOffset:150},
    150: {tracks:[{id:3}],hasMore:false,nextOffset:151,total:151},
  });
  assert(await ctx.loadPlaylistIntoQueueById('spotify:list', true));
  assert.deepEqual(started,[1]);
  assert.equal(ctx.queueHydrationState.nextOffset,100);
  assert(await ctx.hydratePlaylistQueueNextPage());
  assert.deepEqual(requests,[0,50,100,150]);
  assert.deepEqual(Array.from(ctx.playQueue,t=>t.id),[1,1,3]);
  assert.equal(ctx.queueHydrationState.active,false);
});

test('Selected Spotify row starts at the intended track when prior items are unavailable',async()=>{
  const {ctx,requests,started}=queue({});
  assert(await ctx.loadPlaylistIntoQueueById('spotify:list',true,'Fixture',{
    seedTracks:[{id:1,playable:false},{id:2},{id:3}],startIndex:2,total:3,nextOffset:3,hasMore:false
  }));
  assert.deepEqual(started,[3]);
  assert.equal(ctx.currentIdx,1);
  assert.deepEqual(requests,[]);
});

test('The active server preserves Spotify cursors and distinguishes rate limiting, missing scopes and restrictions',async()=>{
  const server=read('server.js');
  const ctx={requestBaseUrl:()=>'',sendJSON:(res,body,status=200)=>Object.assign(res,{body,status}), musicProviders:{}};
  vm.runInNewContext(server.slice(server.indexOf('function modernProviderError('),server.indexOf('async function sendCatalogSearch('))+
    '\nasync function route(res,url,pn){\n'+server.slice(server.indexOf("  if (pn === '/api/user/playlists'"), server.indexOf("  if (pn === '/api/qq/playlist/tracks'"))+'\n}',ctx);
  async function call(path) {const url=new URL(path,'http://localhost'); const res={};await ctx.route(res,url,url.pathname);return res;}
  ctx.musicProviders.spotifyUserPlaylistsPage=async(limit,offset)=>({playlists:[],limit,offset,nextOffset:50,hasMore:true});
  const catalog=await call('/api/spotify/user/playlists?limit=70&offset=30');
  assert.equal(catalog.status,200);
  assert.equal(catalog.body.limit,50);
  assert.equal(catalog.body.nextOffset,50);
  assert.equal(catalog.body.hasMore,true);
  for (const [status,reauthRequired] of [[403,false],[403,true],[429,false]]) {
    ctx.musicProviders.spotifyPlaylistTracks=async()=>{throw Object.assign(new Error('spotify'),{status,reauthRequired,requiredScopes:['playlist-read-private'],grantedScopes:[],retryAfterMs:status===429?3000:0});};
    const {body,status:actual}=await call('/api/spotify/playlist/tracks?id=test');
    assert.equal(actual,status);assert.equal(body.reauthRequired,reauthRequired);
    assert.equal(body.requiredScopes[0],'playlist-read-private');
    if(status===429) assert.equal(body.retryAfterMs,3000);
  }
});
