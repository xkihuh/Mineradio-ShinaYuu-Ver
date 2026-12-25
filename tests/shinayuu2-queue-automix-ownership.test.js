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
