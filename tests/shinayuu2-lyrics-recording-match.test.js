'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createBroker, recordingIdentityMatches, validLyricTimeline, durationCompatibility, normalizeQrcToYrc
} = require('../desktop/cross-provider-lyrics');

// Synthetic names and cues only. No provider connections or audio.
const target = { track: 'Góc thử 13', artist: 'Nhóm 42', duration: 120 };
const candidate = { name: target.track, artist: target.artist, id: 'fixture', duration: 120 };
const timed = '[00:03.00]token-a\n[00:09.50]token-b';
const words = '[3000,1000](3000,400,0)α(3400,600,0)β\n[9500,500](9500,500,0)γ';
const fast = { playbackProvider: 'spotify', providers: ['qq'] };

function fixture(rows, lyrics = () => ({ lyric: timed })) {
  const requests = [];
  const searches = [];
  const adapter = {
    async search(query) { searches.push(query); return typeof rows === 'function' ? rows(query) : rows; },
    async lyrics(row) { requests.push(row.id); return lyrics(row); }
  };
  const broker = createBroker({
    qqAdapter: adapter, neteaseAdapter: adapter, kugouAdapter: adapter, qishuiAdapter: adapter
  });
  return { broker, requests, searches };
}

test('recording identity preserves script, artist credits and version labels', () => {
  const match = (name, artist = candidate.artist) => recordingIdentityMatches({ name, artist }, target);
  assert(match('Nhóm 42 – Góc thử 13 (Official Music Video)'.normalize('NFD'), 'Nhóm 42 - Topic'));
  assert(recordingIdentityMatches({ name: '試験－星空【Official MV】', artist: '試験' }, { track: '星空', artist: '試験' }));
  assert(recordingIdentityMatches({ name: 'अनुक्रम', artist: 'नमूना / 甲' }, { track: 'अनुक्रम (feat. 甲)', artist: 'नमूना' }));
  assert(!match('Góc thử 130'));
  assert(!match(candidate.name, 'Nhóm 43'));
  assert(!match(candidate.name, ''));
  for (const version of ['Live', '现场版', '翻唱', 'remix', 'radio edit', 'sped up', 'cover', 'Acoustic', 'feat. B Remix']) {
    assert(!match(candidate.name+' ('+version+')'), version);
    assert(!recordingIdentityMatches(candidate, { ...target, track: target.track+' ('+version+')' }), version);
  }
  assert(!recordingIdentityMatches({ ...candidate, artist: 'Nhóm 42 / A' }, { ...target, artist: 'Nhóm 42 & B' }));
  assert(!recordingIdentityMatches({ ...candidate, isrc: 'AA-AA0-25-00001' }, { ...target, isrc: 'AAAA02500002' }));
});

test('only metadata-compatible editions reach any provider lyric lookup', async () => {
  for (const provider of ['qq','netease','kugou','qishui']) {
    const { broker, requests } = fixture([
      { ...candidate, id: 'other', artist: 'Nhóm 43', hasWordTiming: true },
      { ...candidate, id: 'version', name: candidate.name+' (Live)' },
      { ...candidate, id: 'duration', duration: 125 },
      { ...candidate, id: 'wrong-isrc', isrc: 'AAAA02500002' },
      { ...candidate, duration: 120000 }
    ]);
    const result = await broker.find({ ...target, isrc: 'AAAA02500001' }, { ...fast, providers: [provider] });
    assert.deepEqual(requests, ['fixture']);
    assert.equal(result.timingSafe, true);
    assert.equal(result.lyricTextProvider, provider);
    assert.equal(result.lyric, timed);
  }
  assert(durationCompatibility(120000, 122).compatible);
  assert(!durationCompatibility(120, 122.01).compatible);
  assert(!durationCompatibility(12, 12.5).compatible);
});

