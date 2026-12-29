'use strict';
// Offline integration. The production renderer, format selector, token store and
// proxy run together. Only the upstream provider and embed are test doubles.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), http = require('node:http');
const path = require('node:path'), vm = require('node:vm');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { chromium } = require('playwright');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mv-e2e-'));
process.env.SHINAYUU_DATA_DIR = data;
process.env.PORT = '0';
process.env.HOST = '127.0.0.1';
let browser, app, upstream;
async function run() {
  const file = path.join(data, 'test.webm');
  execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=15',
    '-t','28','-g','15','-c:v','libvpx','-deadline','realtime','-an',file]);
  const bytes = fs.readFileSync(file);
  const origin = 'https://fixture.googlevideo.com';
  const hlsParts = [], lookups = [];
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=352x198:rate=15',
    '-t','28','-g','30','-c:v','libx264','-preset','ultrafast','-an','-f','hls','-hls_time','2',
    '-hls_list_size','0',path.join(data,'film.m3u8')]);
  const fetchOriginal = global.fetch;
  global.fetch = async (target, options) => {
    const u = new URL(target);
    if (u.hostname==='127.0.0.1') return fetchOriginal(target, options);
    if (u.origin !== origin || !/^\/film(?:\d+\.ts|\.m3u8)$/.test(u.pathname)) throw Error('unexpected request');
    hlsParts.push(u.pathname);
    return new Response(fs.readFileSync(path.join(data, u.pathname.slice(1))),{
      headers:{'content-type':u.pathname.endsWith('.ts')?'video/mp2t':'application/vnd.apple.mpegurl'}
    });
  };
  const ranges = [];
  upstream = http.createServer((req, res) => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (req.headers.range && !range) return res.writeHead(416).end();
    const start = range ? Number(range[1]) : 0;
    const end = Math.min(Number(range?.[2] || bytes.length-1), bytes.length-1);
    ranges.push(req.headers.range);
    if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + bytes.length);
    res.writeHead(range ? 206 : 200, { 'Content-Type':'video/webm', 'Content-Length':end-start+1, 'Accept-Ranges':'bytes' });
    res.end(bytes.subarray(start,end+1));
  });
  upstream.listen(0,'127.0.0.1');
  await once(upstream,'listening');
  const providerPath = require.resolve('../music-providers');
  const ctx = vm.createContext({
    __dirname:path.dirname(providerPath), module:{exports:{}}, require:createRequire(providerPath),
    process: { env:{}, versions:{}, platform:'win32' }, URLSearchParams, URL, Buffer, structuredClone, setTimeout, clearTimeout,
    fetch: async () => { throw Error('Unexpected external request'); },
  });
  vm.runInContext(fs.readFileSync(providerPath, 'utf8'), ctx);
  ctx.findNodeRuntime = () => '';
  ctx.prepareYouTubeEngine = async () => ({ executable:'dummy' });
  ctx.youtubeBrowserCookieBundle = async () => ({});
  ctx.ytDlpBrowserCookieSources = () => [];
  ctx.runChild = async (_,args) => {
    if (args.some(arg => arg.includes('hlstest0001'))) {
      const row = { format_id:'95', ext:'mp4', vcodec:'avc1', acodec:'none', width:352, height:198,
        protocol:'m3u8_native', url:origin+'/film.m3u8' };
      return { stdout:JSON.stringify({id:'hlstest0001',formats:[row]}) };
    }
    if (args.some(arg => /embedtest01|latetest001|missing0001/.test(arg))) throw Error('offline');
    const format = { format_id:'243', ext:'webm', vcodec:'vp9', acodec:'none', width:320, height:180, fps:15,
      protocol:'http', url:'http://127.0.0.1:'+upstream.address().port+'/film', http_headers:{range:'bytes=1-3'} };
    return { stdout: JSON.stringify({formats:[{...format,protocol:'m3u8_native',height:2160,url:'https://invalid.test/manifest.m3u8'},format]}) };
  };
  ctx.getYouTubeClient = async () => { throw Error('offline'); };
  const providers = require('../music-providers');
  for (const fn of ['getYouTubeStreamDescriptor','refreshYouTubeStreamDescriptor','resolveYouTubeVideoBackground']) providers[fn] = ctx.module.exports[fn];
  providers.prepareYouTubeEngine = async () => ({engine:'fixture'});
  app = require('../server');
  await once(app,'listening');
  const base = 'http://127.0.0.1:'+app.address().port;
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:process.env.GL ? ['--enable-unsafe-swiftshader','--use-angle=swiftshader'] : ['--disable-webgl']});
  const page = await browser.newPage({viewport:{width:1180,height:680}});
  const errors = [], embeds = [];
  page.setDefaultTimeout(18000);
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/youtube-video/song/video') {
      lookups.push(url);
      if (url.searchParams.get('id')==='brokentest1' && !url.searchParams.has('compat')) {
        return route.fulfill({json:{playable:true,transport:'hls',formatId:'95',proxyUrl:'/bad.m3u8'}});
      }
    }
    if (url.pathname==='/bad.m3u8') return route.fulfill({status:200,body:'invalid playlist'});
    if (url.origin === base && (!url.pathname.startsWith('/api/') ||
        ['/api/media','/api/mv-hls','/api/youtube-video/song/video'].includes(url.pathname))) return route.continue();
    if (url.origin === 'https://www.youtube.com' && url.pathname.startsWith('/embed/')) {
      if (url.pathname==='/embed/latetest001') assert.equal(url.searchParams.get('start'),'0');
      embeds.push(url.pathname);
      return route.fulfill({contentType:'text/html',body:`<!doctype html><script>
        window.cmds=[];
        addEventListener('message', e=>{
          if (e.origin !== '${base}') return;
          const m=JSON.parse(e.data);
          function emit(event, info) { e.source.postMessage(JSON.stringify({event,info}),e.origin); }
          if (m.event==='listening' && /latetest001|missing0001/.test(location.pathname)) return emit('onError',150);
          if (m.event==='listening') emit('onReady');
          if (m.event!=='command') return;
          cmds.push(m);
          if (m.func==='playVideo') emit('onStateChange',1);
          if (m.func==='pauseVideo') emit('onStateChange',2);
        });
        </script>`});
    }
    return route.fulfill({json:{}});
  });
  await page.addInitScript(()=>{
    if (window.top !== window) return;
    localStorage.setItem('mineradio-startup-fast-skip-v1','1');
    localStorage.setItem('mineradio-visual-guide-seen-v2','1');
    window.desktopWindow={isDesktop:true,onStateChange(){}};
  });
  await page.goto(base+'/', {waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForSelector('#shinayuu-mv-toggle',{state:'attached'});
  await page.evaluate(()=>{
    window.runLoginGuideParticles=window.showLoginModal=()=>{};
    window.audio=Object.assign(new EventTarget(),{paused:false,currentTime:5,playbackRate:1});
    window.getPlaybackCurrentSeconds=()=>audio.currentTime;
    window.selectVideo=id=>{
      playQueue=[{type:'qq',provider:'qq',source:'qq',realProvider:'youtube',youtubeSourceType:'video',
        youtubeSurface:'video',youtubeId:id,videoId:id,id,mid:id,name:'Silent clip',artist:'Fixture'}];
      currentIdx=0;
      document.dispatchEvent(new Event('shinayuu-track-change'));
    };
    selectVideo('videotest01');
    applyDiyMode(true,{save:false}); toggleFxPanel(true);
  });
  await page.locator('#fx-console-tab-interface').click();
  await page.locator('#shinayuu-mv-toggle').click();
  await page.waitForFunction(()=>{
    const v=document.querySelector('#shinayuu-mv-background');
    return document.body.classList.contains('shinayuu-mv-active') && v.videoWidth===320 &&
      !v.paused && v.muted && v.currentTime>=5 && getComputedStyle(v).opacity==='1';
  });
  assert(ranges.some(r=>r==='bytes=0-'));
  assert.equal(embeds.length,0);
  await page.evaluate(()=>{
    audio.paused=true;audio.currentTime=1.5;audio.dispatchEvent(new Event('seeked'));
  });
  await page.waitForFunction(()=>{
    const v=document.querySelector('#shinayuu-mv-background');
    return !v.seeking && v.paused && Math.abs(v.currentTime-1.5)<0.1;
  });
  // The media clock can seek before the compositor paints the new frame.
  await page.waitForTimeout(400);
  const before=await page.screenshot();
  await page.locator('#shinayuu-mv-background').evaluate(v=>v.style.display='none');
  const after=await page.screenshot();
  assert(!before.equals(after));
  await page.locator('#shinayuu-mv-background').evaluate(v=>v.style.display='');
  if(process.env.MV_PREVIEW) await page.screenshot({path:process.env.MV_PREVIEW});
  console.log('MV rendered, muted, decoded through token proxy and rewound to 1.5s');
  await page.evaluate(()=>{ audio.paused=false; audio.currentTime=12; selectVideo('hlstest0001'); });
  await page.waitForFunction(()=>{
    const v=document.querySelector('#shinayuu-mv-background');
    return document.body.classList.contains('shinayuu-mv-active') && v.videoWidth===352 && v.muted &&
      !v.paused && Math.abs(v.currentTime-12)<1.5 && getComputedStyle(v).visibility==='visible';
  });
  await page.evaluate(()=>{audio.currentTime=2; audio.paused=true; audio.dispatchEvent(new Event('seeked'));});
  await page.waitForFunction(()=>{
    const v=document.querySelector('#shinayuu-mv-background');
    return v.paused && !v.seeking && v.readyState>=2 && Math.abs(v.currentTime-2)<0.15;
  });
  assert(hlsParts.includes('/film.m3u8'));
  assert(hlsParts.some(url=>url.endsWith('.ts')));
  assert.equal(embeds.length,0);
  if (process.env.HLS_PREVIEW) await page.screenshot({path:process.env.HLS_PREVIEW});
  console.log('HLS playlist and segments decoded at 12s and rewound to 2s, audio untouched');
  await page.evaluate(()=>{ audio.paused=false; selectVideo('embedtest01'); });
  await page.waitForSelector('body.shinayuu-mv-embedded #shinayuu-mv-embed');
  assert.deepEqual(embeds,['/embed/embedtest01']);
  const frame = page.frames().find(f=>f.url().includes('/embed/'));
  assert(await frame.evaluate(()=>cmds.some(m=>m.func==='mute')));
  await page.evaluate(()=>{ audio.currentTime=0.25; audio.dispatchEvent(new Event('seeked')); });
  await frame.waitForFunction(()=>cmds.some(m=>m.func==='seekTo'&&m.args[0]===0.25));
  await frame.evaluate(()=>parent.postMessage(JSON.stringify({event:'onError',info:150}),location.ancestorOrigins[0]));
  await page.waitForFunction(()=>document.querySelector('#shinayuu-mv-hint').textContent.includes('YT 150'));
  assert.equal(await page.locator('#shinayuu-mv-embed').count(),0);
  await page.locator('#shinayuu-mv-retry').click();
  await page.waitForSelector('body.shinayuu-mv-embedded #shinayuu-mv-embed');
  assert.equal(lookups.at(-1).searchParams.get('refresh'),'1');
  // Keep the previous item's running clock until after a simulated iframe
  // rejection. A songmid-only row must still select the same ID as audio.
  await page.evaluate(()=>{
    audio.currentTime=21;
    audio.__mineradioTrackSwitchToken=window.trackSwitchToken++;
    playQueue=[{provider:'qq',type:'qq',songmid:'latetest001',videoId:'wrongtest01',youtubeSourceType:'video'}];
    document.dispatchEvent(new Event('shinayuu-track-change'));
  });
  await page.waitForFunction(()=>document.querySelector('#shinayuu-mv-hint').textContent.includes('YT 150'));
  assert.equal(embeds.at(-1),'/embed/latetest001');
  // The browser may deliver its frameDetached notification after the DOM
  // mutation and error hint. Assert the actual removal in the renderer.
  await page.waitForSelector('#shinayuu-mv-embed',{state:'detached'});
  await page.waitForTimeout(800);
  const matching=id=>lookups.filter(u=>u.searchParams.get('id')===id);
  assert.equal(matching('latetest001').length,1);
  ctx.rememberMvRenditions('latetest001',{id:'latetest001',formats:[{format_id:'243',ext:'webm',
    protocol:'http',width:320,height:180,vcodec:'vp9',acodec:'none',url:'http://127.0.0.1:'+upstream.address().port+'/film'}]});
  await page.evaluate(()=>{
    audio.currentTime=3;
    audio.__mineradioTrackSwitchToken=window.trackSwitchToken;
    audio.dispatchEvent(new Event('playing'));
  });
  await page.waitForFunction(()=>{
    const v=document.querySelector('#shinayuu-mv-background');
    return v.dataset.videoId==='latetest001' && v.videoWidth===320 && v.muted && !v.paused && Math.abs(v.currentTime-3)<1;
  });
  assert.equal(matching('latetest001').length,2);
  assert.equal(matching('latetest001')[1].searchParams.get('playback'),'1');
  assert.equal(await page.evaluate(()=>audio.currentTime),3);
  await page.evaluate(()=>{audio.paused=true; selectVideo('missing0001');});
  await page.waitForFunction(()=>document.querySelector('#shinayuu-mv-hint').textContent.includes('YT 150'));
  await page.evaluate(()=>{audio.paused=false;audio.dispatchEvent(new Event('play'));});
  await page.waitForTimeout(1800);
  assert.equal(matching('missing0001').length,2);
  assert.equal(matching('missing0001')[1].searchParams.get('playback'),'1');
  assert.match(await page.locator('#shinayuu-mv-hint').textContent(),/YT 150/);
  console.log('Late video restored after YT 150, previous clock ignored, cache miss leaves a stable error');
  await page.evaluate(()=>selectVideo('brokentest1'));
  await page.waitForFunction(()=>{
    const v=document.querySelector('#shinayuu-mv-background');
    return v.dataset.videoId==='brokentest1' && v.videoWidth===320 && !v.paused && v.muted;
  });
  const recovery=matching('brokentest1');
  assert.equal(recovery.length,2);
  assert.equal(recovery[1].searchParams.get('compat'),'1');
  assert.equal(recovery[1].searchParams.get('avoid'),'95');
  assert(!embeds.includes('/embed/brokentest1'));
  console.log('Broken HLS first frame recovered via alternate direct video without an iframe');
  await page.locator('#shinayuu-mv-toggle').click();
  assert.equal(await page.locator('#shinayuu-mv-embed').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Embed fallback, clock and teardown verified with a simulated cross-origin YouTube frame');
}
run().catch(err=>{console.error(err);process.exitCode=1;}).finally(async()=>{
  await browser?.close();
  for(const server of [app,upstream]){server?.closeAllConnections();server?.close();}
  fs.rmSync(data,{recursive:true,force:true});
});
