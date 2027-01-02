var playlistPanelDetailState = { key: '', loading: false, loadingMore: false, playlist: null, tracks: [], token: 0, total: 0, nextOffset: 0, hasMore: false, scrollTop: 0, controller: null, warmTimer: 0, renderLimit: PLAYLIST_DETAIL_INITIAL_RENDER, error: '', message: '', selectMode: false, selectedKeys: Object.create(null) };
function queueVirtualSpacerHtml(height) {
  height = Math.max(0, Math.round(Number(height) || 0));
  return height ? '<div class="queue-virtual-spacer" aria-hidden="true" style="height:' + height + 'px"></div>' : '';
}
function queuePanelVirtualWindow(list, scroller, total, selfScroll, forceIndex) {
  total = Math.max(0, Number(total) || 0);
  if (!total) return { start: 0, end: 0, top: 0, bottom: 0 };
  var rowStep = QUEUE_VIRTUAL_ROW_STEP;
  var viewport = Math.max(rowStep * 4, Number(scroller && scroller.clientHeight) || rowStep * 9);
  var visibleRows = Math.max(4, Math.ceil(viewport / rowStep));
  var start = 0;
  if (forceIndex != null && forceIndex >= 0 && forceIndex < total) {
    start = Math.max(0, Math.floor(forceIndex - visibleRows * 0.42) - QUEUE_VIRTUAL_OVERSCAN);
  } else if (selfScroll) {
    start = Math.max(0, Math.floor((Number(scroller && scroller.scrollTop) || 0) / rowStep) - QUEUE_VIRTUAL_OVERSCAN);
  } else if (list && scroller && list.getBoundingClientRect && scroller.getBoundingClientRect) {
    var listRect = list.getBoundingClientRect();
    var scrollerRect = scroller.getBoundingClientRect();
    var visibleTop = Math.max(0, scrollerRect.top - listRect.top);
    start = Math.max(0, Math.floor(visibleTop / rowStep) - QUEUE_VIRTUAL_OVERSCAN);
  }
  var maxRows = visibleRows + QUEUE_VIRTUAL_OVERSCAN * 2;
  var end = Math.min(total, start + maxRows);
  start = Math.max(0, Math.min(start, Math.max(0, total - maxRows)));
  end = Math.min(total, Math.max(end, start + maxRows));
  return { start: start, end: end, top: start * rowStep, bottom: Math.max(0, total - end) * rowStep };
}
function scheduleQueuePanelVirtualRender() {
  if (queuePanelVirtualState.raf) return;
  queuePanelVirtualState.raf = requestAnimationFrame(function () {
    queuePanelVirtualState.raf = 0;
    if (miniQueueOpen) renderMiniQueuePanel({ animate: false, scrollCurrent: false });
    if (queueViewTab === 'queue' && isPlaylistPanelVisibleForRender()) {
      var list = document.getElementById('queue-list');
      var panel = document.getElementById('playlist-panel');
      var nextWindow = queuePanelVirtualWindow(list, panel, playQueue.length, false, -1);
      if (nextWindow.start !== queuePanelVirtualState.start || nextWindow.end !== queuePanelVirtualState.end) {
        renderQueuePanel({ animate: false, scrollCurrent: false });
      }
    }
  });
}
function maybeRequestPlaylistQueuePageFromScroller(scroller) {
  if (!scroller || typeof requestPlaylistQueueHydrationForBrowse !== 'function') return false;
  if (scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - QUEUE_VIRTUAL_ROW_STEP * 6) return false;
  return requestPlaylistQueueHydrationForBrowse();
}
function queuePanelItemKey(song, fallback) {
  try {
    if (typeof queueItemKey === 'function') return queueItemKey(song) || fallback;
  } catch (e) { }
  return song && (song.id || song.mid || song.localKey || song.name) || fallback;
}
function queuePanelListKey() {
  var total = playQueue && playQueue.length || 0;
  if (!total) return '0';
  return [
    total,
    queuePanelItemKey(playQueue[0], 'first'),
    queuePanelItemKey(playQueue[Math.max(0, total - 1)], 'last')
  ].join('|');
}
function resetQueuePanelRenderLimit() {
  queuePanelRenderLimit = QUEUE_PANEL_BATCH_SIZE;
  queuePanelRenderKey = queuePanelListKey();
}
function queuePanelVisibleLimit(total) {
  total = Math.max(0, Number(total) || 0);
  if (!total) {
    queuePanelRenderLimit = QUEUE_PANEL_BATCH_SIZE;
    queuePanelRenderKey = '0';
    return 0;
  }
  var key = queuePanelListKey();
  if (key !== queuePanelRenderKey) {
    queuePanelRenderKey = key;
    queuePanelRenderLimit = QUEUE_PANEL_BATCH_SIZE;
  }
  var base = Math.max(QUEUE_PANEL_BATCH_SIZE, queuePanelRenderLimit || QUEUE_PANEL_BATCH_SIZE);
  if (currentIdx >= 0 && currentIdx < total) {
    base = Math.max(base, Math.ceil((currentIdx + 1) / QUEUE_PANEL_BATCH_SIZE) * QUEUE_PANEL_BATCH_SIZE);
  }
  queuePanelRenderLimit = Math.min(total, base);
  return queuePanelRenderLimit;
}
function growQueuePanelRenderLimit(amount) {
  if (!playQueue.length) return false;
  var total = playQueue.length;
  var current = queuePanelVisibleLimit(total);
  var next = Math.min(total, current + (amount || QUEUE_PANEL_BATCH_SIZE));
  if (next <= current) return false;
  var panel = document.getElementById('playlist-panel');
  var keepTop = panel ? panel.scrollTop : 0;
  var miniList = document.getElementById('mini-queue-list');
  var keepMiniTop = miniList ? miniList.scrollTop : 0;
  queuePanelRenderLimit = next;
  renderQueuePanel({ animate: true, scrollCurrent: false });
  if (panel) panel.scrollTop = keepTop;
  if (miniList) {
    miniList = document.getElementById('mini-queue-list');
    if (miniList) miniList.scrollTop = keepMiniTop;
  }
  return true;
}
function maybeGrowQueuePanelRenderLimit() {
  var panel = document.getElementById('playlist-panel');
  if (!panel || queueViewTab !== 'queue' || !playQueue.length) return;
  if (queuePanelVisibleLimit(playQueue.length) >= playQueue.length) return;
  if (panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 220) growQueuePanelRenderLimit();
}
function bindMiniQueueLazyRender() {
  var list = document.getElementById('mini-queue-list');
  if (!list || miniQueueLazyBound) return;
  miniQueueLazyBound = true;
  list.addEventListener('scroll', function () {
    if (!miniQueueOpen) return;
    scheduleQueuePanelVirtualRender();
    maybeRequestPlaylistQueuePageFromScroller(list);
  }, { passive: true });
}
function normalizePlaylistProvider(provider) {
  var key = String(provider || '').toLowerCase();
  return key === 'spotify' ? 'spotify' : (key === 'app' || key === 'local' || key === 'shinayuu' ? 'app' : 'youtube');
}
function playlistProviderLabel(provider) {
  provider = normalizePlaylistProvider(provider);
  return provider === 'spotify' ? 'SP' : (provider === 'app' ? 'SY' : 'YT');
}
function playlistProviderName(provider) {
  provider = normalizePlaylistProvider(provider);
  return provider === 'spotify' ? 'Spotify' : (provider === 'app' ? 'ShinaYuu Music' : 'YouTube Music');
}
function playlistPanelKey(provider, id) {
  provider = normalizePlaylistProvider(provider);
  return provider + ':' + String(id || '');
}
function playlistPanelProviderId(provider, id) {
  provider = normalizePlaylistProvider(provider);
  return provider + ':' + id;
}
function playlistCardPriority(pl) {
  if (!pl) return 10;
  if (pl.virtual || String(pl.id || '') === 'spotify-liked' || String(pl.id || '') === 'app-liked' || Number(pl.specialType || 0) === 5 || normalizePlaylistProvider(pl.provider) === 'app') return 0;
  return 1;
}
function prioritizePlaylistGroupItems(items) {
  return (items || []).map(function (pl, idx) {
    return { pl: pl, idx: idx, priority: playlistCardPriority(pl) };
  }).sort(function (a, b) {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.idx - b.idx;
  }).map(function (entry) { return entry.pl; });
}
function playlistPanelNoticeHtml(text, isError) {
  text = String(text || '').trim();
  if (!text) text = 'Playlist chưa có bài hát có thể phát';
  return '<div style="text-align:center;padding:14px 10px;color:' + (isError ? 'rgba(255,180,160,.82)' : 'rgba(255,255,255,.30)') + ';font-size:11.5px;line-height:1.55">' + escHtml(text) + '</div>';
}

