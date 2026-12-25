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
