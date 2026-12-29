'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
const player = read('spotify-direct-player.js');
const autoplay = read('js/modules/05-playback/09-queue-snapshot-autoplay.js');
const song = {provider:'spotify', spotifyId:'ABCDEFGHIJKLMNOPQRSTUV', duration:180000};
const uri = 'spotify:track:' + song.spotifyId;
const playing = {paused:false, position:12345, track:{uri}};

// Exercise the player's own start, retry and polling code without a DOM, real
// Spotify session, timers or network requests.
function fixture() {
  const commands = [];
  const timers = [];
  const state = {ownershipSerial:0, sdkPlayer:{getCurrentState:async () => playing}};
  const ctx = {
    spotifyDirectState:state, trackSwitchToken:1, activePlaybackSelectionIntentSerial:1,
    document:{body:{classList:{add(){}}}}, console:{info(){}, warn(){}},
    setTimeout:fn => timers.push(fn), spotifyDelay:async () => {},
    postJson:async (url, body) => commands.push({url, body}),
    spotifyRealtimeAudio:{}, stopSpotifyRealtimeCapture(){}, clearSpotifyRuntimeFailureRecovery(){},
    setSpotifyExpectedPlaying:value => { state.expectedPlaying = value; },
    monotonicNowMs:() => 1, activateSpotifyAudioFromGesture(){}, awaitCuefieldSpotifyStopBarrier:async () => true,
    targetSpotifyVolume:() => 1, usesRemoteSpotifyHost:() => false,
    spotifySdkCurrentTrack:snapshot => snapshot.track,
    spotifySdkTrackMatch:(track, target) => ({matched:track.uri === target, actualUri:track.uri}),
    syncSpotifySdkSongMetadata(){}, updateSpotifyState:patch => Object.assign(state, patch),
    startSpotifyPolling(){}, resetSpotifyVisualCursor(){}, resetSpotifyRealtimeDetector(){}, audio:null,
  };
  ctx.window = ctx;
  const functions = [
    'spotifyNestedTrack', 'isSpotifySong', 'spotifyTrackIdFromUri', 'selectedSpotifyTrackId',
    'exactSpotifyTrackUri', 'spotifyPlaybackIntentSerial', 'spotifyPlaybackIntentActive',
    'consumeSpotifyRestoreStateForSelection', 'waitForSdkPlayback', 'playSpotifyUriExactly', 'startSpotifyTrack',
  ].map(name => player.match(new RegExp('^  (?:async )?function ' + name + '\\([^]*?^  }', 'm'))[0]);
  vm.runInNewContext(functions.join('\n') + '\n' + autoplay, ctx);
  function start(opts = {}) {
    const options = {playbackIntentSerial:1, spotifyPrepared:{device:{id:'mock-sdk',mode:'sdk'}}, ...opts};
    ctx.consumeSpotifyRestoreStateForSelection(song, options);
    return ctx.startSpotifyTrack(song, {}, options, 1);
  }
  return {ctx, state, commands, timers, start};
}

test('Spotify consumes the matching saved position once and startup detects live SDK playback', async () => {
  const {ctx, commands, start} = fixture();
  ctx.pendingPlaybackResumeAt = 12.345;
  ctx.restoredLastPlaybackSnapshot = {current:{provider:'spotify', spotifyUri:uri}};
  assert.equal(await start(), true);
  assert.equal(commands[0].body.positionMs, 12345);
  assert.equal(ctx.isStartupAutoplayPlaying(), true);
  assert.equal(ctx.pendingPlaybackResumeAt, 0);
  assert.equal(ctx.restoredLastPlaybackSnapshot, null);
  assert.equal(await start(), true);
  assert.equal(commands[1].body.positionMs, 0);
});

test('Spotify respects explicit offsets and never restores another track or a repeat', async () => {
  for (const [current, opts, expected] of [
    [song, {resumeAt:0}, 0], [song, {resumeAt:7}, 7000], [song, {autoRepeat:true}, 0],
    [{provider:'spotify', spotifyId:'ZYXWVUTSRQPONMLKJIHGFE'}, {}, 0],
    [{provider:'youtube', id:song.spotifyId}, {}, 0],
  ]) {
    const {ctx, commands, start} = fixture();
    ctx.pendingPlaybackResumeAt = 12;
    ctx.restoredLastPlaybackSnapshot = {current};
    await start(opts);
    assert.equal(commands[0].body.positionMs, expected);
  }
});

test('a superseding intent during retry backoff prevents stale transfer and replay', async () => {
  const {ctx, commands, start} = fixture();
  ctx.postJson = async url => { commands.push(url); throw new Error('start failed'); };
  ctx.spotifyDelay = async () => { ctx.activePlaybackSelectionIntentSerial++; };
  assert.equal(await start(), false);
  assert.deepEqual(commands, ['/api/spotify/player/play']);
});

test('a provider switch during retry transfer prevents the next play', async () => {
  const {ctx, state, commands, start} = fixture();
  ctx.postJson = async url => {
    commands.push(url);
    if (commands.length === 1) throw new Error('start failed');
    state.ownershipSerial++;
  };
  assert.equal(await start(), false);
  assert.deepEqual(commands, ['/api/spotify/player/play', '/api/spotify/player/transfer']);
});

test('a stale paused SDK snapshot never resumes or updates the replacement track', async () => {
  const {ctx, state, start} = fixture();
  let resumes = 0;
  state.sdkPlayer.resume = async () => { resumes++; };
  state.sdkPlayer.getCurrentState = async () => {
    ctx.trackSwitchToken++;
    return {...playing, paused:true};
  };
  assert.equal(await start(), false);
  assert.equal(resumes, 0);
  assert.equal(state.active, false);
});

test('an active owner can retry, but the delayed third-attempt resume stops after a switch', async () => {
  const {ctx, state, commands, timers, start} = fixture();
  let resumes = 0;
  state.sdkPlayer.resume = async () => { resumes++; };
  ctx.postJson = async (url, body) => {
    commands.push(body.reason || 'transfer');
    if (commands.length === 1 || commands.length === 3) throw new Error('device unavailable');
  };
  assert.equal(await start(), true);
  assert.deepEqual(commands, ['exact-start', 'transfer', 'exact-retry-2', 'transfer', 'exact-retry-3']);
  assert.equal(timers.length, 1);
  ctx.activePlaybackSelectionIntentSerial++;
  timers[0]();
  assert.equal(resumes, 0);
});