function playlistDetailTrackSelectionKey(song) {
  try {
    if (typeof queueItemKey === 'function') return String(queueItemKey(song) || '');
  } catch (_) {}
  var provider = normalizePlaylistProvider(song && (song.provider || song.source));
  var id = song && (song.spotifyId || song.providerSongId || song.id || song.videoId || song.mid || song.songmid) || '';
  return provider + ':' + String(id);
}
function playlistDetailIsSelected(song) {
  var key = playlistDetailTrackSelectionKey(song);
  return !!(key && playlistPanelDetailState.selectedKeys && playlistPanelDetailState.selectedKeys[key]);
}
function playlistDetailSelectedCount() {
  var selected = playlistPanelDetailState.selectedKeys || {};
  return Object.keys(selected).filter(function (key) { return !!selected[key]; }).length;
}
function playlistDetailSetSelected(song, selected) {
  var key = playlistDetailTrackSelectionKey(song);
  if (!key) return false;
  if (!playlistPanelDetailState.selectedKeys) playlistPanelDetailState.selectedKeys = Object.create(null);
  if (selected) playlistPanelDetailState.selectedKeys[key] = true;
  else delete playlistPanelDetailState.selectedKeys[key];
  return true;
}
function playlistDetailClearSelection() {
  playlistPanelDetailState.selectedKeys = Object.create(null);
}
function playlistDetailSelectedAllLoaded() {
  var tracks = playlistPanelDetailState.tracks || [];
  if (!tracks.length) return false;
  return tracks.every(playlistDetailIsSelected);
}
async function deleteCurrentAppPlaylist() {
  var st = playlistPanelDetailState;
  if (!st || !st.key || !st.playlist) return false;
  var parts = st.key.split(':');
  var provider = normalizePlaylistProvider(parts[0]);
  var pid = parts.slice(1).join(':');
  if (provider !== 'app' || pid === 'app-liked' || st.playlist.systemPlaylist) return false;
  if (!window.confirm('Xóa playlist "' + String(st.playlist.name || 'Playlist') + '" khỏi ShinaYuu Music?')) return false;
  try {
    var r = await apiJson('/api/app/playlist/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: pid }) });
    if (!r || r.error || r.success === false) throw new Error(r && (r.message || r.error) || 'APP_PLAYLIST_DELETE_FAILED');
    cancelPlaylistPanelDetailRequest();
    playlistPanelDetailState = { key: '', loading: false, loadingMore: false, playlist: null, tracks: [], token: playlistPanelDetailState.token + 1, total: 0, nextOffset: 0, hasMore: false, scrollTop: 0, controller: null, warmTimer: 0, renderLimit: PLAYLIST_DETAIL_INITIAL_RENDER, error: '', message: '', selectMode: false, selectedKeys: Object.create(null) };
    await refreshUserPlaylists(true, 'app');
    renderPlaylistPanelDetailState();
    showToast('Đã xóa playlist khỏi ShinaYuu Music');
    return true;
  } catch (error) {
    showToast('Xóa playlist thất bại: ' + String(error && error.message || error));
    return false;
  }
}

async function deleteCurrentAppPlaylistCard(pid, name) {
  pid = String(pid || '');
  if (!pid || pid === 'app-liked') return false;
  if (!window.confirm('Xóa playlist "' + String(name || 'Playlist') + '" khỏi ShinaYuu Music?')) return false;
  try {
    var r = await apiJson('/api/app/playlist/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: pid }) });
    if (!r || r.error || r.success === false) throw new Error(r && (r.message || r.error) || 'APP_PLAYLIST_DELETE_FAILED');
    if (playlistPanelDetailState.key === playlistPanelKey('app', pid)) {
      cancelPlaylistPanelDetailRequest();
      playlistPanelDetailState = { key: '', loading: false, loadingMore: false, playlist: null, tracks: [], token: playlistPanelDetailState.token + 1, total: 0, nextOffset: 0, hasMore: false, scrollTop: 0, controller: null, warmTimer: 0, renderLimit: PLAYLIST_DETAIL_INITIAL_RENDER, error: '', message: '', selectMode: false, selectedKeys: Object.create(null), reauthRequired: false };
    }
    await refreshUserPlaylists(true, 'app');
    renderPlaylistPanelDetailState();
    showToast('Đã xóa playlist khỏi ShinaYuu Music');
    return true;
  } catch (error) {
    showToast('Xóa playlist thất bại: ' + String(error && error.message || error));
    return false;
  }
}

function enterPlaylistDetailDeleteMode() {
  var st = playlistPanelDetailState;
  if (!st || !st.key || normalizePlaylistProvider(st.playlist && st.playlist.provider) !== 'app') return false;
  playlistDetailClearSelection();
  st.selectMode = true;
  renderPlaylistPanelDetailState();
  return true;
}
function exitPlaylistDetailDeleteMode() {
  var st = playlistPanelDetailState;
  if (!st) return false;
  st.selectMode = false;
  playlistDetailClearSelection();
  renderPlaylistPanelDetailState();
  return true;
}
async function deleteSelectedAppPlaylistTracks() {
  var st = playlistPanelDetailState;
  if (!st || !st.key || normalizePlaylistProvider(st.playlist && st.playlist.provider) !== 'app') return false;
  var parts = st.key.split(':');
  var pid = parts.slice(1).join(':');
  var keys = Object.keys(st.selectedKeys || {}).filter(function (key) { return !!st.selectedKeys[key]; });
  if (!keys.length) { showToast('Hãy chọn ít nhất một bài hát'); return false; }
  if (!window.confirm('Xóa ' + keys.length + ' bài khỏi playlist?')) return false;
  try {
    var r = await apiJson('/api/app/playlist/remove-tracks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: pid, trackKeys: keys }) });
    if (!r || r.error || r.success === false) throw new Error(r && (r.message || r.error) || 'APP_PLAYLIST_TRACK_DELETE_FAILED');
    var removedSet = Object.create(null); keys.forEach(function (key) { removedSet[key] = true; });
    st.tracks = (st.tracks || []).filter(function (song) { return !removedSet[playlistDetailTrackSelectionKey(song)]; });
    st.total = Math.max(0, Number(r.total) || st.tracks.length);
    st.nextOffset = st.tracks.length;
    st.hasMore = !!(st.total > st.tracks.length);
    st.selectMode = false;
    playlistDetailClearSelection();
    if (st.playlist) st.playlist.trackCount = st.total;
    await refreshUserPlaylists(true, 'app');
    st.playlist = userPlaylists.find(function (pl) { return playlistPanelKey(normalizePlaylistProvider(pl.provider), pl.id) === st.key; }) || st.playlist;
    renderPlaylistPanelDetailState();
    showToast((Number(r.removed) || keys.length) + ' bài đã được xóa');
    return true;
  } catch (error) {
    showToast('Xóa bài thất bại: ' + String(error && error.message || error));
    return false;
  }
}
function togglePlaylistDetailTrackSelection(index, selected) {
  var song = playlistPanelDetailState.tracks && playlistPanelDetailState.tracks[index];
  if (!song) return false;
  playlistDetailSetSelected(song, selected);
  renderPlaylistPanelDetailState();
  return true;
}

function playlistPanelDetailRowsHtml(options) {
  options = options || {};
  var st = playlistPanelDetailState;
  var tracks = st.tracks || [];
  if (st.loading && !tracks.length) {
    return '<div class="pl-detail-row pl-detail-loading-row"><span class="queue-hydration-spinner spinning"></span><div style="flex:1;min-width:0"><div class="pl-detail-row-title">Đang tải các bài đầu tiên</div><div class="pl-detail-row-artist">Có thể duyệt và phát ngay sau khi tải xong</div></div></div>';
  }
  if (!tracks.length && st.reauthRequired) {
    return '<div class="pl-detail-access-required"><div class="pl-detail-access-copy"><strong>Spotify cần cấp lại quyền đọc playlist</strong><small>Hãy kết nối lại Spotify để cấp quyền playlist-read-private rồi mở lại playlist này.</small></div><button class="fx-mini-btn ghost" type="button" data-pl-spotify-reauth="1">Đăng nhập lại Spotify</button></div>';
  }
  if (!tracks.length) return playlistPanelNoticeHtml(st.message || st.error || '', !!st.error);
  var viewport = Math.max(280, Number(options.viewport) || Math.min(620, Math.round((window.innerHeight || 800) * 0.72)));
  var localScrollTop = Math.max(0, Number(options.scrollTop) || 0);
  var start = Math.max(0, Math.floor(localScrollTop / PLAYLIST_DETAIL_ROW_STEP) - PLAYLIST_DETAIL_VIRTUAL_OVERSCAN);
  var maxRows = Math.ceil(viewport / PLAYLIST_DETAIL_ROW_STEP) + PLAYLIST_DETAIL_VIRTUAL_OVERSCAN * 2;
  var end = Math.min(tracks.length, start + maxRows);
  start = Math.max(0, Math.min(start, Math.max(0, tracks.length - maxRows)));
  end = Math.min(tracks.length, Math.max(end, start + maxRows));
  var rows = '<div class="pl-detail-virtual-spacer" aria-hidden="true" style="height:' + (start * PLAYLIST_DETAIL_ROW_STEP) + 'px"></div>';
  rows += tracks.slice(start, end).map(function (song, localIndex) {
    var i = start + localIndex;
    var thumb = songCoverSrc(song, 60);
    var imgTag = thumb ? '<img src="' + escHtml(thumb) + '" alt="" loading="lazy" decoding="async" onerror="this.style.opacity=0.2">' : '<div style="width:34px;height:34px;border-radius:7px;background:rgba(255,255,255,.06);flex:0 0 auto"></div>';
    var selectMode = !!st.selectMode;
    var checkbox = selectMode ? '<label class="pl-detail-select" title="Chọn bài"><input type="checkbox" data-pl-detail-select="' + i + '" ' + (playlistDetailIsSelected(song) ? 'checked' : '') + '><span></span></label>' : '';
    var clickAttr = ' data-pl-detail-row="' + i + '"';
    return '<div class="pl-detail-row' + (selectMode && playlistDetailIsSelected(song) ? ' selected' : '') + '"' + clickAttr + '>' +
      checkbox + imgTag +
      '<div style="flex:1;min-width:0"><div class="pl-detail-row-title">' + escHtml(song.name || '') + '</div>' +
      '<button type="button" class="pl-detail-row-artist" data-pl-detail-artist="' + i + '">' + escHtml(song.artist || 'Nghệ sĩ chưa rõ') + '</button></div>' +
      '</div>';
  }).join('');
  rows += '<div class="pl-detail-virtual-spacer" aria-hidden="true" style="height:' + (Math.max(0, tracks.length - end) * PLAYLIST_DETAIL_ROW_STEP) + 'px"></div>';
  if (st.error) {
    rows += '<div class="pl-detail-progress">Không tải được các bài tiếp theo. Mở lại playlist để tiếp tục.</div>';
  } else if (st.hasMore || st.loadingMore) {
    rows += '<div class="pl-detail-progress"><span class="queue-hydration-spinner' + (st.loadingMore ? ' spinning' : '') + '"></span><span>' +
      (st.loadingMore ? 'Đang tải trước các bài tiếp theo ' : 'Tiếp tục cuộn để tải ') + tracks.length + (st.total ? '/' + st.total : '') + '</span></div>';
  } else if (tracks.length > PLAYLIST_DETAIL_INITIAL_RENDER) {
    rows += '<div class="pl-detail-progress">Đã tải toàn bộ ' + tracks.length + ' bài</div>';
  }
  return rows;
}
var PLAYLIST_REORDER_STORE_KEY = 'shinayuu-playlist-reorder-v1';
function playlistReorderKey(pl) {
  if (!pl) return '';
  return playlistPanelKey(normalizePlaylistProvider(pl.provider), pl.id);
}
function readPlaylistReorderKeys() {
  try {
    var raw = localStorage.getItem(PLAYLIST_REORDER_STORE_KEY);
    var keys = raw ? JSON.parse(raw) : [];
    return Array.isArray(keys) ? keys.filter(Boolean) : [];
  } catch (e) {
    return [];
  }
}
function savePlaylistReorderKeys() {
  try {
    localStorage.setItem(PLAYLIST_REORDER_STORE_KEY, JSON.stringify(userPlaylists.map(playlistReorderKey).filter(Boolean)));
  } catch (e) { }
}
function applyUserPlaylistOrder() {
  if (!userPlaylists || !userPlaylists.length) return false;
  var keys = readPlaylistReorderKeys();
  if (!keys.length) return false;
  var rank = {};
  keys.forEach(function (key, idx) {
    if (rank[key] == null) rank[key] = idx;
  });
  userPlaylists = userPlaylists.map(function (pl, idx) {
    return { pl: pl, idx: idx, rank: rank[playlistReorderKey(pl)] };
  }).sort(function (a, b) {
    var ar = a.rank;
    var br = b.rank;
    var ah = ar != null;
    var bh = br != null;
    if (ah && bh) return ar - br;
    if (ah) return -1;
    if (bh) return 1;
    return a.idx - b.idx;
  }).map(function (entry) { return entry.pl; });
  return true;
}
function moveUserPlaylistIndex(fromIdx, toIdx, opts) {
  opts = opts || {};
  fromIdx = Math.round(Number(fromIdx));
  toIdx = Math.round(Number(toIdx));
  if (!userPlaylists || !userPlaylists.length) return false;
  if (!isFinite(fromIdx) || !isFinite(toIdx)) return false;
  if (fromIdx < 0 || fromIdx >= userPlaylists.length) return false;
  toIdx = Math.max(0, Math.min(userPlaylists.length - 1, toIdx));
  if (fromIdx === toIdx) return false;
  var item = userPlaylists.splice(fromIdx, 1)[0];
  userPlaylists.splice(toIdx, 0, item);
  playlistCatalogRevision += 1;
  savePlaylistReorderKeys();
  if (opts.renderPanel !== false) renderUserPlaylistsList({ animate: false });
  if (opts.rebuildShelf !== false) safeShelfRebuild('playlist-reorder', true);
  return true;
}
function playlistTracksEndpoint(provider, id, params) {
  provider = normalizePlaylistProvider(provider);
  var query = 'id=' + encodeURIComponent(id);
  if (params) {
    Object.keys(params).forEach(function (key) {
      if (params[key] == null || params[key] === '') return;
      query += '&' + encodeURIComponent(key) + '=' + encodeURIComponent(params[key]);
    });
  }
  if (provider === 'app') return '/api/app/playlist/tracks?' + query;
  return provider === 'spotify' ? '/api/spotify/playlist/tracks?' + query : '/api/youtube-music/playlist/tracks?' + query;
}
function playlistPanelDetailHtml(pl, provider, detailWindow) {
  provider = normalizePlaylistProvider(provider);
  var key = playlistPanelKey(provider, pl && pl.id);
  if (playlistPanelDetailState.key !== key) return '';
  var tracks = playlistPanelDetailState.tracks || [];
  var loading = playlistPanelDetailState.loading;
  var cover = pl && pl.cover ? pl.cover : '';
  var img = cover ? '<img class="pl-detail-cover" src="' + escHtml(cover) + '" alt="" decoding="async" onerror="this.style.opacity=0.2">' : '<div class="pl-detail-cover"></div>';
  var expectedTotal = Math.max(tracks.length, Number(playlistPanelDetailState.total) || Number(pl.trackCount) || 0);
  var rows = playlistPanelDetailRowsHtml(detailWindow);
  var canUncollect = !!(pl && pl.subscribed && !pl.virtual && provider === 'spotify');
  var collectionButton = canUncollect
    ? '<button class="fx-mini-btn ghost pl-detail-top-btn" type="button" data-pl-detail-collection="0">Bỏ lưu</button>'
    : '';
  var isApp = provider === 'app';
  var isLiked = String(pl && pl.id || '') === 'app-liked' || !!pl.systemPlaylist;
  var selectMode = !!playlistPanelDetailState.selectMode;
  var selectedCount = playlistDetailSelectedCount();
  var manageButton = isApp && !selectMode ? '<button class="fx-mini-btn ghost pl-detail-top-btn" type="button" data-pl-detail-delete-mode="1">Xóa bài</button>' : '';
  var selectedActions = isApp && selectMode ? '<button class="fx-mini-btn ghost pl-detail-top-btn" type="button" data-pl-detail-select-all="1">' + (playlistDetailSelectedAllLoaded() ? 'Bỏ chọn' : 'Chọn tất cả') + '</button><button class="fx-mini-btn danger pl-detail-top-btn" type="button" data-pl-detail-delete-selected="1"' + (selectedCount ? '' : ' disabled') + '>Xóa ' + selectedCount + ' bài</button><button class="fx-mini-btn ghost pl-detail-top-btn" type="button" data-pl-detail-delete-cancel="1">Hủy</button>' : '';
  var deletePlaylistButton = isApp && !isLiked && !selectMode ? '<button class="fx-mini-btn danger pl-detail-top-btn" type="button" data-pl-detail-delete-playlist="1">Xóa playlist</button>' : '';
  return '<div class="pl-inline-detail" data-pl-detail="' + escHtml(key) + '" style="height:' + playlistPanelDetailShellHeight() + 'px">' +
    '<div class="pl-detail-sticky">' +
    '<div class="pl-detail-head">' + img + '<div style="flex:1;min-width:0"><div class="pl-detail-title">' + escHtml(pl.name || 'Chi tiết playlist') + '</div><div class="pl-detail-sub">' + escHtml((expectedTotal || tracks.length || 0) + ' bài · ' + (pl.creator || playlistProviderName(provider))) + '</div></div><div class="pl-detail-count">' + (loading && !tracks.length ? 'Đang tải' : (tracks.length + (expectedTotal > tracks.length ? '/' + expectedTotal : ''))) + '</div></div>' +
    '<div class="pl-detail-actions"><button class="pl-detail-play" type="button" data-pl-detail-play="' + escHtml(key) + '"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>Phát playlist</button>' + collectionButton + manageButton + selectedActions + deletePlaylistButton + '<button class="fx-mini-btn ghost pl-detail-top-btn" type="button" data-pl-detail-top="1">Về đầu danh sách</button></div>' +
    '</div>' +
    '<div class="pl-detail-list" data-pl-detail-scroll="' + escHtml(key) + '">' + rows + '</div>' +
    '</div>';
}
function renderPlaylistPanelDetailState() {
  renderUserPlaylistsList();
}
function scrollPlaylistPanelToTop() {
  var panel = document.getElementById('playlist-panel');
  if (!panel) return;
  try { panel.scrollTo({ top: 0, behavior: 'smooth' }); }
  catch (e) { panel.scrollTop = 0; }
}
function scrollPlaylistPanelDetailIntoView(key) {
  var panel = document.getElementById('playlist-panel');
  if (!panel || !key) return;
  requestAnimationFrame(function () {
    var detail = null;
    Array.prototype.some.call(panel.querySelectorAll('[data-pl-detail]'), function (node) {
      if (node.getAttribute('data-pl-detail') === key) {
        detail = node;
        return true;
      }
      return false;
    });
    if (!detail) return;
    var anchor = detail.previousElementSibling || detail;
    var toolbar = panel.querySelector('.queue-toolbar');
    var safeOffset = 126;
    if (toolbar) {
      var toolbarTop = 82;
      try { toolbarTop = parseFloat(getComputedStyle(toolbar).top) || toolbarTop; } catch (e) { }
      safeOffset = Math.max(safeOffset, toolbarTop + toolbar.offsetHeight + 12);
    }
    var top = Math.max(0, anchor.offsetTop - safeOffset);
    try { panel.scrollTo({ top: top, behavior: 'smooth' }); }
    catch (e) { panel.scrollTop = top; }
  });
}
function cancelPlaylistPanelDetailRequest() {
  if (playlistPanelDetailState.warmTimer) clearTimeout(playlistPanelDetailState.warmTimer);
  playlistPanelDetailState.warmTimer = 0;
  if (playlistPanelDetailState.controller) {
    try { playlistPanelDetailState.controller.abort(); } catch (e) { }
  }
  playlistPanelDetailState.controller = null;
}
function appendPlaylistPanelDetailTracks(target, incoming, provider) {
  // Spotify permits repeated tracks. The cursor, not a track ID, identifies
  // an occurrence in the playlist.
  if (provider === 'spotify') {
    Array.prototype.push.apply(target, incoming);
    return incoming.length;
  }
  var seen = Object.create(null);
  (target || []).forEach(function (song, index) { seen[queuePanelItemKey(song, 'old:' + index)] = true; });
  var added = 0;
  (incoming || []).forEach(function (song, index) {
    var key = queuePanelItemKey(song, 'new:' + index);
    if (!song || seen[key]) return;
    seen[key] = true;
    target.push(song);
    added += 1;
  });
  return added;
}
function renderPlaylistPanelDetailRows() {
  if (!playlistPanelDetailState.key) return;
  renderUserPlaylistsList({ animate: false, preserveScroll: true });
}
function bindPlaylistPanelDetailScroller() {
  // Chi tiết playlist và kệ bên trái dùng chung một trục cuộn #playlist-panel; cửa sổ hàng được điều khiển bởi vị trí cuộn ngoài.
}
async function loadMorePlaylistPanelDetailTracks(reason) {
  var st = playlistPanelDetailState;
  if (!st.key || st.controller || st.loadingMore || (reason !== 'initial' && !st.hasMore)) return false;
  var parts = st.key.split(':');
  var provider = normalizePlaylistProvider(parts[0]);
  var pid = parts.slice(1).join(':');
  var offset = reason === 'initial' ? 0 : Math.max(0, Number(st.nextOffset) || st.tracks.length);
  var token = st.token;
  var controller = window.AbortController ? new AbortController() : null;
  var timer = controller ? setTimeout(function () { controller.abort(); }, 12000) : 0;
  st.controller = controller;
  st.loadingMore = reason !== 'initial';
  if (st.loadingMore) renderPlaylistPanelDetailRows();
  try {
    var r = await fetchPlaylistTrackPage({provider:provider, id:pid}, offset, PLAYLIST_DETAIL_BATCH_SIZE,
      function () { return playlistPanelDetailState === st && st.key && st.token === token; },
      controller ? { signal: controller.signal } : { timeoutMs: 12000 }, true);
    if (!r || playlistPanelDetailState !== st || st.token !== token || !st.key) return false;
    var rawTracks = r && r.tracks || [];
    if (r && r.error && !rawTracks.length) {
      var structured = new Error(r.message || r.error);
      structured.data = r;
      structured.status = Number(r.status || 0) || 0;
      throw structured;
    }
    var mapped = rawTracks.map(cloneSong);
    var added = appendPlaylistPanelDetailTracks(st.tracks, mapped, provider);
    var responseTotal = Number(r && (r.total || (r.playlist && r.playlist.trackCount))) || 0;
    st.total = provider === 'spotify' && r.total != null
      ? Math.max(Number(r.total) || 0, st.tracks.length)
      : Math.max(st.total || 0, responseTotal, st.tracks.length);
    st.nextOffset = Math.max(offset + rawTracks.length, Number(r && r.nextOffset) || 0);
    st.hasMore = !!(r && r.hasMore);
    if (!rawTracks.length || (!added && st.nextOffset <= offset)) st.hasMore = false;
    st.loading = false;
    st.loadingMore = false;
    st.error = (r && r.error) || '';
    st.message = (r && (r.message || r.warning)) || '';
    st.reauthRequired = !!(r && r.reauthRequired) || !!(r && r.playlist && r.playlist.requiresReauthorization);
    if (r && r.playlist) st.playlist = Object.assign({}, st.playlist || {}, r.playlist);
    if (!mapped.length && r && r.playlist && r.playlist.itemAccess === 'unavailable') {
      st.message = 'Spotify chưa trả về nội dung playlist. Hãy thử làm mới danh sách.';
    }
    if (!mapped.length && r && r.playlist && r.playlist.itemAccess === 'restricted') {
      st.message = 'Spotify giới hạn xem danh sách bài. Bạn có thể thử phát playlist qua Spotify trong ứng dụng.';
      st.hasMore = false;
    }
    if (reason === 'initial') {
      renderPlaylistPanelDetailState();
      scrollPlaylistPanelDetailIntoView(st.key);
      if (st.hasMore) {
        st.warmTimer = setTimeout(function () {
          st.warmTimer = 0;
          if (playlistPanelDetailState.token === token && playlistPanelDetailState.key === st.key) loadMorePlaylistPanelDetailTracks('warm');
        }, 320);
      }
    } else {
      renderPlaylistPanelDetailRows();
    }
    return added > 0;
  } catch (e) {
    if (playlistPanelDetailState !== st || st.token !== token || !st.key || st.controller !== controller) return false;
    console.warn('[PlaylistPanelDetailPage]', pid, reason, e);
    st.loading = false;
    st.loadingMore = false;
    st.hasMore = false;
    var errorData = e && e.data || {};
    var isSpotifyAuth = provider === 'spotify' && (errorData.reauthRequired === true || Number(e && e.status) === 401 || Number(e && e.status) === 403);
    st.reauthRequired = isSpotifyAuth && (errorData.reauthRequired !== false);
    st.error = 'PLAYLIST_DETAIL_PAGE_FAILED';
    st.message = Number(e && e.status) === 429
      ? 'Spotify đang giới hạn yêu cầu. Vui lòng thử lại sau.'
      : st.reauthRequired
      ? 'Spotify cần cấp lại quyền đọc playlist. Hãy đăng nhập lại Spotify rồi mở lại playlist này.'
      : (st.tracks.length ? 'Không tải được các bài tiếp theo. Mở lại playlist để tiếp tục.' : 'Tải chi tiết playlist thất bại. Hãy thử lại sau.');
    if (reason === 'initial') renderPlaylistPanelDetailState();
    else renderPlaylistPanelDetailRows();
    return false;
  } finally {
    if (timer) clearTimeout(timer);
    if (playlistPanelDetailState.token === token && playlistPanelDetailState.controller === controller) playlistPanelDetailState.controller = null;
  }
}
async function openPlaylistPanelDetail(provider, pid, title) {
  if (!pid) return;
  provider = normalizePlaylistProvider(provider);
  var key = playlistPanelKey(provider, pid);
  var pl = userPlaylists.find(function (item) { return playlistPanelKey(normalizePlaylistProvider(item.provider), item.id) === key; }) || { id: pid, provider: provider, name: title || 'Chi tiết playlist' };
  if (playlistPanelDetailState.key === key) {
    cancelPlaylistPanelDetailRequest();
    playlistPanelDetailState.key = '';
    playlistPanelDetailState.tracks = [];
    playlistPanelDetailState.playlist = null;
    playlistPanelDetailState.renderLimit = PLAYLIST_DETAIL_INITIAL_RENDER;
    playlistPanelDetailState.error = '';
    playlistPanelDetailState.message = '';
    playlistPanelDetailState.reauthRequired = false;
    renderPlaylistPanelDetailState();
    return;
  }
  cancelPlaylistPanelDetailRequest();
  var token = ++playlistPanelDetailState.token;
  playlistPanelDetailState = { key: key, loading: true, loadingMore: false, playlist: pl, tracks: [], token: token, total: Number(pl.trackCount) || 0, nextOffset: 0, hasMore: true, scrollTop: 0, controller: null, warmTimer: 0, renderLimit: PLAYLIST_DETAIL_INITIAL_RENDER, error: '', message: '', selectMode: false, selectedKeys: Object.create(null), reauthRequired: false };
  renderPlaylistPanelDetailState();
  scrollPlaylistPanelDetailIntoView(key);
  await loadMorePlaylistPanelDetailTracks('initial');
}
function playPlaylistPanelDetail() {
  var st = playlistPanelDetailState;
  if (!st || !st.key) return;
  if (st.reauthRequired) return showLoginModal({provider: 'spotify'});
  if (st.tracks && st.tracks.length && st.key.indexOf('spotify:') === 0) {
    return playPlaylistPanelDetailTrack(0, true);
  }
  var parts = st.key.split(':');
  var provider = normalizePlaylistProvider(parts[0]);
  var pid = parts.slice(1).join(':');
  return loadPlaylistIntoQueueById(playlistPanelProviderId(provider, pid), true, st.playlist && st.playlist.name || '', {
    playlist: st.playlist
  });
}
async function togglePlaylistPanelCollection(collected) {
  var state = playlistPanelDetailState;
  if (!state || !state.key || !state.playlist) return;
  var parts = state.key.split(':');
  var provider = normalizePlaylistProvider(parts[0]);
  var id = parts.slice(1).join(':');
  var endpoint = provider === 'spotify' ? '/api/spotify/playlist/collect' : '';
  if (!endpoint) {
    showToast(playlistProviderName(provider) + ' chưa hỗ trợ thay đổi trạng thái lưu playlist');
    return;
  }
  try {
    var result = await apiJson(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: id,
        playlistId: id,
        subscribed: !!collected,
        collected: !!collected,
        spotifyUri: state.playlist.spotifyUri || '',
      })
    });
    if (!result || result.error || result.success === false) throw new Error(result && (result.message || result.error) || 'PLAYLIST_COLLECTION_FAILED');
    showToast(collected ? 'Đã lưu playlist' : 'Đã bỏ lưu playlist');
    cancelPlaylistPanelDetailRequest();
    playlistPanelDetailState.key = '';
    playlistPanelDetailState.tracks = [];
    playlistPanelDetailState.playlist = null;
    await refreshUserPlaylists(true);
    renderPlaylistPanelDetailState();
  } catch (err) {
    showToast(/SCOPE|PERMISSION/i.test(String(err && err.message || ''))
      ? 'Hãy đăng nhập lại trước khi thay đổi trạng thái yêu thích của playlist'
      : 'Không thể thay đổi trạng thái yêu thích của playlist');
  }
}
function playPlaylistPanelDetailTrack(index, playAll) {
  var tracks = playlistPanelDetailState.tracks || [];
  if (!tracks[index]) return;
  if (!playAll && tracks[index].playable === false && playlistPanelDetailState.key.indexOf('spotify:') === 0) {
    showToast('Spotify không thể phát bài này trên tài khoản hiện tại.');
    return false;
  }
  var parts = playlistPanelDetailState.key.split(':');
  var provider = normalizePlaylistProvider(parts[0]);
  var pid = parts.slice(1).join(':');
  return loadPlaylistIntoQueueById(playlistPanelProviderId(provider, pid), true, playlistPanelDetailState.playlist && playlistPanelDetailState.playlist.name || '', {
    playlist: playlistPanelDetailState.playlist,
    seedTracks: tracks,
    startIndex: index,
    total: playlistPanelDetailState.total,
    nextOffset: playlistPanelDetailState.nextOffset,
    hasMore: playlistPanelDetailState.hasMore,
    preserveHomeState: !playAll
  });
}
function openPlaylistPanelDetailArtist(index) {
  var song = playlistPanelDetailState.tracks && playlistPanelDetailState.tracks[index];
  if (song) openArtistDetailForSong(song);
}
function growPlaylistPanelDetailRenderLimit(amount) {
  return loadMorePlaylistPanelDetailTracks('manual');
}
function maybeGrowPlaylistPanelDetailRenderLimit() {
  var panel = document.getElementById('playlist-panel');
  var detail = panel && panel.querySelector('.pl-inline-detail[data-pl-detail]');
  if (!panel || !detail || !playlistPanelDetailState.hasMore || playlistPanelDetailState.loadingMore) return;
  var panelRect = panel.getBoundingClientRect();
  var detailRect = detail.getBoundingClientRect();
  if (detailRect.bottom <= panelRect.bottom + PLAYLIST_DETAIL_ROW_STEP * 8) loadMorePlaylistPanelDetailTracks('scroll');
}
function resetPlaylistPanelRenderLimit() {
  playlistPanelRenderLimit = PLAYLIST_PANEL_BATCH_SIZE;
}
var playlistPanelVirtualCache = { revision: -1, detailKey: '', detailSig: '', entries: [], offsets: [0], totalHeight: 0, raf: 0, renderStart: -1, renderEnd: -1 };
function playlistPanelDetailShellHeight() {
  var st = playlistPanelDetailState || {};
  var rows = Math.max(st.loading && !(st.tracks && st.tracks.length) ? 1 : 0, st.tracks && st.tracks.length || 0);
  var noticeHeight = rows ? 0 : 74;
  var footerHeight = st.error || st.hasMore || st.loadingMore || rows > PLAYLIST_DETAIL_INITIAL_RENDER ? PLAYLIST_DETAIL_OUTER_FOOTER_HEIGHT : 12;
  return PLAYLIST_DETAIL_OUTER_CHROME_HEIGHT + rows * PLAYLIST_DETAIL_ROW_STEP + noticeHeight + footerHeight;
}
function playlistPanelGroupKey(pl) {
  return normalizePlaylistProvider(pl && pl.provider);
}
function playlistPanelBuildVirtualEntries() {
  var detailSig = [
    playlistPanelDetailState.key || '',
    playlistPanelDetailState.loading ? 1 : 0,
    playlistPanelDetailState.loadingMore ? 1 : 0,
    playlistPanelDetailState.tracks && playlistPanelDetailState.tracks.length || 0,
    playlistPanelDetailState.total || 0,
    playlistPanelDetailState.hasMore ? 1 : 0,
    playlistPanelDetailState.error || ''
  ].join('|');
  if (playlistPanelVirtualCache.revision === playlistCatalogRevision &&
      playlistPanelVirtualCache.detailKey === playlistPanelDetailState.key &&
      playlistPanelVirtualCache.detailSig === detailSig) return playlistPanelVirtualCache;
  var labels = { app: 'Playlist ShinaYuu', youtube: 'Playlist YouTube Music', spotify: 'Playlist Spotify' };
  var order = ['app', 'youtube', 'spotify'];
  var groups = { app: [], youtube: [], spotify: [] };
  userPlaylists.forEach(function (pl, sourceIndex) {
    var key = playlistPanelGroupKey(pl);
    if (!groups[key]) groups[key] = [];
    groups[key].push({ pl: pl, sourceIndex: sourceIndex });
  });
  var entries = [];
  order.forEach(function (key) {
    var items = (groups[key] || []).sort(function (a, b) {
      var priority = playlistCardPriority(a.pl) - playlistCardPriority(b.pl);
      return priority || (a.sourceIndex - b.sourceIndex);
    });
    if (!items.length) return;
    entries.push({ type: 'label', key: key, label: labels[key] || key, height: 31 });
    items.forEach(function (entry) {
      entries.push({ type: 'card', pl: entry.pl, sourceIndex: entry.sourceIndex, height: 69 });
      var cardKey = playlistPanelKey(normalizePlaylistProvider(entry.pl.provider), entry.pl.id);
      if (playlistPanelDetailState.key === cardKey) {
        entries.push({ type: 'detail', pl: entry.pl, provider: normalizePlaylistProvider(entry.pl.provider), height: playlistPanelDetailShellHeight() });
      }
    });
  });
  var offsets = [0];
  entries.forEach(function (entry) { offsets.push(offsets[offsets.length - 1] + entry.height); });
  playlistPanelVirtualCache = {
    revision: playlistCatalogRevision,
    detailKey: playlistPanelDetailState.key,
    detailSig: detailSig,
    entries: entries,
    offsets: offsets,
    totalHeight: offsets[offsets.length - 1] || 0,
    raf: playlistPanelVirtualCache.raf || 0,
    renderStart: -1,
    renderEnd: -1
  };
  return playlistPanelVirtualCache;
}
function playlistPanelOffsetIndex(offsets, value) {
  var lo = 0, hi = Math.max(0, offsets.length - 1);
  while (lo < hi) {
    var mid = Math.floor((lo + hi + 1) / 2);
    if (offsets[mid] <= value) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, Math.min(offsets.length - 2, lo));
}
function playlistCatalogFooterHtml() {
  var state = playlistCatalogSyncState || {};
  var providerStates = state.providers || {};
  var spotifyState = providerStates.spotify || {};
  var totals = Object.keys(providerStates).reduce(function (acc, key) {
    var item = providerStates[key] || {};
    acc.loaded += Number(item.loaded) || 0;
    acc.total += Math.max(Number(item.total) || 0, Number(item.loaded) || 0);
    if (item.hasMore || item.loading) acc.pending = true;
    return acc;
  }, { loaded: 0, total: 0, pending: !!state.loading });
  var authNotice = '';
  if (spotifyState.reauthRequired) {
    authNotice = '<div class="playlist-catalog-auth-needed">' +
      '<div><strong>Spotify cần đăng nhập lại</strong><span>Quyền đọc playlist hiện tại chưa đủ hoặc phiên cấp quyền cũ không còn phù hợp. Hãy kết nối lại Spotify để tải đầy đủ bài hát.</span></div>' +
      '<button class="fx-mini-btn ghost" type="button" data-pl-spotify-catalog-reauth="1">Kết nối lại Spotify</button>' +
      '</div>';
  }
  if (!authNotice && spotifyState.error) {
    var quota = Number(spotifyState.authStatus) === 429 || spotifyState.retryAt > Date.now() || spotifyState.retryAfterMs > 0;
    var hint = quota ? 'Spotify đang giới hạn yêu cầu. Vui lòng thử lại sau.' :
      (Number(spotifyState.authStatus) === 403 ? 'Spotify từ chối quyền truy cập playlist của tài khoản này.' : 'Không đồng bộ được playlist Spotify.');
    authNotice = '<div class="playlist-catalog-auth-needed"><div><strong>Spotify</strong><span>' +
      escHtml(localizeUiMessage(hint)) + '</span></div><button class="fx-mini-btn ghost" type="button" data-pl-spotify-retry="1">Thử lại</button></div>';
  }
  if (!totals.pending && (!state.error || authNotice)) return authNotice;
  var label = state.error
    ? ('Một số playlist tải thất bại · Đã hiển thị ' + userPlaylists.length + ' playlist')
    : ('Đang tải playlist trong nền · ' + totals.loaded + (totals.total ? '/' + totals.total : ''));
  return authNotice + '<div class="playlist-catalog-status"><span class="queue-hydration-spinner spinning"></span><span>' + label + '</span></div>';
}
function schedulePlaylistPanelVirtualRender() {
  if (playlistPanelVirtualCache.raf) return;
  playlistPanelVirtualCache.raf = requestAnimationFrame(function () {
    playlistPanelVirtualCache.raf = 0;
    if (queueViewTab !== 'playlists') return;
    var panel = document.getElementById('playlist-panel');
    var list = document.getElementById('pl-list');
    if (!panel || !list) return;
    var cache = playlistPanelBuildVirtualEntries();
    var listRect = list.getBoundingClientRect();
    var panelRect = panel.getBoundingClientRect();
    var visibleTop = Math.max(0, panelRect.top - listRect.top);
    var viewport = Math.max(420, Number(panel.clientHeight) || 620);
    var nextStart = playlistPanelOffsetIndex(cache.offsets, Math.max(0, visibleTop - PLAYLIST_CARD_VIRTUAL_OVERSCAN_PX));
    var nextEnd = Math.min(cache.entries.length, playlistPanelOffsetIndex(cache.offsets, visibleTop + viewport + PLAYLIST_CARD_VIRTUAL_OVERSCAN_PX) + 1);
    if (nextStart !== cache.renderStart || nextEnd !== cache.renderEnd) {
      renderUserPlaylistsList({ animate: false, preserveScroll: true });
    }
  });
}
function bindPlaylistPanelLazyRender() {
  var panel = document.getElementById('playlist-panel');
  bindMiniQueueLazyRender();
  if (!panel || playlistPanelLazyBound) return;
  playlistPanelLazyBound = true;
  panel.addEventListener('scroll', function () {
    if (queueViewTab === 'queue') {
      scheduleQueuePanelVirtualRender();
      maybeRequestPlaylistQueuePageFromScroller(panel);
    }
    if (queueViewTab === 'playlists') {
      schedulePlaylistPanelVirtualRender();
      maybeGrowPlaylistPanelDetailRenderLimit();
    }
  }, { passive: true });
}
function renderUserPlaylistsList(opts) {
  opts = opts || {};
  var $pl = document.getElementById('pl-list');
  var seq = ++playlistRenderSeq;
  if (!userPlaylists.length) {
    $pl.innerHTML = playlistCatalogSyncState && playlistCatalogSyncState.loading
      ? miniQueueSkeleton() + playlistCatalogFooterHtml()
      : playlistCatalogFooterHtml() + '<div style="text-align:center;padding:24px 0;color:rgba(255,255,255,.32);font-size:11.5px">Không tìm thấy playlist</div>';
    return;
  }
  var panel = document.getElementById('playlist-panel');
  var keepTop = panel ? panel.scrollTop : 0;
  function playlistCardHtml(pl, sourceIndex) {
    var provider = normalizePlaylistProvider(pl.provider);
    var providerLabel = playlistProviderLabel(provider);
    var thumb = pl.cover || '';
    var imgTag = thumb ? '<img src="' + thumb + '" alt="" loading="lazy" decoding="async" onerror="this.style.opacity=0.2">' : '<div style="width:44px;height:44px;border-radius:8px;background:rgba(255,255,255,.06);flex-shrink:0"></div>';
    var key = playlistPanelKey(provider, pl.id);
    var isExpanded = playlistPanelDetailState.key === key;
    var expanded = isExpanded ? ' expanded' : '';
    var appDelete = provider === 'app' && String(pl.id || '') !== 'app-liked' && !pl.systemPlaylist
      ? '<div class="pl-card-app-actions"><button type="button" class="pl-card-delete fx-mini-btn ghost" data-pl-card-delete="1" aria-label="Xóa playlist" title="Xóa playlist"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h8m-7 0v12m6-12v12M5 6h14M9 6V4h6v2m-8 0 1 14h6l1-14"/></svg></button></div>'
      : '';
    return '<div class="pl-card' + expanded + '" aria-expanded="' + (isExpanded ? 'true' : 'false') + '" data-playlist-provider="' + provider + '" data-playlist-id="' + escHtml(String(pl.id || '')) + '" data-playlist-title="' + escHtml(pl.name || '') + '" data-playlist-index="' + sourceIndex + '">' +
      imgTag +
      '<div style="flex:1;min-width:0"><div class="pl-name">' + escHtml(pl.name) + '<span class="tag-source ' + provider + '" style="margin-left:6px;vertical-align:1px">' + providerLabel + '</span></div><div class="pl-sub">' + pl.trackCount + ' bài · ' + escHtml(pl.creator || '') + '</div></div>' +
      appDelete +
      '</div>';
  }
  var cache = playlistPanelBuildVirtualEntries();
  var listRect = $pl.getBoundingClientRect();
  var panelRect = panel && panel.getBoundingClientRect ? panel.getBoundingClientRect() : { top: 0 };
  var visibleTop = panel ? Math.max(0, panelRect.top - listRect.top) : 0;
  var viewport = Math.max(420, Number(panel && panel.clientHeight) || 620);
  var start = playlistPanelOffsetIndex(cache.offsets, Math.max(0, visibleTop - PLAYLIST_CARD_VIRTUAL_OVERSCAN_PX));
  var end = Math.min(cache.entries.length, playlistPanelOffsetIndex(cache.offsets, visibleTop + viewport + PLAYLIST_CARD_VIRTUAL_OVERSCAN_PX) + 1);
  cache.renderStart = start;
  cache.renderEnd = end;
  var topHeight = cache.offsets[start] || 0;
  var bottomHeight = Math.max(0, cache.totalHeight - (cache.offsets[end] || cache.totalHeight));
  var html = '<div class="playlist-virtual-spacer" aria-hidden="true" style="height:' + Math.round(topHeight) + 'px"></div>';
  for (var entryIndex = start; entryIndex < end; entryIndex++) {
    var entry = cache.entries[entryIndex];
    if (entry.type === 'label') html += '<div class="pl-section-label">' + entry.label + '</div>';
    else if (entry.type === 'card') html += playlistCardHtml(entry.pl, entry.sourceIndex);
    else if (entry.type === 'detail') {
      var entryTop = cache.offsets[entryIndex] || 0;
      var detailRowScrollTop = Math.max(0, visibleTop - entryTop - PLAYLIST_DETAIL_OUTER_CHROME_HEIGHT);
      html += playlistPanelDetailHtml(entry.pl, entry.provider, { scrollTop: detailRowScrollTop, viewport: viewport });
    }
  }
  html += '<div class="playlist-virtual-spacer" aria-hidden="true" style="height:' + Math.round(bottomHeight) + 'px"></div>' + playlistCatalogFooterHtml();
  $pl.innerHTML = html;
  if (panel && opts.preserveScroll) panel.scrollTop = keepTop;
  bindPlaylistPanelDetailScroller();
  if (typeof requestNextPlaylistCatalogPage === 'function' && end >= cache.entries.length - 8) requestNextPlaylistCatalogPage('panel-near-end');
  if (opts.animate && seq === playlistRenderSeq) animateVisiblePanelList($pl, '.pl-card', document.getElementById('playlist-panel'));
}
document.getElementById('pl-list').addEventListener('click', function (e) {
  var cardDelete = e.target && e.target.closest ? e.target.closest('[data-pl-card-delete]') : null;
  if (cardDelete) {
    e.preventDefault(); e.stopPropagation();
    var deleteCard = cardDelete.closest('.pl-card[data-playlist-provider="app"]');
    if (deleteCard) deleteCurrentAppPlaylistCard(deleteCard.getAttribute('data-playlist-id') || '', deleteCard.getAttribute('data-playlist-title') || '');
    return;
  }
  var loadMore = e.target && e.target.closest ? e.target.closest('[data-pl-load-more]') : null;
  if (loadMore) {
    e.preventDefault();
    e.stopPropagation();
    growPlaylistPanelRenderLimit();
    return;
  }
  var detailLoadMore = e.target && e.target.closest ? e.target.closest('[data-pl-detail-load-more]') : null;
  if (detailLoadMore) {
    e.preventDefault();
    e.stopPropagation();
    growPlaylistPanelDetailRenderLimit();
    return;
  }

  var deleteMode = e.target && e.target.closest ? e.target.closest('[data-pl-detail-delete-mode]') : null;
  if (deleteMode) { e.preventDefault(); e.stopPropagation(); enterPlaylistDetailDeleteMode(); return; }
  var deleteCancel = e.target && e.target.closest ? e.target.closest('[data-pl-detail-delete-cancel]') : null;
  if (deleteCancel) { e.preventDefault(); e.stopPropagation(); exitPlaylistDetailDeleteMode(); return; }
  var deleteSelected = e.target && e.target.closest ? e.target.closest('[data-pl-detail-delete-selected]') : null;
  if (deleteSelected) { e.preventDefault(); e.stopPropagation(); deleteSelectedAppPlaylistTracks(); return; }
  var selectAll = e.target && e.target.closest ? e.target.closest('[data-pl-detail-select-all]') : null;
  if (selectAll) {
    e.preventDefault(); e.stopPropagation();
    var selectAllOn = !playlistDetailSelectedAllLoaded();
    (playlistPanelDetailState.tracks || []).forEach(function (song) { playlistDetailSetSelected(song, selectAllOn); });
    renderPlaylistPanelDetailState();
    return;
  }
  var selectBox = e.target && e.target.closest ? e.target.closest('[data-pl-detail-select]') : null;
  if (selectBox) {
    e.preventDefault(); e.stopPropagation();
    togglePlaylistDetailTrackSelection(Number(selectBox.getAttribute('data-pl-detail-select')), !!selectBox.checked);
    return;
  }
  var deletePlaylist = e.target && e.target.closest ? e.target.closest('[data-pl-detail-delete-playlist]') : null;
  if (deletePlaylist) { e.preventDefault(); e.stopPropagation(); deleteCurrentAppPlaylist(); return; }

  var spotifyRetry = e.target.closest && e.target.closest('[data-pl-spotify-retry]');
  if (spotifyRetry) {
    e.preventDefault(); e.stopPropagation();
    refreshUserPlaylists(true, 'spotify');
    return;
  }
  var spotifyReauth = e.target && e.target.closest ? e.target.closest('[data-pl-spotify-reauth],[data-pl-spotify-catalog-reauth]') : null;
  if (spotifyReauth) {
    e.preventDefault(); e.stopPropagation();
    if (typeof showLoginModal === 'function') showLoginModal({ provider: 'spotify' });
    else if (typeof openLoginModal === 'function') openLoginModal('spotify');
    return;
  }

  var detailTop = e.target && e.target.closest ? e.target.closest('[data-pl-detail-top]') : null;
  if (detailTop) {
    e.preventDefault();
    e.stopPropagation();
    scrollPlaylistPanelToTop();
    return;
  }
  var playDetail = e.target && e.target.closest ? e.target.closest('[data-pl-detail-play]') : null;
  if (playDetail) {
    e.preventDefault();
    e.stopPropagation();
    playPlaylistPanelDetail();
    return;
  }
  var collection = e.target && e.target.closest ? e.target.closest('[data-pl-detail-collection]') : null;
  if (collection) {
    e.preventDefault();
    e.stopPropagation();
    togglePlaylistPanelCollection(collection.getAttribute('data-pl-detail-collection') === '1');
    return;
  }
  var artist = e.target && e.target.closest ? e.target.closest('[data-pl-detail-artist]') : null;
  if (artist) {
    e.preventDefault();
    e.stopPropagation();
    openPlaylistPanelDetailArtist(Number(artist.getAttribute('data-pl-detail-artist')));
    return;
  }
  var row = e.target && e.target.closest ? e.target.closest('[data-pl-detail-row]') : null;
  if (row) {
    e.preventDefault();
    e.stopPropagation();
    var rowIndex = Number(row.getAttribute('data-pl-detail-row'));
    if (playlistPanelDetailState.selectMode) {
      togglePlaylistDetailTrackSelection(rowIndex, !playlistDetailIsSelected(playlistPanelDetailState.tracks[rowIndex]));
    } else {
      playPlaylistPanelDetailTrack(rowIndex);
    }
    return;
  }
  var card = e.target && e.target.closest ? e.target.closest('.pl-card') : null;
  if (!card) return;
  var provider = card.getAttribute('data-playlist-provider') || 'youtube';
  var pid = card.getAttribute('data-playlist-id') || '';
  openPlaylistPanelDetail(provider, pid, card.getAttribute('data-playlist-title') || '');
});
