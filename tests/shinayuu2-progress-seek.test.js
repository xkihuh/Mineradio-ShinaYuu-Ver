'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

function player({ paused = false } = {}) {
  const handlers = {}, timers = new Map(), writes = [], frame = new Map();
  const bar = {
    addEventListener(name, fn) { handlers[name] = fn; },
    getBoundingClientRect: () => ({ left: 10, width: 100, top: 20, height: 5 }),
    matches: () => true, classList: { add() {}, remove() {}, contains: () => false },
    setPointerCapture() {}, releasePointerCapture() {}
  };
  const elements = { 'progress-bar': bar, 'time-display': {}, 'progress-fill': { style: {} } };
  let seconds = 12, serial = 0, clock = 15, restores = 0;
  const audio = Object.assign(new EventTarget(), { paused, ended:false, readyState:4, duration:100, src:'fixture' });
  Object.defineProperty(audio, 'currentTime', {
    get: () => seconds, set(t) { writes.push(t); seconds = t; }
  });
  audio.pause = () => { audio.paused = true; };
  const song = { id:'fixture', name:'fixture', duration:100 };
  const api = vm.createContext({
    audio, playing:!paused, trackSwitchToken:7, currentIdx:0, playQueue:[song], lyricsLines:[],
    activePlaybackTransport:'html-audio', currentCoverSong:() => song,
    document:{ getElementById: k => elements[k] }, performance:{ now: () => clock },
    setTimeout(fn) { timers.set(++serial, fn); return serial; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn) { handlers.interval = fn; },
    addEventListener(name, fn) { handlers[name] = fn; },
    requestAnimationFrame(fn) { frame.set(++serial, fn); return serial; },
    cancelAnimationFrame(id) { frame.delete(id); },
    LAST_PLAYBACK_STORE_KEY:'fixture', lastPlaybackSnapshotSavedAt:0,
    restoredLastPlaybackSnapshot:null, pendingPlaybackResumeAt:0,
    localStorage:{ setItem(k,v) { api.saved = JSON.parse(v); } },
    clampRange:(x,a,b) => Math.max(a,Math.min(b,x)), formatProgramTime: t => String(Math.floor(t)),
    syncBeatMapPlaybackCursor() {}, restorePlaybackGain() { api.gain=1; },
    setAudioOutputGainImmediate(v) { api.gain=v; },
    attemptAudioPlay() { restores++; audio.paused=false; api.gain=1; }
  });
  api.window = api;
  for (const file of ['05-playback/09-queue-snapshot-autoplay','06-lyrics/04-progress-seek']) {
    vm.runInContext(fs.readFileSync('public/js/modules/'+file+'.js','utf8'),api);
  }
  api.emitProgressDragParticles = () => {};
  return { api, audio, writes, restores:() => restores, text:() => elements['time-display'].textContent,
    send(name, x=50, extra={}) { handlers[name]({ clientX:x+10, pointerId:1, button:0, ...extra }); },
    async timeout() { clock+=3000; for(const fn of [...timers.values()]) fn(); await new Promise(setImmediate); }
  };
}

test('aborted drag restores gain, clock and the original play/pause state without seeking', () => {
  for (const event of ['pointercancel','lostpointercapture','blur']) {
    for (const paused of [true,false]) {
      const p=player({paused});
      p.send('pointerdown');
      p.send('pointermove',72);
      p.send(event,0);
      assert.deepEqual(p.writes,[]);
      assert.equal(p.audio.paused,paused);
      assert.equal(p.text(),'12 / 100');
      assert.equal(p.restores(),paused ? 0 : 1);
      if (!paused) assert.equal(p.api.gain,1);
    }
  }
});

test('only the captured pointer commits, exactly once, using its final coordinates', () => {
  const p=player({paused:true});
  p.send('pointerdown',10,{button:2});
  p.send('pointerdown',10,{isPrimary:false});
  assert.equal(p.api.progressDragState.active,false);
  p.send('pointerdown');
  p.send('pointerup',22,{pointerId:9});
  assert.deepEqual(p.writes,[]);
  p.send('pointermove',27);
  p.send('pointerup',71);
  p.send('lostpointercapture',0);
  assert.deepEqual(p.writes,[71]);
  assert.equal(p.audio.paused,true);
});

test('slow seek does not rewind the media or override subsequent pause/play',async () => {
  for (const paused of [false,true]) {
    const p=player({paused});
    p.audio.seeking=true;
    p.send('pointerdown');
    p.send('pointerup',40);
    p.audio.paused=!paused;
    await p.timeout();
    assert.deepEqual(p.writes,[40]);
    assert.equal(p.audio.paused,!paused);
  }
});

