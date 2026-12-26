'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the actual renderer modules together. No media, provider or network
// is loaded. The fake frame boundary holds an in-progress provider handoff.
const modules = [
  '09-queue-snapshot-autoplay.js',
  '10-queue-actions.js',
  '14-player-controls.js',
  '18-cuefield-automix-integration.js'
].map(name => new vm.Script(fs.readFileSync(path.join(__dirname, '../public/js/modules/05-playback', name), 'utf8'), { filename: name }));

function player(ids = []) {
  const noop = () => {};
  const timers = new Set();
  const frames = [];
  const started = [];
  const app = vm.createContext({
    playQueue: ids.map(id => ({ provider: 'spotify', id, duration: 180 })),
    currentIdx: ids.length ? 0 : -1,
    trackSwitchToken: 1, playMode: 'loop', cloneSong: structuredClone,
    safeRenderQueuePanel: noop, safeShelfRebuild: noop, updateCustomCoverButton: noop,
    updateCustomLyricControls: noop, updateEmptyHomeVisibility: noop,
    document: { getElementById: () => null, body: { classList: { add: noop, remove: noop } } },
    addEventListener: noop, performance,
    spotifyDirectState: { active: true, isPlaying: true },
    prepareSpotifyDirectForSong: async song => ({ id: song.id }),
    playQueueAt: async (index, options) => { started.push([index, options.spotifyPrepared.id]); return true; },
    requestAnimationFrame: fn => frames.push(fn),
    setInterval: fn => { app.tick = fn; return 1; },
    setTimeout: fn => { timers.add(fn); return fn; },
    clearTimeout: fn => timers.delete(fn),
    started
  });
  app.window = app;
  for (const script of modules) script.runInContext(app);
  app.flushTimers = async () => {
    for (const fn of [...timers]) if (timers.delete(fn)) fn();
    await new Promise(setImmediate);
  };
  app.flushFrames = async () => {
    for (const fn of frames.splice(0)) fn();
    await new Promise(setImmediate);
  };
  return app;
}

test('Play next before first playback inserts the song, without starting playback or duplicating it', () => {
  const app = player();
  assert.equal(app.queueSongNext({ id: 'a' }), 0);
  assert.equal(app.queueSongNext({ id: 'a' }), 0);
  assert.equal(app.queueSongNext({ id: 'b' }), 1);
  assert.deepEqual(app.playQueue.map(song => song.id), ['a', 'b']);
  assert.equal(app.currentIdx, -1);
  assert.deepEqual(app.started, []);
});

test('Removing an earlier item keeps the current song selected', () => {
  const app = player(['a', 'b', 'c']);
  app.currentIdx = 1;
  app.removeFromQueue(0);
  assert.equal(app.playQueue[app.currentIdx].id, 'b');
  app.removeFromQueue(1);
  assert.equal(app.currentIdx, 0);
});

test('Play on a fresh queue starts its first item', async () => {
  const app = player();
  app.queueSongNext({ id: 'a' });
  app.spotifyDirectState.active = false;
  app.playToggleBusy = false;
  app.audio = null;
  app.currentLocalSong = null;
  app.forcePlaybackControlsInteractive = () => {};
  app.playQueueAt = async (index, options) => app.started.push([index, options.manual]);
  await app.togglePlay();
  assert.deepEqual(app.started, [[0, true]]);
});

for (const toggle of ['toggleCuefieldAutoMix', 'toggleCuefieldAlbumGapless']) {
  test(toggle + ' during handoff releases the lock and permits another mix', async () => {
    const app = player(['a', 'b']);
    app.toggleCuefieldAutoMix();
    await app.flushTimers();
    app.triggerCuefieldAutoMixNow();
    assert.equal(app.cuefieldAutoMixExecuting, true);
    app[toggle]();
    await app.flushFrames();
    const snapshot = app.getCuefieldAutoMixSnapshot();
    assert.equal(snapshot.executing, false);
    assert.equal(snapshot.outputDirty, false);
    assert.equal(app.cuefieldAutoMixExecuting, false);
    assert.deepEqual(app.started, []);
    if (!snapshot.enabled) app.toggleCuefieldAutoMix();
    await app.flushTimers();
    app.triggerCuefieldAutoMixNow();
    await app.flushFrames();
    assert.deepEqual(app.started, [[1, 'b']]);
  });
}

