// Playlist queue loader for YouTube Music and Spotify.
function playlistQueueSource(id) {
  var raw = String(id || '');
  if (raw.indexOf('app:') === 0) return { provider: 'app', id: raw.slice(4), requestId: raw };
  if (/^spotify:playlist:[A-Za-z0-9]+$/.test(raw)) raw = 'spotify:' + raw.slice(17);
  if (raw.indexOf('spotify:') === 0) return { provider: 'spotify', id: raw.slice(8), requestId: raw };
  if (raw.indexOf('netease:') === 0) return { provider: 'spotify', id: raw.slice(8), requestId: 'spotify:' + raw.slice(8) };
  if (raw.indexOf('youtube:') === 0) return { provider: 'youtube', id: raw.slice(8), requestId: raw };
  if (raw.indexOf('qq:') === 0) return { provider: 'youtube', id: raw.slice(3), requestId: 'youtube:' + raw.slice(3) };
  return { provider: 'youtube', id: raw, requestId: 'youtube:' + raw };
}
function playlistQueuePageSize(provider, initial) {
  if (provider === 'app') return initial ? 100 : 100;
  if (provider === 'spotify') return initial ? 50 : 50;
  return initial ? PLAYLIST_QUEUE_INITIAL_BATCH_SIZE : PLAYLIST_QUEUE_BACKGROUND_BATCH_SIZE;
}
function playlistQueuePageUrl(source, offset, limit) {
  return playlistTracksEndpoint(source.provider, source.id, { offset: Math.max(0, offset || 0), limit: Math.max(1, limit || PLAYLIST_QUEUE_INITIAL_BATCH_SIZE) });
}
// A Spotify page may contain only local files, removed songs or episodes.
// Only the provider's cursor counts these slots. Keep walking until there
// is something to play or the provider reaches the end of the playlist.
function playablePlaylistRows(provider, rows) {
  return provider === 'spotify' ? rows.filter(function (track) { return track && track.playable !== false; }) : rows;
}
async function fetchPlaylistTrackPage(source, offset, limit, current, options, showUnavailable) {
  options = options || { timeoutMs: 16000 };
  var deadline = Date.now() + (options.timeoutMs || 16000);
  for (;;) {
    if (!current()) return null;
    var remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('PLAYLIST_PAGE_TIMEOUT');
    var result = await apiJson(playlistQueuePageUrl(source, offset, limit),
      options.signal ? options : {timeoutMs:remaining});
    if (!current()) return null;
    if (source.provider !== 'spotify' || !result || result.error || !result.hasMore) return result;
    var next = Number(result.nextOffset);
    if (!Number.isSafeInteger(next) || next <= offset) throw new Error('PLAYLIST_CURSOR_INVALID');
    if (result.tracks && (showUnavailable ? result.tracks.length : playablePlaylistRows(source.provider, result.tracks).length)) return result;
    offset = next;
  }
}
function cancelPlaylistQueueHydration(reason) {
  var previous = queueHydrationState;
  if (previous && previous.timer) clearTimeout(previous.timer);
  if (previous) {
    previous.token += 1;
    previous.active = false;
    previous.loading = false;
    previous.promise = null;
    previous.timer = 0;
    previous.pausedForBuffer = false;
  }
  return reason || '';
}
function playlistQueueHydrationValid(state, token) {
  return !!(state && queueHydrationState === state && state.token === token && state.queueRef === playQueue);
}
function schedulePlaylistQueueHydration(delay, reason) {
  var state = queueHydrationState;
  if (!state || !state.active || state.error || state.queueRef !== playQueue) return false;
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(function () {
    state.timer = 0;
    hydratePlaylistQueueNextPage(reason || 'background');
  }, Math.max(0, Number(delay) || 0));
  return true;
}
async function hydratePlaylistQueueNextPage(reason) {
  var state = queueHydrationState;
  if (!state || !state.active || state.error || state.queueRef !== playQueue) return false;
  if (state.loading && state.promise) return state.promise;
  var token = state.token;
  var source = { provider: state.provider, id: state.sourceId, requestId: state.playlistId };
  var offset = Math.max(0, Number(state.nextOffset) || playQueue.length);
  var limit = playlistQueuePageSize(state.provider, false);
  state.loading = true;
  state.pausedForBuffer = false;
  state.promise = fetchPlaylistTrackPage(source, offset, limit, function () {
    return playlistQueueHydrationValid(state, token);
  }).then(function (r) {
    if (!playlistQueueHydrationValid(state, token)) return false;
    var rawTracks = r && r.tracks || [];
    if (r && r.error && !rawTracks.length) throw new Error(r.message || r.error);
    var pageTracks = playablePlaylistRows(state.provider, rawTracks).map(cloneSong);
    if (state.liked) markSongsLiked(pageTracks, true);
    if (playMode === 'shuffle' && pageTracks.length > 1) shuffleArrayInPlace(pageTracks);
    if (pageTracks.length) Array.prototype.push.apply(playQueue, pageTracks);
    state.loaded = playQueue.length;
    state.total = Math.max(state.total || 0, Number(r && (r.total || (r.playlist && r.playlist.trackCount))) || 0, state.loaded);
    state.nextOffset = Math.max(Number(r && r.nextOffset) || 0, offset + rawTracks.length);
    state.hasMore = !!(r && r.hasMore);
    if (!rawTracks.length || state.nextOffset <= offset) state.hasMore = false;
    state.active = state.hasMore || (state.provider !== 'spotify' && !!state.total && state.nextOffset < state.total);
    state.pausedForBuffer = state.active;
    safeRenderQueuePanel('playlist-queue-hydrate', { animate: false, scrollCurrent: false });
    if (!state.active) {
      state.loading = false;
      state.promise = null;
      state.pausedForBuffer = false;
      safeRenderQueuePanel('playlist-queue-hydrate-complete', { animate: false, scrollCurrent: false });
    }
    return pageTracks.length > 0;
  }).catch(function (e) {
    if (!playlistQueueHydrationValid(state, token)) return false;
    console.warn('[PlaylistQueueHydration]', state.playlistId, reason || '', e);
    state.error = e && e.message || 'PLAYLIST_QUEUE_PAGE_FAILED';
    state.active = false;
    state.pausedForBuffer = false;
    safeRenderQueuePanel('playlist-queue-hydrate-error', { animate: false, scrollCurrent: false });
    return false;
  }).finally(function () {
    if (!playlistQueueHydrationValid(state, token)) return;
    state.loading = false;
    state.promise = null;
  });
  safeRenderQueuePanel('playlist-queue-hydrate-start', { animate: false, scrollCurrent: false });
  return state.promise;
}
function retryPlaylistQueueHydration() {
  var state = queueHydrationState;
  if (!state || state.queueRef !== playQueue) return false;
  state.error = '';
  state.active = state.hasMore || !state.total || state.nextOffset < state.total;
  if (!state.active) return false;
  state.pausedForBuffer = false;
  hydratePlaylistQueueNextPage('retry');
  return true;
}
function ensurePlaylistQueueHydratedAhead(index) {
  var state = queueHydrationState;
  if (!state || state.queueRef !== playQueue || !state.active || state.error) return false;
  if (playQueue.length - Math.max(0, Number(index) || 0) <= PLAYLIST_QUEUE_PLAYBACK_AHEAD_THRESHOLD) {
    state.pausedForBuffer = false;
    return schedulePlaylistQueueHydration(0, 'playback-ahead');
  }
  return false;
}
function requestPlaylistQueueHydrationForBrowse() {
  var state = queueHydrationState;
  if (!state || state.queueRef !== playQueue || !state.active || state.loading || state.error) return false;
  state.pausedForBuffer = false;
  return schedulePlaylistQueueHydration(0, 'queue-browse-tail');
}
async function loadPlaylistIntoQueueById(id, autoplay, title, opts) {
  if (!id) return false;
  opts = opts || {};
  var playlistPlaybackOpts = autoplay
    ? userPlaybackSelectionOptions({ preserveHomeState: !!opts.preserveHomeState })
    : null;
  if (
    playlistPlaybackOpts
    && typeof beginPlaybackSelectionIntent === 'function'
    && !beginPlaybackSelectionIntent(playlistPlaybackOpts, 'playlist-selection')
  ) return false;
  if (!opts.preserveHomeState) {
    homeForcedOpen = false;
    homeSuppressed = false;
    updateEmptyHomeVisibility();
  }
  showLoading();
  var source = playlistQueueSource(id);
  var queueBefore = playQueue;
  function stillSelected() {
    return queueBefore === playQueue && (!playlistPlaybackOpts ||
      typeof playbackSelectionIntentIsActive !== 'function' ||
      playbackSelectionIntentIsActive(playlistPlaybackOpts.playbackIntentSerial));
  }
  var supplied = Array.isArray(opts.seedTracks) ? opts.seedTracks : [];
  var startIndex = Math.max(0, Number(opts.startIndex) || 0);
  if (source.provider === 'spotify' && startIndex) {
    startIndex = playablePlaylistRows(source.provider, supplied.slice(0, startIndex)).length;
  }
  var seedTracks = playablePlaylistRows(source.provider, supplied).map(cloneSong);
  var r;
  try {
    var restricted = source.provider === 'spotify' && opts.playlist && /^(restricted|unavailable)$/.test(opts.playlist.itemAccess);
    if (!seedTracks.length && !restricted && (!supplied.length || opts.hasMore)) {
      r = await fetchPlaylistTrackPage(source, supplied.length ? opts.nextOffset : 0, playlistQueuePageSize(source.provider, true), stillSelected);
      if (!r || !stillSelected()) return false;
      seedTracks = playablePlaylistRows(source.provider, r.tracks || []).map(cloneSong);
    } else {
      r = { playlist: opts.playlist, tracks: seedTracks, total: opts.total, nextOffset: opts.nextOffset, hasMore: opts.hasMore };
    }
    if (!seedTracks.length) {
      if (source.provider === 'spotify' && autoplay && r.playlist &&
          /^(restricted|unavailable)$/.test(r.playlist.itemAccess) && !r.reauthRequired && !r.playlist.requiresReauthorization &&
          typeof window.playSpotifyPlaylistContext === 'function') {
        // A followed playlist may be playable by Spotify Connect even when
        // Spotify does not grant the application access to its item list.
        var context = 'spotify:playlist:' + source.id;
        var result = await window.playSpotifyPlaylistContext(context,
          Object.assign({}, r.playlist, {id:source.id, name:title || r.playlist.name}), playlistPlaybackOpts);
        return !!(result && result.ok);
      }
      showToast(r.message || r.warning || r.error || '歌单为空');
      return false;
    }
    // A failed or stale load must leave the current queue and its cursor intact.
    cancelPlaylistQueueHydration('new-playlist');
    var token = (queueHydrationState && queueHydrationState.token || 0) + 1;
    playQueue = seedTracks;
    var catalogPlaylist = userPlaylists.find(function (pl) {
      return normalizePlaylistProvider(pl && pl.provider) === source.provider && String(pl && pl.id || '') === String(source.id || '');
    });
    var total = Math.max(playQueue.length, Number(r && (r.total || (r.playlist && r.playlist.trackCount))) || Number(opts.total) || Number(catalogPlaylist && catalogPlaylist.trackCount) || 0);
    var nextOffset = Math.max(Number(r && r.nextOffset) || Number(opts.nextOffset) || playQueue.length, playQueue.length);
    var hasMore = !!r.hasMore;
    if (total > nextOffset && (source.provider !== 'spotify' || r.hasMore == null)) hasMore = true;
    var liked = isLikedPlaylistContext(id, title, r && r.playlist);
    if (liked) markSongsLiked(playQueue, true);
    queueHydrationState = {
      token: token,
      active: hasMore,
      loading: false,
      provider: source.provider,
      playlistId: source.requestId,
      sourceId: source.id,
      title: title || (r && r.playlist && r.playlist.name) || '',
      total: total,
      nextOffset: nextOffset,
      hasMore: hasMore,
      loaded: playQueue.length,
      error: '',
      promise: null,
      timer: 0,
      queueRef: playQueue,
      liked: liked,
      warmPagesRemaining: hasMore ? 1 : 0,
      pausedForBuffer: false
    };
    currentIdx = Math.max(0, Math.min(playQueue.length - 1, startIndex));
    safeRenderQueuePanel('playlist-load-first-page', { animate: true, scrollCurrent: true, deferWhenHidden: false });
    safeSwitchPlaylistTab('queue', 'playlist-load-first-page');
    safeShelfRebuild('playlist-load-first-page', true);
    forcePlaybackControlsInteractive();
    hideLoading();
    if (autoplay) {
      try {
        var started = await playQueueAt(currentIdx, playlistPlaybackOpts || userPlaybackSelectionOptions({ preserveHomeState: !!opts.preserveHomeState }));
        if (started === false || queueHydrationState.queueRef !== seedTracks ||
            (playlistPlaybackOpts && typeof playbackSelectionIntentIsActive === 'function' &&
            !playbackSelectionIntentIsActive(playlistPlaybackOpts.playbackIntentSerial))) return false;
      } catch (playErr) {
        console.warn('[PlaylistAutoplay]', id, playErr);
        showToast('歌单已载入，播放启动失败');
        return false;
      }
    }
    forcePlaybackControlsInteractive();
    if (queueHydrationState.active) {
      showToast('已开始播放，后续歌曲会按需流式加入队列');
      if (queueHydrationState.warmPagesRemaining > 0) {
        queueHydrationState.warmPagesRemaining -= 1;
        schedulePlaylistQueueHydration(180, 'initial-warm-page');
      }
    } else {
      showToast('载入: ' + (title || ('歌单 ' + id)));
    }
    return true;
  } catch (e) {
    if (playlistPlaybackOpts && typeof playbackSelectionIntentIsActive === 'function' &&
        !playbackSelectionIntentIsActive(playlistPlaybackOpts.playbackIntentSerial)) return false;
    console.warn('[PlaylistLoadState]', id, e);
    forcePlaybackControlsInteractive();
    if (e && e.spotifyPlaylistMessage) showToast(e.spotifyPlaylistMessage);
    else if (source.provider === 'spotify' && e && e.status === 429) showToast('Spotify đang giới hạn yêu cầu. Vui lòng thử lại sau.');
    else if (e && e.data && e.data.reauthRequired) showToast('Spotify cần cấp lại quyền đọc playlist. Hãy đăng nhập lại Spotify rồi mở lại playlist này.');
    else showToast(playQueue === seedTracks ? '歌单已载入，界面刷新失败' : '歌单首批加载失败');
    return false;
  } finally {
    if (!playlistPlaybackOpts || typeof playbackSelectionIntentIsActive !== 'function' ||
        playbackSelectionIntentIsActive(playlistPlaybackOpts.playbackIntentSerial)) hideLoading();
  }
}

// 进度条
