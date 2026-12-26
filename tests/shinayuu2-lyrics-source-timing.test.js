'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const sync = require('../public/lyrics-sync');
const parser = new vm.Script(fs.readFileSync(path.join(__dirname,
  '../public/js/modules/06-lyrics/00-lyrics-fetch-parse.js'), 'utf8'));

// Synthetic provider payloads. Exercise the renderer without network or media.
function player() {
  const writes = [];
  const song = { provider: 'spotify', id: 'a', name: 'Fixture', duration: 180 };
  const ctx = vm.createContext({
    ShinaYuuLyricsSync: sync, appLanguage: 'vi', trackSwitchToken: 8,
    document: { getElementById: () => null }, shinayuuStageTextMode: 'lyrics',
    desktopWindow: { writeLyricCache: async (key, data) => { writes.push({ key, data }); } },
    cloneLyricLines: structuredClone, normalizeStageLyricText: text => String(text || '').trim(),
    originalLyricsState: { lines: [], timingSource: 'pending', translationLines: [] },
    lyricsTimingSource: 'pending', lyricsTranslationLines: [],
    currentLyricSong: () => song, getPlaybackDurationSeconds: () => 180,
    songProviderKey: item => item.provider, playbackDurationFromSong: item => item.duration,
    setOriginalLyricsState(lines, hasNativeKaraoke, timingSource, translationLines) {
      ctx.originalLyricsState = { lines, hasNativeKaraoke, timingSource, translationLines };
    },
    startupAutoplayPreference: false, restoredLastPlaybackSnapshot: null, pendingPlaybackResumeAt: 0,
    applyPreferredLyricsForCurrent() {}, setTimeout, clearTimeout
  });
  ctx.window = ctx;
  parser.runInContext(ctx);
  return { ctx, song, writes };
}
const yrc = '[1300,900](1300,450,0)A(1750,450,0)B';
const lyric = '[00:01.00]A\n[00:06.00]B';

test('Foreign word timing needs the correct recording and a compatible duration', () => {
  const { ctx, song } = player();
  const state = ctx.parseLyricResponseToOriginalState(song, {
    source: 'qq-word-timed', yrc, tlyric: lyric, match: { score: 95, duration: 215 }
  });
  assert.equal(state.syncProfile.exact, false);
  assert.equal(state.usableLyric, false);
  assert.equal(state.translationLines.length, 0);
  assert.equal(state.hasNativeKaraoke, false);
  assert.equal(state.lines[0].fallback, true);
  assert.equal(ctx.parseLyricResponseToOriginalState(song, {
    source: 'qq-word-timed', yrc, timingSafe: false, match: { duration: 180 }
  }).usableLyric, false);
});

test('Calibrated word timings are not stretched a second time', () => {
  const { ctx, song } = player();
  const payload = { source: 'netease-word-timed', yrc, match: { score: 96, duration: 177 } };
  const raw = ctx.parseLyricResponseToOriginalState(song, payload);
  assert.equal(raw.syncProfile.rate, 180 / 177);
  const calibrated = ctx.parseLyricResponseToOriginalState(song, {
    ...payload, timingCalibration: { applied: true, sourceDuration: 177, targetDuration: 180 }
  });
  assert.equal(calibrated.syncProfile.rate, 1);
  assert.equal(calibrated.syncProfile.exact, false);
  assert.equal(calibrated.lines[0].words[1].t, 1.75);
});

test('MV requires the selected video clock, even for an album of identical length', () => {
  const { ctx, song } = player();
  Object.assign(song, { provider: 'youtube-video', youtubeId: 'video-1', mid: 'legacy' });
  const url = new URL(ctx.lyricEndpointForSong(song), 'https://offline.invalid/');
  assert.equal(url.searchParams.get('mid'), 'video-1');
  const foreign = { source: 'qq-line-timed', lyric, match: { score: 99, duration: 180 } };
  for (const result of [
    foreign, { ...foreign, alignment: { status: 'processing' } },
    { ...foreign, alignment: { status: 'ready' }, exactVideoTiming: false },
    { ...foreign, videoId: 'video-2', exactVideoTiming: true }
  ]) assert.equal(ctx.parseLyricResponseToOriginalState(song, result).usableLyric, false);
  for (const result of [{ exactVideoTiming: true }, { alignment: { status: 'ready' } }]) {
    const state = ctx.parseLyricResponseToOriginalState(song,
      { ...result, videoId: 'video-1', lyric, match: { score: 100, duration: 178 } });
    assert.equal(state.usableLyric, true);
    assert.equal(state.syncProfile.rate, 1);
    assert.equal(state.syncProfile.exact, true);
  }
});

test('No arbitrary timeline is generated for unsynchronized text; authored local LRC remains intact', () => {
  const { ctx, song } = player();
  const raw = ctx.parseLyricResponseToOriginalState(song, { source: 'spotify-native-unsynced', plainLyric: 'A\nB' });
  assert.equal(raw.plainText, 'A\nB');
  assert.equal(raw.usableLyric, false);
  assert.equal(raw.syncProfile.exact, false);
  const local = ctx.parseLyricResponseToOriginalState({ provider: 'local' }, { lyric: '[offset:250]\n' + lyric });
  assert.equal(local.lines[0].t, 1.25);
  assert.equal(local.usableLyric, true);
});