for (const action of ['tick', 'triggerCuefieldAutoMixNow', 'handoff frame']) {
  test(action + ' discards a stale prepared track when Play next replaces the target', async () => {
    const app = player(['a', 'b', 'c']);
    app.toggleCuefieldAutoMix();
    await app.flushTimers();
    assert.equal(app.getCuefieldAutoMixSnapshot().pending.toSong.id, 'b');
    if (action === 'handoff frame') app.triggerCuefieldAutoMixNow();
    app.queueSongNext(app.playQueue[2]);
    app.getPlaybackCurrentSeconds = () => 179;
    if (action !== 'handoff frame') app[action]();
    await app.flushFrames();
    assert.deepEqual(app.started, []);
    await app.flushTimers();
    assert.equal(app.getCuefieldAutoMixSnapshot().pending.toSong.id, 'c');
    app.triggerCuefieldAutoMixNow();
    await app.flushFrames();
    assert.deepEqual(app.started, [[1, 'c']]);
  });
}

test('A direct Spotify replacement retains the final phrase and hands off the next track duration', async () => {
  const app = player(['a', 'b']);
  let position = 172;
  let handoff = 0;
  app.getPlaybackDurationSeconds = () => 180;
  app.getPlaybackCurrentSeconds = () => position;
  app.playQueue[1] = { id: 'b', provider: 'spotify', duration_ms: 9200 };
  app.beginSmoothProgressHandoff = (_, duration) => { handoff = duration; };
  app.toggleCuefieldAutoMix();
  await app.flushTimers();
  for (position of [172, 176, 179.5]) {
    app.tick();
    assert.equal(app.cuefieldAutoMixExecuting, false);
  }
  position = 179.9;
  app.tick();
  await app.flushFrames();
  assert.deepEqual(app.started, [[1, 'b']]);
  assert.equal(handoff, 9.2);
});

test('No duration does not authorize an automatic handoff, but manual mix stays available', async () => {
  const app = player(['a', 'b']);
  app.playQueue[0].duration = 0;
  app.getPlaybackCurrentSeconds = () => 33;
  app.toggleCuefieldAutoMix();
  await app.flushTimers();
  app.tick();
  assert.equal(app.cuefieldAutoMixExecuting, false);
  app.triggerCuefieldAutoMixNow();
  await app.flushFrames();
  assert.deepEqual(app.started, [[1, 'b']]);
});

test('Duration changes after preparation adjust both early and late scheduled handoffs', async () => {
  const app = player(['a', 'b']);
  let duration = 0;
  let position = 0;
  app.playQueue[0].duration = 0;
  app.getPlaybackDurationSeconds = () => duration;
  app.getPlaybackCurrentSeconds = () => position;
  app.toggleCuefieldAutoMix();
  await app.flushTimers();
  for (duration of [180, 250, 130]) {
    position = 93;
    app.tick();
    const { triggerAt } = app.getCuefieldAutoMixSnapshot().pending;
    assert.ok(triggerAt > duration - 0.5 && triggerAt < duration);
  }
  position = 129.9;
  app.tick();
  await app.flushFrames();
  assert.deepEqual(app.started, [[1, 'b']]);
});

test('A podcast, repeat-one or a queue awaiting its next page leaves advancement to the player', async () => {
  for (const scenario of ['podcast', 'single', 'loading']) {
    const app = player(['a', 'b', 'c']);
    if (scenario === 'podcast') app.playQueue[1].type = 'podcast';
    if (scenario === 'single') app.playMode = 'single';
    if (scenario === 'loading') {
      app.currentIdx = 2;
      app.queueHydrationState = { queueRef: app.playQueue, loading: true };
    }
    app.toggleCuefieldAutoMix();
    await app.flushTimers();
    assert.equal(app.getCuefieldAutoMixSnapshot().pending, null, scenario);
  }
});

