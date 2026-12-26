'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('R8 Discord opens the dedicated Liquid Glass panel before IPC state resolution', () => {
  const ui = read('public/js/shinayuu-v2-native.js');
  const html = read('public/index.html');
  assert.match(ui, /openModal\(t\('discord'\), '', body, 'discord'\)/);
  assert.match(ui, /window\.openShinaYuuDiscordLiquidSettings = openDiscordSettings/);
  assert.match(ui, /addEventListener\('click', function \(event\) \{[\s\S]{0,500}discord-open-settings/);
  assert.doesNotMatch(html, /id="discord-open-settings"[^>]*onclick=/);
});

function lyricProviders(overrides = {}) {
  const source = read('music-providers.js');
  const functions = ['lyricsFor', 'hasVerifiedCues', 'normalizeYouTubeMusicLyricsShelf',
    'spotifyLyricsTimestamp', 'normalizeYouTubeMusicLyricsText', 'recordingFits',
    'plainLyricForExactVideoAlignment', 'lyricMetadataProvider'];
  const script = functions.map(name =>
    source.match(new RegExp('^(?:async )?function ' + name + '[(][^]*?^}', 'm'))[0]).join('\n');
  const empty = async () => null;
  return require('node:vm').runInNewContext(script + '\n({lyricsFor, normalizeYouTubeMusicLyricsShelf})', {
    crossProviderLyrics: require('../desktop/cross-provider-lyrics'),
    songMetadata: () => ({ name: 'Test', artist: 'Artist', duration: 180000 }),
    providerConfig: () => ({}), UA: '', URLSearchParams, console,
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
    spotifyMetadataForLyrics: async () => ({ name: 'Test', artist: 'Artist', duration: 180000 }),
    youtubeMusicNativeLyrics: empty, spotifyNativeLyrics: empty, spotifyFastLrclibLyrics: empty,
    crossProviderLyricsFor: empty, youtubeInfoViaYtDlp: empty, youtubeCaptionService: { fetchForVideo: empty },
    youtubeForcedAlignmentService: { request: async () => ({ status: 'failed' }) },
    prepareYouTubeEngine: empty, findNodeRuntime: empty, youtubeMusicReferenceLyrics: empty,
    safeFetchLrclibJson: empty, lyricTitleVariants: () => [], lyricArtistVariants: () => [],
    ...overrides,
  });
}

const timed = { lyric: '[00:03.00]a\n[00:24.00]b', plainLyric: 'a\nb', timingSafe: true };

test('Spotify prefers its own timed lines, then a verified catalog over unsynced text', async () => {
  for (const synced of [true, false]) {
    const { lyricsFor } = lyricProviders({
      spotifyNativeLyrics: async () => synced ? { ...timed, source: 'spotify' } : { plainLyric: 'a\nb' },
      crossProviderLyricsFor: async () => ({ ...timed, source: 'qq' }),
    });
    const result = await lyricsFor('sp', 'spotify');
    assert.equal(result.source, synced ? 'spotify' : 'qq');
    assert.equal(result.lyric, timed.lyric);
  }
});

test('YouTube Music reads explicit millisecond cues only for the selected recording', async () => {
  const { normalizeYouTubeMusicLyricsShelf: parse, lyricsFor } = lyricProviders({
    youtubeMusicNativeLyrics: async id => parse({ lines: [
      { cueRange: { startTimeMilliseconds: '3100' }, lyricLine: { runs: [{ text: 'a' }] } },
      { startTimeMs: 24000, words: 'b' },
    ] }, id),
  });
  const result = await lyricsFor('song', 'youtube');
  assert.equal(result.lyric, '[00:03.100]a\n[00:24.000]b');
  assert.equal(result.exactVideoTiming, true);
  assert.equal(parse({ lines: [{ text: 'a' }, { text: 'b' }] }, 'song').lyric, '');
});

test('Exact MV captions can contain line cues and do not wait for the music catalogs', async () => {
  const yrc = '[12000,1000]a\n[34000,1000]b';
  const { lyricsFor } = lyricProviders({
    crossProviderLyricsFor: () => new Promise(() => {}),
    youtubeCaptionService: { fetchForVideo: async () => ({ yrc, exactVideoTiming: true, caption: { wordSynced: false } }) },
  });
  const result = await lyricsFor('mv', 'youtube', { sourceType: 'video' });
  assert.equal(result.yrc, yrc);
  assert.equal(result.exactVideoTiming, true);
});

test('An MV with an unmatched intro never inherits QQ or LRCLIB timestamps', async () => {
  const { lyricsFor } = lyricProviders({
    crossProviderLyricsFor: async () => ({ ...timed, source: 'qq' }),
    safeFetchLrclibJson: async () => ({ trackName: 'Test', artistName: 'Artist', duration: 180, syncedLyrics: timed.lyric }),
    lyricSync: { durationCompatibility: () => ({ compatible: true }) }, scoreLyricCandidate: () => 100,
  });
  const result = await lyricsFor('mv', 'youtube', { sourceType: 'video' });
  assert.equal(result.lyric, '');
  assert.equal(result.plainLyric, timed.plainLyric);
  assert.equal(result.exactVideoTiming, false);
});

test('R8 cache, sync and aligner files keep the 2.1.10 payloads', () => {
  const expected = {
    'desktop/lyric-cache.js': '0b2ccbf660d6b9faed0f0875e9329d47b8a03d27ab91ca84b4b6b91c9eb0dfd4',
    'public/lyrics-sync.js': '84b0f4653fa8fa09a10b46ed0ada818a77d290582e474b75a83451c4f3346f1b',
    'youtube-forced-aligner.js': 'f503dd4ad55ef5b438b871de0b7e02404d0c9b001e15a9dc205f246849ded1f5',
  };
  for (const [rel, hash] of Object.entries(expected)) {
    const data = fs.readFileSync(path.join(root, rel));
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'), hash, rel);
  }
});

test('R8 update endpoint exposes a remote-older diagnostic without breaking updateAvailable', () => {
  const server = read('server.js');
  assert.match(server, /remoteOlderThanCurrent/);
  assert.match(server, /versionComparison > 0/);
});

test('YouTube caption cache respects language priority when the same MV is replayed', async () => {
  let calls = 0;
  const provider = require('../youtube-caption-provider').createProvider({
    getInfo: async () => { calls++; return {}; },
  });
  for (const languages of [['vi'], ['en'], ['vi']]) {
    await provider.fetchForVideo('video', { languages });
  }
  assert.equal(calls, 2);
});
