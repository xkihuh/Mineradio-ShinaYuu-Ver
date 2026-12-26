'use strict';
// Offline integration test with an original silent test pattern. Requires FFmpeg,
// Chromium and Playwright. No network requests or real account actions occur.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../public');

async function run(page) {
  const errors=[], requests=[];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname !== 'localhost') return route.fulfill({json:{}});
    if (u.pathname === '/api/youtube-video/song/video') {
      const id = u.searchParams.get('id');
      requests.push([id, u.searchParams.get('quality'), u.searchParams.get('compat')]);
      if (id === 'delayed') await new Promise(r => setTimeout(r,700));
      if (id === 'invalid' || (id === 'fallback' && !u.searchParams.has('compat'))) {
        return route.fulfill({json:{proxyUrl:'/fake-broken.webm'}});
      }
      return route.fulfill({json:{proxyUrl:await page.evaluate(()=>window.testPattern)}});
    }
    if (u.pathname === '/fake-broken.webm') return route.fulfill({status:404,body:'missing'});
    const file = path.resolve(root, '.' + (u.pathname === '/' ? '/index.html' : u.pathname));
    if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      return route.fulfill({path:file});
    }
    return route.fulfill({json:{}});
  });
  await page.addInitScript(()=>{
    localStorage.setItem('mineradio-startup-fast-skip-v1','1');
    localStorage.setItem('mineradio-visual-guide-seen-v2','1');
    window.desktopWindow={isDesktop:true,onStateChange(){}};
  });
  await page.goto('http://localhost/',{waitUntil:'domcontentloaded', timeout:30000});
  await page.waitForSelector('#shinayuu-mv-toggle',{state:'attached'});
  const webm = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=size=256x144:rate=12',
    '-t','16','-c:v','libvpx','-deadline','realtime','-an','-f','webm','pipe:1']).toString('base64');
  await page.evaluate(bytes=>{
    window.runLoginGuideParticles=()=>{};
    window.showLoginModal=()=>{};
    window.testPattern=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:'video/webm'}));
    window.stubAudio = Object.assign(new EventTarget(), {paused:true,currentTime:2,playbackRate:1});
    window.getPlaybackCurrentSeconds=()=>stubAudio.currentTime;
    window.setTrack=id=>{
      window.audio=stubAudio;
      playQueue=[{id, youtubeId:id, name:'Test pattern', artist:'Fixture',provider:'youtube-video',sourceType:'video'}];
      currentIdx=0;
      document.dispatchEvent(new Event('shinayuu-track-change'));
    };
    applyDiyMode(true,{save:false});
    toggleFxPanel(true);
  },webm);
  await page.locator('#fx-console-tab-interface').click();
  const toggle=page.locator('#shinayuu-mv-toggle');
  await page.locator('#shinayuu-mv-mark').click();
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  assert.equal(requests.length,0);
  const active = id=>page.waitForFunction(id=>{
    const v=document.getElementById('shinayuu-mv-background');
    return document.body.classList.contains('shinayuu-mv-active') && v.dataset.videoId===id &&
      v.videoWidth===256 && v.muted && getComputedStyle(v).visibility==='visible';
  },id);
  await page.evaluate(()=>setTrack('first'));
  await active('first');
  await page.evaluate(()=>{
    document.querySelector('#album-bg').classList.add('visible');
    const bg=document.querySelector('#album-bg'),video=document.querySelector('#shinayuu-mv-background');
    if (!(bg.compareDocumentPosition(video)&Node.DOCUMENT_POSITION_FOLLOWING)) throw Error('album covers MV');
    stubAudio.paused=false;
    stubAudio.dispatchEvent(new Event('play'));
  });
  await page.waitForFunction(()=>!document.querySelector('#shinayuu-mv-background').paused);
  await page.evaluate(()=>{
    stubAudio.paused=true;stubAudio.dispatchEvent(new Event('pause'));
    stubAudio.currentTime=4;stubAudio.dispatchEvent(new Event('seeked'));
  });
  await page.waitForFunction(()=>{
    const v=document.querySelector('#shinayuu-mv-background');
    return v.paused && Math.abs(v.currentTime-4)<0.12;
  });
  await page.locator('#shinayuu-mv-row [data-shinayuu-mv-mode=fit]').click();
  assert.equal(await page.locator('#shinayuu-mv-background').evaluate(e=>getComputedStyle(e).objectFit),'contain');
  await page.locator('#shinayuu-mv-row [data-shinayuu-mv-quality=fhd]').click();
  await active('first');
  assert.equal(requests.at(-1)[1],'fhd');
  await page.evaluate(()=>setTrack('delayed'));
  await page.waitForTimeout(100);
  await page.evaluate(()=>setTrack('fallback'));
  await active('fallback');
  await page.waitForTimeout(930);
  assert.equal(await page.locator('#shinayuu-mv-background').getAttribute('data-video-id'),'fallback');
  assert.equal(requests.filter(r=>r[0]==='fallback').length,2);
  await page.evaluate(()=>setTrack('invalid'));
  await page.waitForFunction(()=>document.querySelector('#shinayuu-mv-hint').textContent.includes('không khả dụng'));
  await page.waitForTimeout(840);
  assert.equal(requests.filter(r=>r[0]==='invalid').length,2);
  await toggle.click();
  assert.equal(await page.locator('#shinayuu-mv-background').getAttribute('src'),null);
  const provider=await page.evaluate(async ()=>{
    setTrack('original');
    playQueue[0].provider='youtube';playQueue[0].sourceType='music';
    controlSourceSwitcherState.open=true;
    controlSourceSwitcherState.matches={'youtube-video':{song:{id:'switched',name:'Test pattern',artist:'Fixture'}}};
    let selection;
    window.playQueueAt=async i=>{selection=songProviderKey(playQueue[i]);return true;};
    window.hydrateCustomCover=s=>s;
    window.safeRenderQueuePanel=window.updateControlTrackInfo=window.showSourceFallbackNotice=()=>{};
    window.currentResumeSeconds=()=>4;
    await switchCurrentSongSource('youtube-video');
    return selection;
  });
  assert.equal(provider,'youtube-video');
  await active('switched');
  const calls=await page.evaluate(async()=>{
    const called=[];
    Object.assign(desktopWindow,{
      getCacheSettings:async()=>{called.push('refresh'); return {};},
      chooseCacheDirectory:async()=>{called.push('choose');return null;},
      restartApp:()=>called.push('restart')
    });
    for (const sel of ['refreshMineradioCacheSettings','chooseMineradioCacheRoot','restartMineradioForCachePath']) {
      document.querySelector('[onclick^="'+sel+'"]').click();
    }
    return called;
  });
  assert.deepEqual(calls,['refresh','choose','restart']);
  assert.deepEqual(errors,[]);
  console.log('MV menu, controls, frame, clock, replacement, codec fallback, failure and cache buttons passed');
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-webgl']});
  try {await run(await browser.newPage({viewport:{width:1366,height:768}}));}
  finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
