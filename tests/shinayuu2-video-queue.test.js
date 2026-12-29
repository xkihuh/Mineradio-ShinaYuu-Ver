'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const playback = path.resolve(__dirname, '../public/js/modules/05-playback');
const search = fs.readFileSync(path.join(playback, '07-search.js'), 'utf8');
const queue = fs.readFileSync(path.join(playback, '09-queue-snapshot-autoplay.js'), 'utf8');
const renderer = vm.createContext({});
vm.runInContext(search.slice(search.indexOf('function songProviderKey('), search.indexOf('function songSourceTagHtml(')), renderer);
vm.runInContext(queue, renderer);

// Both search catalogs use the legacy qq provider, even for the same video ID.
const id = 'testvideo01';
const video = { provider: 'qq', source: 'qq', type: 'qq', realProvider: 'youtube',
  id, youtubeId: id, videoId: id, youtubeSourceType: 'video', youtubeSurface: 'video' };
const music = { ...video, youtubeSourceType: 'music', youtubeSurface: 'music' };

function assertSources(mv, song, switched) {
  assert.equal(renderer.queueItemKey(mv), 'youtube-video:' + id);
  assert.equal(renderer.queueItemKey(song), 'youtube-music:' + id);
  assert.equal(renderer.songProviderKey(switched), 'youtube-video');
  assert.equal(mv.youtubeSourceType, 'video');
  assert.equal(song.youtubeSourceType, 'music');
  assert.equal(mv.youtubeSurface, 'video');
  assert.equal(mv.videoId, id);
  assert.equal(mv.youtubeId, id);
}

test('Queue snapshots keep YouTube Video and Music distinct across a restart', () => {
  const [mv, song, switched] = JSON.parse(JSON.stringify([
    video, music, { provider: 'qq', id, sourceType: 'video' }
  ].map(renderer.playbackRestoreSongSnapshot)));
  assertSources(mv, song, switched);
});

test('Saved playlists and liked songs retain the chosen YouTube source after reloading', async t => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'shinayuu-video-queue-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const file = require.resolve('../app-playlists');
  const script = new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
  function openStore() {
    const module = { exports: {} };
    script.runInNewContext({ module, require, __dirname: path.dirname(file), process: { env: { SHINAYUU_DATA_DIR: dir } } });
    return module.exports;
  }
  const store = openStore();
  const playlist = await store.create('Mixed sources');
  await store.addSong(playlist.id, video);
  await store.addSong(playlist.id, { provider: 'qq', id: 'legacyrow01' });
  await store.setLiked(music, true);
  await store.setLiked({ provider: 'qq', id: 'switched001', sourceType: 'video' }, true);

  const reopened = openStore();
  const [mv, legacy] = (await reopened.get(playlist.id)).tracks;
  const [switched, song] = (await reopened.get(reopened.APP_LIKED_PLAYLIST_ID)).tracks;
  assertSources(mv, song, switched);
  assert.equal(renderer.songProviderKey(legacy), 'youtube');
});
