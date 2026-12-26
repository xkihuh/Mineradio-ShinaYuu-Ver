'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const timing = fs.readFileSync(path.join(__dirname, '../public/js/modules/06-lyrics/06-lyric-timing-offset.js'), 'utf8');

function runningClock() {
  const ctx = {
    window: {},
    document: {
      readyState: 'loading',
      addEventListener() {},
      getElementById: () => null,
      querySelectorAll: () => [],
    },
    clampRange: (n, min, max) => Math.max(min, Math.min(max, n)),
    currentCoverSong: () => ({ id: 'clock-test' }),
    playing: true,
    stageLyrics: { currentIdx: 4, currentDisplayKey: 'old' },
    pushDesktopLyricsState() {
      // The overlay reads the clock synchronously while the slider is moving.
      ctx.desktopTime = ctx.getAdjustedLyricPlaybackTime(50);
    },
  };
  vm.runInNewContext(timing, ctx);
  assert.equal(ctx.getAdjustedLyricPlaybackTime(50), 50);
  return ctx;
}

test('global delay immediately moves the running stage and desktop clocks to the earlier line', () => {
  const clock = runningClock();
  clock.setLyricGlobalDelaySeconds(3, { silent: true });
  assert.equal(clock.desktopTime, 47);
  assert.equal(clock.getAdjustedLyricPlaybackTime(50.25), 47.25);
  assert.equal(clock.stageLyrics.currentDisplayKey, '');
});

test('changing and resetting a track correction takes effect on the next Spotify lyric snapshot', () => {
  const clock = runningClock();
  clock.playing = false;
  clock.window.spotifyDirectState = { active: true, isPlaying: true };
  clock.setCurrentLyricTimingOffset(1, { silent: true });
  assert.equal(clock.desktopTime, 51);
  clock.setCurrentLyricTimingOffset(0, { silent: true });
  assert.equal(clock.desktopTime, 50);
  clock.setCurrentLyricTimingOffset(-2, { silent: true });
  assert.equal(clock.desktopTime, 48);
  // A stale provider sample must still be rejected after a manual correction.
  assert.equal(clock.getAdjustedLyricPlaybackTime(49.5), 48);
  assert.equal(clock.getAdjustedLyricPlaybackTime(50.5), 48.5);
});

test('the timing readout shows the net correction across both 15-second ranges', () => {
  const clock = runningClock();
  const summary = {};
  clock.document.getElementById = id => id === 'lyric-timing-value' ? summary : null;
  for (const sign of [-1, 1]) {
    clock.setLyricGlobalDelaySeconds(-40 * sign, { silent: true });
    clock.setCurrentLyricTimingOffset(40 * sign, { silent: true });
    assert.equal(clock.getLyricGlobalDelaySeconds(), -15 * sign);
    assert.equal(clock.getActiveLyricTimingOffsetSeconds(), 15 * sign);
    assert.equal(summary.textContent, sign > 0 ? '+30.0s' : '-30.0s');
    assert.equal(clock.desktopTime, 50 + 30 * sign);
  }
});

test('a focused timing slider follows the active song when playback advances', () => {
  const clock = runningClock();
  const slider = { value: '0' };
  const next = { id: 'next' };
  clock.document.getElementById = id => id === 'lyric-progress-offset-slider' ? slider : null;
  clock.setCurrentLyricTimingOffset(2.4, { silent: true });
  assert.equal(slider.value, '2.4');
  clock.document.activeElement = slider;
  clock.currentCoverSong = () => next;
  clock.updateLyricTimingOffsetUi(next);
  assert.equal(slider.value, '0');
  assert.equal(clock.getLyricTimingOffsetForSong({ id: 'clock-test' }), 2.4);
});

function lyricEditor() {
  const input = { value: '', focus() {} };
  const ctx = {
    window: {},
    document: { getElementById: id => id === 'custom-lyric-input' ? input : null },
    input,
    immersiveMode: false,
    playQueue: [{ id: 'a' }, { id: 'b' }],
    currentIdx: 0,
    songCustomCoverKey: song => song?.id || '',
    customLyricMap: { a: { text: 'A' }, b: { text: 'B' } },
    customLyricPrefs: { b: 'custom' },
    setTimeout(fn, ms) { if (ms === 520) ctx.delayedClose = fn; },
    openGsapModal() {},
    closeGsapModal() { ctx.closed = true; },
    showToast() {},
  };
  const actions = fs.readFileSync(path.join(__dirname, '../public/js/modules/05-playback/06-track-detail-lyrics-actions.js'), 'utf8');
  vm.runInNewContext(actions, ctx);
  Object.assign(ctx, {
    parseCustomLyricText: () => [{}],
    saveCustomLyricMap: () => true,
    saveCustomLyricPrefs() {},
    applyCustomLyricState(song) { ctx.applied = song.id; },
    applyOriginalLyricsState() { ctx.applied = 'original'; },
  });
  ctx.openCustomLyricModal();
  return ctx;
}

test('editing lyrics across a track transition never replaces or deletes the next song’s lyrics', () => {
  const editor = lyricEditor();
  editor.currentIdx = 1;
  editor.input.value = 'A2';
  editor.saveCustomLyricForCurrent();
  assert.equal(editor.customLyricMap.a.text, 'A2');
  assert.equal(editor.customLyricMap.b.text, 'B');
  editor.deleteCustomLyricForCurrent();
  assert.equal(editor.customLyricMap.a, undefined);
  assert.equal(editor.customLyricMap.b.text, 'B');
  assert.equal(editor.customLyricPrefs.b, 'custom');
  assert.equal(editor.applied, undefined);
});

test('saving the active track still applies lyrics and cannot close a subsequent editor', () => {
  const editor = lyricEditor();
  editor.input.value = 'A2';
  editor.saveCustomLyricForCurrent();
  assert.equal(editor.applied, 'a');
  editor.currentIdx = 1;
  editor.openCustomLyricModal();
  editor.delayedClose();
  assert.equal(editor.closed, undefined);
  assert.equal(editor.input.value, 'B');
  editor.deleteCustomLyricForCurrent();
  assert.equal(editor.applied, 'original');
});

test('failed lyric storage leaves the draft open for retry', () => {
  const editor = lyricEditor();
  editor.saveCustomLyricMap = () => false;
  editor.input.value = 'A2';
  editor.saveCustomLyricForCurrent();
  assert.equal(editor.delayedClose, undefined);
  assert.equal(editor.input.value, 'A2');
});
