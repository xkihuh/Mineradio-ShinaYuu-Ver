'use strict';
// Synthetic clocks and text only. Exercises the bundled stage, progress bar,
// desktop overlay and seek confirmation without external services.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../public');
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-webgl']});
  try {
    const page = await browser.newPage();
    const desktop = await browser.newPage();
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    desktop.on('pageerror',err=>errors.push(err.message));
    await Promise.all([page,desktop].map(tab=>tab.route('**/*',route=>{
      const url=new URL(route.request().url());
      const f=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
      if(url.hostname==='localhost' && f.startsWith(root+path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({path:f});
      return route.fulfill({json:{}});
    })));
    await page.addInitScript(()=>{
      localStorage.setItem('mineradio-startup-fast-skip-v1','1');
      localStorage.setItem('mineradio-visual-guide-seen-v2','1');
      window.desktopWindow={isDesktop:true,onStateChange(){}};
    });
    await page.goto('http://localhost/',{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForFunction(()=>typeof window.tickLyricsParticles==='function');
    const checks = await page.evaluate(async()=>{
      function check(ok,message) { if (!ok) throw Error(message); }
      window.runLoginGuideParticles=window.showLoginModal=window.attemptAudioPlay=window.saveLastPlaybackSnapshot=()=>{};
      startupLoginGuideShown=true;
      setHomeControlsLocked(false); dismissHomePage();
      playQueue=[{id:'test',name:'Loop',provider:'youtube-video',duration:210000}];currentIdx=0;
      window.audio=Object.assign(new EventTarget(),{duration:210,currentTime:94,paused:false,ended:false,readyState:4,
        src:'blob:fixture',currentSrc:'blob:fixture',pause(){this.paused=true},play(){this.paused=false;return Promise.resolve()}});
      playing=true;fx.particleLyrics=true;fx.lyricPauseHold=true;
      lyricsLines=Array.from({length:50},(_,i)=>({t:10+i*4,text:'Line '+i,duration:4,charCount:7}));
      lyricsLines[6]={t:34,text:'AB',duration:4,charCount:2,words:[{t:34,d:1,c0:0,c1:1},{t:36,d:1,c0:1,c1:2}]};
      lyricGlobalDelaySeconds=0;
      var count=0;
      function verify(seconds, idx) {
        tickLyricsParticles();
        const snapshot=currentDesktopLyricSnapshot();
        const line=lyricsLines[idx];
        const mesh=stageLyrics.current, data=mesh?.userData.lyric;
        check(stageLyrics.currentIdx===idx,fx.lyricDisplayMode+' '+seconds+' expected '+idx+' got '+stageLyrics.currentIdx);
        check(stageLyrics.currentText===(line?.text||''),'stale stage line at '+seconds);
        check(snapshot.text===(line?.text||''),'stale desktop line at '+seconds);
        if(idx<0) {
          check(!mesh && !stageLyrics.outgoing.length,'stale intro mesh');
          check(stageLyricProgressSeekVisualReady(seconds),'empty intro should release preview');
        } else {
          const expected=getLyricLineProgress(line,lyricsLines[idx+1],lyricTimeForPosition(seconds));
          check(Math.abs(snapshot.progress-expected)<0.0001,'desktop cue mismatch at '+[seconds,expected,snapshot.progress,stageLyricPlaybackSeconds()]);
          check(Math.abs(mesh.userData.targetLyricProgress-expected)<0.0001,'stage cue mismatch at '+[seconds,expected,mesh.userData.targetLyricProgress,stageLyricPlaybackSeconds()]);
          if(data.usesTrack){
            check(data.trackTargetLineIndex===idx && !data.trackPendingPayload,'stale resident row at '+seconds);
            check(Math.abs(data.trackScrollOffset-data.trackTargetVirtualIndex)<0.01,'scroll behind at '+seconds);
          }
        }
        count++;
      }
      function seek(seconds, idx) {
        check(commitProgressSeek(seconds,playing),'seek rejected');
        verify(seconds,idx);
      }
      for(const mode of ['single','triple','cinema']){
        clearStageLyrics();fx.lyricDisplayMode=mode;
        seek(94.5,21);
        requestStageLyricRestoreWarmup(94.5,trackSwitchToken,'test');
        seek(36.8,6);
        const high=stageLyrics.current.userData.shownLyricProgress;
        seek(34.2,6);
        check(stageLyrics.current.userData.shownLyricProgress<high,'word did not move back');
        seek(33.99,5);
        seek(2,-1);
        clearProgressPreviewHold();
        audio.currentTime=9.999;verify(9.999,-1);
        audio.currentTime=10;verify(10,0);
        seek(174,41);seek(0,-1);
        playing=false; audio.paused=true;
        seek(35.4,6);seek(6,-1);
        clearProgressPreviewHold();
        playing=true; audio.paused=false;
        seek(34.1,6);seek(33.9,5);
        clearProgressPreviewHold();
        setLyricGlobalDelaySeconds(2,{silent:true});
        seek(11.99,-1);seek(12,0);
        setLyricGlobalDelaySeconds(0,{silent:true});
        clearProgressPreviewHold();
      }
      // Use one virtual instant for both displays while the SDK promise is pending.
      const now=performance.now();
      performance.now=()=>now;
      window.activePlaybackTransport='spotify';
      playQueue[0].provider='spotify';
      window.spotifyDirectState={active:true,isPlaying:true,ownershipSerial:1,positionMs:75000,durationMs:210000};
      window.getPlaybackCurrentSeconds=()=>spotifyDirectState.positionMs/1000;
      window.getPlaybackDurationSeconds=()=>210;
      window.seekSpotifyDirect=async seconds=>{spotifyDirectState.positionMs=seconds*1000;return true};
      seek(74.25,16);seek(2,-1);seek(34.15,6);seek(0,-1);
      await Promise.resolve();
      check(progressDragState.previewAudioSettled,'Spotify confirmation');
      check(stageLyricProgressSeekVisualReady(0),'Spotify intro stage');
      window.seekSpotifyDirect=async()=>false;
      playing=false;spotifyDirectState.isPlaying=false;
      seek(34.2,6);
      await Promise.resolve();
      check(!progressDragState.previewHoldSerial,'rejected seek held preview');
      verify(0,-1);
      delete performance.now;
      return count;
    });
    await desktop.goto('http://localhost/desktop-lyrics.html',{waitUntil:'domcontentloaded',timeout:60000});
    const overlay=await desktop.evaluate(()=>{
      const apply=(progress,seekSerial,intro=false)=>window.__mineradioDesktopLyricsApplyState({
        text:intro?'':'Same line', enabled:true, playing:true, cueIndex:intro?-1:6, progress, wordTimed:true, seekSerial, intro
      });
      apply(0.94,1);apply(0.1,2);
      const shown=parseFloat(document.documentElement.style.getPropertyValue('--lyric-progress'));
      apply(0,3,true);
      const hidden=!document.body.classList.contains('show');
      apply(0,4);
      return [shown,hidden,document.body.classList.contains('show')];
    });
    assert.deepEqual(overlay,[10,true,true]);
    assert.deepEqual(errors,[]);
    console.log(checks+' timeline checks passed, including intro, paused, word, far and short seeks, Spotify and desktop overlay');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
