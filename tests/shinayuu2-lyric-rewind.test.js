'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '../public/js/modules', file), 'utf8');
const stage = read('02-visual/14-stage-lyrics-rendering.js');
const timing = read('06-lyrics/06-lyric-timing-offset.js');
const functions = [
  'findStageLyricIndexAtTime', 'enterTimedLyricIntro', 'stageLyricProgressSeekVisualReady',
  'lyricLineHasNativeKaraoke', 'getLyricLineProgress', 'alignStageLyricsAfterSeek'
].map(name => stage.match(new RegExp('^function ' + name + '[(][^]*?^}', 'm'))[0]).join('\n');

function fixture() {
  const ctx = {
    window: {}, playing: true,
    document: { readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] },
    clampRange: (n, min, max) => Math.max(min, Math.min(max, n)),
    currentCoverSong: () => ({id: 'test'}),
    stageLyrics: {currentIdx: 1, current: {}, currentText: 'B', outgoing: [{}], seekPending: true},
    lyricsLines: [{t: 10, text: 'A'}, {t: 15, text: 'B'}],
    lyricKaraokeWordRanges: () => null,
  };
  vm.runInNewContext(timing + '\n' + functions, ctx);
  return ctx;
}

test('jumping to a timed intro releases the seek and clears both previous lines once', () => {
  const c = fixture();
  let warms = 0;
  c.clearStageLyrics = () => Object.assign(c.stageLyrics, {current: null, outgoing: [], currentText: ''});
  c.scheduleStageLyricPrewarmForIndex = idx => { assert.equal(idx, 0); warms++; };
  c.enterTimedLyricIntro();
  c.enterTimedLyricIntro();
  assert.equal(warms, 1);
  assert.equal(c.stageLyrics.seekPending, false);
  assert.equal(c.stageLyricProgressSeekVisualReady(9.999), true);
  assert.equal(c.stageLyricProgressSeekVisualReady(10), false);
  assert.equal(c.findStageLyricIndexAtTime(9.999), -1);
  assert.equal(c.findStageLyricIndexAtTime(10), 0);
  assert.equal(c.findStageLyricIndexAtTime(14.999), 0);
  assert.equal(c.findStageLyricIndexAtTime(15), 1);
});

test('preview and prewarming never change the live clock and a short backward seek overrides jitter filtering', () => {
  const c = fixture();
  c.setLyricGlobalDelaySeconds(2, {silent: true});
  assert.equal(c.getAdjustedLyricPlaybackTime(17.2), 15.2);
  assert.equal(c.lyricTimeForPosition(100), 98);
  assert.equal(c.lyricTimeForPosition(2), 0);
  assert.equal(c.lyricPlaybackClockRuntime.lastRaw, 17.2);
  const serial = c.lyricPlaybackClockRuntime.seekSerial;
  c.onPlaybackClockDiscontinuity(16.8, 'seek');
  assert.equal(c.lyricPlaybackClockRuntime.seekSerial, serial + 1);
  assert.equal(c.findStageLyricIndexAtTime(c.getAdjustedLyricPlaybackTime(16.8)), 0);
});

test('rewinding inside one cue respects word intervals, gaps and line-only timing', () => {
  const c = fixture();
  const words = {t: 10, charCount: 2, words: [{t:10, d:1, c0:0, c1:1}, {t:12, d:1, c0:1, c1:2}]};
  assert.equal(c.getLyricLineProgress(words, null, 12.5), 0.75);
  assert.equal(c.getLyricLineProgress(words, null, 11.2), 0.5);
  assert.equal(c.getLyricLineProgress(words, null, 10.5), 0.25);
  assert.equal(c.getLyricLineProgress(...c.lyricsLines, 10), 0);
  assert.equal(c.getLyricLineProgress(...c.lyricsLines, 12.5), 0.5);
});

test('a matching label cannot leave an older pending texture selected after a seek', () => {
  const c = fixture();
  const data = {usesTrack:true, trackPersistent:true, trackTargetLineIndex:0, trackPendingPayload:{trackIndex:1}};
  c.stageLyrics.current.userData = {lyric:data, shownLyricProgress:0.9};
  c.stageLyrics.outgoing = [];
  c.stageLyricPersistentTargetRowsReady = () => true;
  c.clearStageLyricWarmup = () => {};
  c.restoreStageLyricsAtPlaybackClock = (reason, time) => {
    assert.equal(reason, 'seek');
    assert.equal(time, 15.1);
    assert.equal(data.trackPendingPayload, null);
    assert.notEqual(c.stageLyrics.currentIdx, 1);
    c.stageLyrics.current.userData.targetLyricProgress = 0.1;
    return true;
  };
  c.alignStageLyricsAfterSeek(1, 15.1);
  assert.equal(c.stageLyrics.current.userData.shownLyricProgress, 0.1);
  assert.equal(c.stageLyrics.seekPending, false);
});
