'use strict';
// Diagnostic for one spoken YouTube clip. Run from the checkout root.
// No app backend, persisted browser profile, URL output or media files.
const { chromium } = require('playwright');
const fs = require('node:fs');
const base = 'http://127.0.0.1:34567';
const id = 'jNQXAC9IVRw';
const host = 'https://www.youtube.com';
const embedPath = '/embed/' + id;
const isEmbed = u => u.origin === host && u.pathname === embedPath;
async function main() {
  const src = fs.readFileSync('public/js/shinayuu-v2-native.js', 'utf8');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--autoplay-policy=no-user-gesture-required']});
  try {
    const page = await browser.newPage({viewport:{width:1180,height:680}, acceptDownloads:false, serviceWorkers:'block'});
    const diag = {nativeErrors:0, resolverCalls:0, iframeCalls:0, referrerMatches:false, originMatches:false, httpStatus:0};
    page.on('pageerror', () => {diag.nativeErrors++;});
    page.on('response', res => {if(isEmbed(new URL(res.url()))) diag.httpStatus = res.status();});
    page.on('requestfailed', req => {
      if (isEmbed(new URL(req.url()))) diag.navigationError = /^net::ERR_[A-Z_]+/.exec(req.failure()?.errorText || '')?.[0] || 'failed';
    });
    await page.route('**/*', async route=>{
      const req = route.request(), u = new URL(req.url());
      if (u.origin === base) {
        if (u.pathname === '/') return route.fulfill({contentType:'text/html; charset=utf-8',
          headers:{'Permissions-Policy':'autoplay=*, encrypted-media=*'},
          body:'<!DOCTYPE html><meta content="no-referrer" name="referrer"><body><div id="canvas-container"></div><div class="bg-media-row"></div><script src="/native.js"></script>'});
        if (u.pathname === '/native.js') return route.fulfill({contentType:'application/javascript',body:src});
        if (u.pathname === '/api/youtube-video/song/video' && u.searchParams.get('id') === id) {
          diag.resolverCalls++;
          return route.fulfill({status:503,json:{playable:false}});
        }
        return route.fulfill({json:{}});
      }
      if (isEmbed(u)) {
        diag.iframeCalls++;
        diag.referrerMatches = (await req.headerValue('referer')) === base + '/';
        diag.originMatches = u.searchParams.get('origin') === base;
        if (process.env.OFFLINE_SHAPE) return route.abort('blockedbyclient');
        return route.continue();
      }
      // Only the official player's own HTTPS resources are allowed out.
      if (u.protocol==='https:' && req.frame() !== page.mainFrame() && !req.isNavigationRequest() &&
          /(^|\.)(youtube\.com|ytimg\.com|googlevideo\.com|gstatic\.com|googleapis\.com|ggpht\.com|googleusercontent\.com)$/.test(u.hostname))
        return route.continue();
      return route.abort('blockedbyclient');
    });
    await page.goto(base + '/', {waitUntil:'load'});
    await page.evaluate(({id,host})=>{
      const d=window.diagnostic={events:[],states:[],errors:[],timeAdvanced:false};
      let firstTime=null, wrongId=false;
      window.addEventListener('message',e=>{
        if (e.origin!==host || e.source!==document.querySelector('#shinayuu-mv-embed')?.contentWindow) return;
        let data;
        try {data=typeof e.data==='string'?JSON.parse(e.data):e.data;} catch {return;}
        if (!data || !['onReady','initialDelivery','infoDelivery','onStateChange','onError','onAutoplayBlocked'].includes(data.event)) return;
        if (!d.events.includes(data.event)) d.events.push(data.event);
        const info=data.info;
        if (data.event==='onError' && d.errors.length<4) d.errors.push(Number.isInteger(info)?info:'unknown');
        const status=data.event==='onStateChange'?info:info?.playerState;
        if (Number.isInteger(status) && d.states.at(-1)!==status && d.states.length<12) d.states.push(status);
        if (info?.videoData?.video_id) wrongId=info.videoData.video_id!==id;
        if (wrongId) return;
        if (Number.isFinite(info?.currentTime) && d.states.at(-1)===1) {
          firstTime ??= info.currentTime;
          if (info.currentTime-firstTime>0.35) d.timeAdvanced=true;
        }
      });
      window.audio=Object.assign(new EventTarget(),{paused:false,playbackRate:1});
      const start=performance.now();
      Object.defineProperty(audio,'currentTime',{get:()=>Math.min(16,(performance.now()-start)/1000)});
      window.getPlaybackCurrentSeconds=()=>audio.currentTime;
      window.playQueue=[{id,mid:id,youtubeId:id,videoId:id,sourceType:'video',provider:'youtube-video'}];
      window.currentIdx=0;
      document.querySelector('#shinayuu-mv-toggle').click();
    },{id,host});
    await page.waitForFunction(()=>{
      const d=window.diagnostic;
      const frame=document.querySelector('#shinayuu-mv-embed');
      return d.errors.length || d.events.includes('onAutoplayBlocked') ||
        (d.timeAdvanced && frame && Number(getComputedStyle(frame).opacity)>0.95) ||
        (!frame && !document.querySelector('#shinayuu-mv-open').hidden);
    },null,{timeout:process.env.OFFLINE_SHAPE?1800:17200}).catch(()=>{});
    const results=await page.evaluate(()=>{
      const f=document.querySelector('#shinayuu-mv-embed');
      const visible=!!(f && f.clientWidth>=200 && f.clientHeight>=200 && f.checkVisibility({opacityProperty:true,visibilityProperty:true}));
      return {...window.diagnostic,visible,appEmbedded:document.body.classList.contains('shinayuu-mv-embedded')};
    });
    console.log('MV embed diagnostic', JSON.stringify({...diag,...results}));
    if (!diag.resolverCalls || !diag.iframeCalls || (!process.env.OFFLINE_SHAPE && (!results.visible || !results.timeAdvanced || !results.appEmbedded)))
      process.exitCode=1;
  } finally {await browser.close();}
}
main().catch(()=>{console.error('MV harness failed before final observations');process.exitCode=1;});
