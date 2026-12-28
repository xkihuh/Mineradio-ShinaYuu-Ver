'use strict';
const {test,before,after} = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtempSync,rmSync } = require('node:fs');
const path = require('node:path');
const dir=mkdtempSync(path.join(require('node:os').tmpdir(),'sy-hls-'));
const originalFetch=global.fetch;
const playlist='https://manifest.googlevideo.com/api/manifest/hls_playlist/track/index.m3u8';
const segment='https://media.googlevideo.com/videoplayback/range/3-6?signature=private';
const upstreamRequests=[];
let server, base, content, redirect;
const local=(suffix='',opts)=>originalFetch(base+'/api/mv-hls?stream=test'+suffix,opts);
before(async()=>{
  Object.assign(process.env,{SHINAYUU_DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0'});
  const providers=require('../music-providers');
  providers.prepareYouTubeEngine=async()=>({engine:'mock'});
  providers.getYouTubeStreamDescriptor=token=>['test','second'].includes(token) ? {
    mediaKind:'video', transport:'hls',videoId:'id',url:playlist,expiresAt:Date.now()+15000,
    headers:{Authorization:'test',Cookie:'test','User-Agent':'Fixture'}
  }:null;
  global.fetch=async(url,options)=>{
    upstreamRequests.push(url);
    assert.equal(options.headers.get('cookie'), null);
    assert.equal(options.headers.get('authorization'), null);
    assert.equal(options.redirect,'manual');
    if(redirect) return new Response('',{status:302,headers:{Location:redirect}});
    if(url===playlist) return new Response(content);
    if(url===segment){
      assert.equal(options.headers.get('range'),'bytes=3-6');
      return new Response('abcd',{status:206,headers:{'content-type':'video/mp2t','content-range':'bytes 3-6/7'}});
    }
    assert.equal(url,new URL('init.mp4',playlist).href);
    return new Response('init',{headers:{'content-type':'video/mp4'}});
  };
  server=require('../server');
  await once(server,'listening');
  base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{
  global.fetch=originalFetch;
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  rmSync(dir,{recursive:true,force:true});
});
test('HLS maps and byte ranges use scoped opaque URLs and never disclose signed addresses',async()=>{
  content=['#EXTM3U','#EXT-X-TARGETDURATION:6','#EXT-X-MAP:URI="init.mp4"','#EXTINF:5,private',
    '#EXT-X-BYTERANGE:4@3',segment,'#EXT-X-ENDLIST'].join('\n');
  const res=await local();
  assert.equal(res.status,200);
  const text=await res.text();
  assert.doesNotMatch(text,/googlevideo|private|signature/);
  const urls=text.match(/\/api\/mv-hls\?stream=test&part=[\w-]{24}/g);
  assert.equal(urls.length,2);
  assert.equal(await (await originalFetch(base+urls[0])).text(),'init');
  const part=await originalFetch(base+urls[1],{headers:{Range:'bytes=3-6'}});
  assert.equal(part.status,206);
  assert.equal(await part.text(),'abcd');
  assert.equal((await originalFetch(base+urls[1].replace('stream=test','stream=second'))).status,404);
  assert.equal((await local('&url=https://example.com')).status,400);
  assert.equal((await originalFetch(base+'/api/media?stream=test')).status,400);
});
test('HLS rejects keys, foreign hosts, nested playlists and redirects outside the media domains',async()=>{
  for(const value of ['#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:3,\nfilm.ts',
    '#EXTINF:3,\nhttps://unrelated.invalid/seg.ts','#EXT-X-STREAM-INF:BANDWIDTH=123\nlist.m3u8']){
    content='#EXTM3U\n'+value;
    assert.equal((await local()).status,502);
  }
  redirect='http://127.0.0.1:1234/internal';
  assert.equal((await local()).status,502);
  assert(!upstreamRequests.includes(redirect));
});