test('Prefetch measures the candidate rather than the current audio clock', () => {
  const { ctx } = player();
  const next = { id: 'b', provider: 'spotify', durationMs: 217000 };
  const state = ctx.parseLyricResponseToOriginalState(next, { source: 'qq-line-timed', lyric, match: { duration: 217 } });
  assert.equal(state.syncProfile.targetDuration, 217);
  assert.equal(state.usableLyric, true);
});

test('Disk cache distinguishes selected video, language and duration', () => {
  const { ctx, song } = player();
  Object.assign(song, { provider: 'youtube-video', videoId: 'mv-1' });
  const base = ctx.persistentLyricCacheKey(song);
  assert.notEqual(ctx.persistentLyricCacheKey({ ...song, videoId: 'mv-2' }), base);
  assert.notEqual(ctx.persistentLyricCacheKey({ ...song, duration: 200 }), base);
  ctx.appLanguage = 'en';
  assert.notEqual(ctx.persistentLyricCacheKey(song), base);
});

test('Slower stale requests cannot write the SDK-relinked Spotify response under a new key', async () => {
  const { ctx, writes, song } = player();
  const pending = [];
  ctx.apiJson = () => new Promise(resolve => pending.push(resolve));
  const first = ctx.fetchLyric(song, 8);
  song.currentTrackId = 'relinked-id';
  const latest = ctx.fetchLyric(song, 8, 0, { forceNetwork: true });
  pending[1]({ source: 'spotify-native', lyric });
  await latest;
  pending[0]({ source: 'spotify-native', lyric: '[00:03.00]C\n[00:11.00]D' });
  await first;
  assert.equal(ctx.originalLyricsState.lines[0].text, 'A');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].key, ctx.persistentLyricCacheKey(song));
});

test('Earlier requests for the same ID cannot replace a newer equal-quality result', async () => {
  const { ctx, writes, song } = player();
  const pending = [];
  ctx.apiJson = () => new Promise(resolve => pending.push(resolve));
  const first = ctx.fetchLyric(song, 8);
  const second = ctx.fetchLyric(song, 8);
  pending[1]({ source: 'spotify-native', lyric });
  await second;
  pending[0]({ source: 'spotify-native', lyric: '[00:00.00]C\n[00:01.00]D' });
  await first;
  assert.equal(ctx.originalLyricsState.lines[0].text, 'A');
  assert.equal(writes.length, 1);
});

test('Imported words and late empty responses cannot demote exact native timing in memory or on disk', () => {
  const { ctx, writes, song } = player();
  song.yrc = yrc;
  ctx.applyFetchedLyricResponse(song, 8, { source: 'spotify-native', lyric });
  ctx.applyFetchedLyricResponse(song, 8, { source: 'qq-word-timed', yrc, match: { score: 98, duration: 180 } });
  ctx.applyFetchedLyricResponse(song, 8, { source: 'spotify-native-unsynced', plainLyric: 'A' });
  assert.equal(ctx.originalLyricsState.timingSource, 'lrc-line');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data.lyric, lyric);
});

test('Native Spotify syllables must match the complete line and the absolute clock', () => {
  const { ctx, song } = player();
  const row = { words: 'AB', startTimeMs: 1012, endTimeMs: 2123, syllables: [
    { text: 'A', startTimeMs: 1012, endTimeMs: 1412 },
    { text: 'B', startTimeMs: 1412, endTimeMs: 2123 }
  ] };
  const response = { source: 'spotify-native', lyric: '[00:01.012]AB\n[00:03.000]C',
    spotifyLyrics: { timed: true, lines: [row] } };
  const state = ctx.parseLyricResponseToOriginalState(song, response);
  assert.equal(state.lines[0].duration, 1.111);
  assert.equal(state.lines[0].words[1].t, 1.412);
  assert.equal(state.lines[0].words[1].d, 0.711);
  assert.equal(state.syncProfile.exact, true);
  row.syllables[0].startTimeMs = 0;
  assert.equal(ctx.parseLyricResponseToOriginalState(song, response).hasNativeKaraoke, false);
  row.syllables[0] = { text: 'X', startTimeMs: 1012, endTimeMs: 1412 };
  assert.equal(ctx.parseLyricResponseToOriginalState(song, response).hasNativeKaraoke, false);
});

test('YouTube Music shelf timing belongs to the selected video ID', () => {
  const { ctx } = player();
  const song = { provider: 'youtube', id: 'track-1', duration: 180 };
  const payload = { source: 'youtube-music-native', videoId: song.id, exactVideoTiming: true, lyric };
  assert.equal(ctx.parseLyricResponseToOriginalState(song, payload).syncProfile.exact, true);
  payload.videoId = 'track-2';
  assert.equal(ctx.parseLyricResponseToOriginalState(song, payload).usableLyric, false);
});

test('Replaced queue objects invalidate the former in-flight Spotify request', async () => {
  const { ctx, song, writes } = player();
  let finish;
  ctx.apiJson = () => new Promise(resolve => { finish = resolve; });
  const pending = ctx.fetchLyric(song, 8);
  ctx.currentLyricSong = () => ({ ...song, currentTrackId: 'other-id' });
  finish({ source: 'spotify-native', lyric });
  assert.equal(await pending, null);
  assert.equal(writes.length, 0);
});