test('obsolete seeks and drags cannot mutate a new track, even with a reused element', async () => {
  const p=player();
  p.audio.seeking=true;
  p.send('pointerdown');
  p.send('pointerup',42);
  p.send('pointerdown',60);
  await p.timeout();
  assert.equal(p.audio.paused,true);
  p.api.trackSwitchToken++;
  p.send('pointerup',80);
  assert.deepEqual(p.writes,[42]);
  assert.equal(p.restores(),1);
  assert.equal(p.api.isProgressDragPreviewActive(),false);
});

test('a live Spotify clock wins over the old resume placeholder and persists without HTML media', () => {
  const p=player();
  Object.assign(p.api,{
    audio:null, activePlaybackTransport:'spotify', spotifyDirectState:{active:true,isPlaying:true},
    getPlaybackCurrentSeconds:()=>21, getPlaybackDurationSeconds:()=>100,
    pendingPlaybackResumeAt:71, restoredLastPlaybackSnapshot:{current:p.api.playQueue[0],duration:100,currentTime:71}
  });
  p.send('interval');
  assert.equal(p.text(),'21 / 100');
  assert.equal(p.api.saved.currentTime,21);
  assert.equal(p.api.saved.playing,true);
  p.api.activePlaybackTransport='spotify-pending';
  p.api.saveLastPlaybackSnapshot(true,'pause');
  assert.equal(p.api.saved.playing,true);
});

test('a transport change while dragging cannot send a seek to another provider', () => {
  const p=player();
  p.send('pointerdown');
  let calls=0;
  p.api.activePlaybackTransport='spotify';
  p.api.spotifyDirectState={active:true,isPlaying:true};
  p.api.seekSpotifyDirect=()=>{calls++; return true;};
  p.send('pointerup',86);
  assert.equal(calls,0);
  assert.deepEqual(p.writes,[]);
});

test('pending Spotify uses its requested position, ignores old media events and blocks seeking', () => {
  const p = player();
  p.api.activePlaybackTransport = 'spotify-pending';
  p.api.spotifyDirectState = { active: false, positionMs: 32000, durationMs: 192000 };
  p.audio.__mineradioTrackSwitchToken = p.api.trackSwitchToken;
  p.api.bindPlaybackProgressEvents(p.audio);
  const oldEvents = [];
  p.api.tickCuefieldAutoMix = () => oldEvents.push('tick');
  p.api.syncPlaybackStateFromAudioEvent = () => oldEvents.push('state');
  p.audio.dispatchEvent(new Event('timeupdate'));
  p.audio.dispatchEvent(new Event('pause'));
  p.send('interval');
  p.send('pointerdown');
  p.send('pointerup');
  assert.deepEqual(oldEvents, []);
  assert.deepEqual(p.writes, []);
  assert.equal(p.text(), '32 / 192');
  assert.equal(p.api.saved, undefined);
});

test('Spotify SDK cleanup cannot release a newer pointer or start a second seek', async () => {
  const p = player();
  const helper = fs.readFileSync('public/spotify-direct-player.js', 'utf8')
    .match(/  function clearSpotifyProgressPreview\(\) \{[\s\S]+?\n  \}/)[0];
  vm.runInContext(helper, p.api);
  let firstDone;
  const calls = [];
  Object.assign(p.api, {
    audio: null, activePlaybackTransport: 'spotify', spotifyDirectState: { active: true, isPlaying: true, ownershipSerial: 1 },
    getPlaybackDurationSeconds: () => 100,
    seekSpotifyDirect(time) {
      calls.push(time);
      if (calls.length === 1) return new Promise(resolve => { firstDone = resolve; }).finally(p.api.clearSpotifyProgressPreview);
      return Promise.resolve(true);
    }
  });
  p.send('pointerdown');
  p.send('pointerup', 15);
  p.send('pointerdown', 35);
  firstDone(true);
  await new Promise(setImmediate);
  assert.equal(p.api.progressDragState.active, true);
  p.send('pointerup', 75);
  assert.deepEqual(calls, [15, 75]);
});

test('the end of the bar resumes near EOF, never from the beginning', () => {
  const p = player();
  p.send('pointerdown');
  p.send('pointerup', 140);
  assert.ok(p.writes[0] > 99.8 && p.writes[0] < 100);
  assert.equal(p.restores(), 1);
});

test('superseded seeks remove ready listeners before the next scrub', () => {
  const p = player();
  p.audio.seeking = true;
  p.send('pointerdown');
  p.send('pointerup', 80);
  assert.equal(typeof p.api.progressDragState.cancelSeekWait, 'function');
  p.send('pointerdown', 10);
  assert.equal(p.api.progressDragState.cancelSeekWait, null);
  p.send('pointercancel');
});