test('AutoMix does not skip a failed preload to mix track three instead of track two', async () => {
  const app = player(['a', 'b', 'c']);
  const requests = [];
  app.prepareSpotifyDirectForSong = async song => {
    requests.push(song.id);
    if (song.id === 'b') throw Error('not available');
    return { id: song.id };
  };
  app.toggleCuefieldAutoMix();
  await app.flushTimers();
  app.tick();
  await app.flushTimers();
  assert.deepEqual(requests, ['b']);
  assert.equal(app.getCuefieldAutoMixSnapshot().pending, null);
});

test('Late preparation errors cannot clear a newer pending mix', async () => {
  const app = player(['a', 'b', 'c']);
  let rejectOld;
  app.prepareSpotifyDirectForSong = song => song.id === 'b'
    ? new Promise((_, reject) => { rejectOld = reject; })
    : Promise.resolve({ id: song.id });
  app.toggleCuefieldAutoMix();
  await app.flushTimers();
  app.abortCuefieldAutoMixForPlaybackSelection('selection');
  app.queueSongNext(app.playQueue[2]);
  app.tick();
  await app.flushTimers();
  assert.equal(app.getCuefieldAutoMixSnapshot().pending.toSong.id, 'c');
  rejectOld(Error('stale'));
  await new Promise(setImmediate);
  assert.equal(app.getCuefieldAutoMixSnapshot().pending.toSong.id, 'c');
});

test('An early cue suggestion cannot truncate the outgoing HTML track', async () => {
  const app = player(['a', 'b']);
  app.playQueue[0].provider = 'local';
  app.audio = { duration: 180, currentTime: 30, paused: false, ended: false };
  app.spotifyDirectState.active = false;
  app.beatMapSongKey = song => song.id;
  app.beatMapCache = { a: {}, b: {} };
  app.apiJson = async () => ({ ok: true, chosen: {
    exit: { time: 30 }, recipeCandidate: { fadeSec: 2, fadeStartA: 28 }
  }});
  app.getPlaybackDurationSeconds = () => app.audio.duration;
  app.toggleCuefieldAutoMix();
  await app.flushTimers();
  app.tick();
  const pending = app.getCuefieldAutoMixSnapshot().pending;
  assert.equal(pending.fadeStartA, 28);
  assert.ok(pending.triggerAt >= 177 && pending.triggerAt < 180);
  app.audio.duration = 195;
  app.audio.currentTime = 182;
  app.tick();
  assert.equal(app.cuefieldAutoMixExecuting, false);
  assert.ok(pending.triggerAt >= 192 && pending.triggerAt < 195);
});

test('Album gapless switches decks within the short fade and uses the decoded incoming duration', async () => {
  const app = player(['a', 'b']);
  app.spotifyDirectState.active = false;
  app.targetVolume = 1;
  app.playQueue.forEach(song => Object.assign(song, { provider: 'local', album: 'Sequence', artist: 'Test' }));
  app.audio = { paused: false, ended: false, currentTime: 179.2, duration: 180, volume: 1 };
  app.getPlaybackDurationSeconds = () => app.audio.duration;
  let deck, handoffDuration = 0, now = 100;
  app.beginSmoothProgressHandoff = (media, duration) => { handoffDuration = duration; };
  app.resolvePlaybackDescriptor = async () => ({ proxyUrl: '/offline/deck' });
  app.Audio = class {
    constructor() {
      deck = this;
      this.dataset = {};
      this.readyState = 4;
      this.currentTime = 0;
      this.duration = 120;
      this.events = {};
    }
    addEventListener(key, fn) { this.events[key] = fn; }
    load() { this.events.canplay(); }
    async play() { this.paused = false; }
  };
  app.performance = { now: () => now };
  app.toggleCuefieldAutoMix();
  await app.flushTimers();
  assert.equal(app.getCuefieldAutoMixSnapshot().pending.gapless, true);
  // Drive the 90 ms progress check independently of the 11.5 s watchdog.
  const progress = [];
  app.setTimeout = (fn, ms) => { if (ms === 90) progress.push(fn); };
  app.tick();
  await new Promise(setImmediate);
  assert.equal(progress.length, 1);
  deck.currentTime = 0.18;
  app.audio.currentTime += 0.18;
  progress.shift()();
  await new Promise(setImmediate);
  now += 630;
  await app.flushFrames();
  await app.flushFrames();
  assert.equal(handoffDuration, 120);
  assert.equal(deck.volume, 1);
});