test('a missing duration gives text only and never leaks auxiliary timestamps', async () => {
  const {broker} = fixture([{...candidate, duration:0, hasWordTiming:true}], () => ({
    lyric:timed, yrc:words, qrc:words, ytlrc:words, tlyric:timed, romalrc:timed, yromalrc:words
  }));
  const result = await broker.find(target, fast);
  assert.equal(result.timingSafe,false);
  assert.equal(result.exactTrackMatch,false);
  assert.equal(result.plainLyric,'token-a\ntoken-b');
  for(const key of ['lyric','yrc','qrc','tlyric','ytlrc','romalrc','yromalrc','timingProvider']) assert.equal(result[key],'',key);
});

test('invalid cue order, range, duration and collapsed timestamps cannot pass as synchronized', () => {
  assert(validLyricTimeline(timed,120));
  assert(validLyricTimeline(words,120,true));
  for(const bad of [
    '[00:01][00:89]A\n[00:03]B', '[00:00]♪\n[00:01]♫',
    '[00:01]A', '[00:00]A\n[00:00]B', '[00:02]A\n[00:01]B',
    '[00:01]A\n[00:62]B', '[00:01]A\n[02:01]B', '[00:02]\n[00:04]'
  ]) assert(!validLyricTimeline(bad,120), bad);
  for(const bad of [
    words.replace('(3400,600,0)','(3400,0,0)'),
    words.replace('(3400,600,0)','(5300,600,0)'),
    words.replace('(3000,400,0)','(3500,400,0)'),
    words.replace('[9500,500]','[9500,150000]')
  ]) assert(!validLyricTimeline(bad,120,true), bad);
});

test('malformed karaoke falls back to valid line cues and never overrides another timed edition', async () => {
  const {broker, requests} = fixture([{...candidate,id:'bad'},candidate], row => ({
    lyric:row.id==='bad' ? '[00:00]A\n[00:00]B' : timed,
    tlyric: '[00:09]Zulu\n[00:02]Alpha',
    yrc:words.replace('[9500,500]','[185000,100]')
  }));
  const result = await broker.find(target, fast);
  assert.deepEqual(requests,['bad','fixture']);
  assert.equal(result.lyric,timed);
  assert.equal(result.yrc,'');
  assert.equal(result.tlyric,'');
  assert.equal(result.timingProvider,'qq-line');
});

test('QQ suffix timestamps map to the words that precede them, including the first token', async () => {
  const qrc='[3000,1000]α(3000,400)β(3400,600)\n[9500,500]γ(9500,500)';
  assert.equal(normalizeQrcToYrc(qrc),words);
  const {broker} = fixture([candidate],()=>({qrc}));
  const result=await broker.find(target,fast);
  assert.equal(result.yrc,words);
  assert.equal(result.timingProvider,'qq-word');
});

test('audio and music video never share evaluated timing or in-flight work', async () => {
  const {broker,requests}=fixture([candidate],()=>({lyric:timed,yrc:words,tlyric:timed}));
  const ctx={playbackProvider:'youtube',providers:['netease']};
  const [audio,video]=await Promise.all(['music','video'].map(youtubeSourceType=>broker.find(target,{...ctx,youtubeSourceType})));
  assert.equal(requests.length,2);
  assert.equal(audio.yrc,words);
  assert(!video.timingSafe);
  assert.equal(video.yrc,'');
  assert.equal(video.tlyric,'');
  assert.equal(video.plainLyric,'token-a\ntoken-b');
  assert((await broker.find(target,{...ctx,youtubeSourceType:'video'})).cacheHit);
});

test('fast mode retries exact title and artist if the ISRC search is empty', async () => {
  const {broker,searches}=fixture(query=>query==='AAAA02500001'?[]:[candidate]);
  const result=await broker.find({...target,isrc:'AAAA02500001'},fast);
  assert.deepEqual(searches,['AAAA02500001',target.track+' '+target.artist]);
  assert(result.timingSafe);
});
