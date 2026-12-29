'use strict';
(function () {
  var bridge = window.desktopWindow || {};
  var STORAGE = {
    mediaFolder: 'shinayuu-v2-background-media-folder',
    mv: 'shinayuu-v2-mv-background-v1'
  };
  var state = {
    local: { tracks: [], sources: [], revision: 0 },
    media: { folderPath: '', folderName: '', items: [] },
    discord: null,
    update: { current: null, latest: null, job: null, pollTimer: 0, config: null },
    mv: { enabled: false, quality: 'max', mode: 'full', currentKey: '', requestToken: 0, descriptorCache: Object.create(null) }
  };
  var copy = {
    vi: {
      mvRestricted: 'YouTube không cho phép nhúng video này.',
      mvRemoved: 'Video riêng tư hoặc đã bị xóa.',
      mvBlocked: 'YouTube chưa cho phép tự phát. Nhấn Thử lại.',
      mvTimeout: 'Trình phát YouTube không phản hồi.',
      mvIdentity: 'YouTube không xác nhận được nguồn phát.',
      mvHls: 'Đang tải video HLS…',
      mvHlsReady: 'Đang phát video HLS theo nhạc.',
      mvWait: 'Hãy phát một bài YouTube Music hoặc YouTube Video để xem MV.', mvLoading: 'Đang tải video…', mvReady: 'Đang hiển thị video của bài hiện tại.', mvFailed: 'Video không khả dụng trong ứng dụng.',
      mvCompat: 'Đang thử định dạng video khác…', mvEmbedding: 'Đang mở trình phát YouTube…',
      mvEmbedded: 'Đang dùng trình phát YouTube. Chất lượng do YouTube chọn.',
      mvRetry: 'Thử lại', mvPlayer: 'Dùng trình phát YouTube', mvOpen: 'Mở YouTube ↗',
      localLibrary: 'Thư viện nhạc trên máy', addLocal: 'Thêm thư mục / file nén', refresh: 'Quét lại', sources: 'Nguồn nhạc', tracks: 'Bài hát', noTracks: 'Chưa có bài hát cục bộ.',
      localHint: 'Theo dõi thư mục nhạc hoặc nhập ZIP / RAR / 7Z. Thư viện được giữ lại sau khi mở lại ứng dụng.',
      mediaLibrary: 'Thư viện nền đa phương tiện', chooseMedia: 'Chọn thư mục ảnh / video', changeFolder: 'Đổi thư mục', all: 'Tất cả', images: 'Ảnh', videos: 'Video', noMedia: 'Chưa có ảnh hoặc video.', apply: 'Áp dụng',
      mvBackground: 'MV của bài đang phát', mvHint: 'Dùng video YouTube đúng của bài hiện tại làm nền, không thay đổi bố cục giao diện hoặc lyrics.', on: 'Bật', off: 'Tắt', full: 'Fill', fit: 'Fit', original: 'Gốc',
      discord: 'Discord Rich Presence', discordId: 'Discord Application ID', configure: 'Lưu cấu hình', reconnect: 'Kết nối lại', portal: 'Mở Discord Developer Portal',
      update: 'Cập nhật ShinaYuu Music', checkUpdate: 'Kiểm tra cập nhật', currentVersion: 'Phiên bản hiện tại', latestVersion: 'Phiên bản mới nhất', upToDate: 'Bạn đang dùng phiên bản mới nhất.',
      updateAvailable: 'Đã có phiên bản mới', updateNow: 'Cập nhật ngay', later: 'Để sau', quickPatch: 'Bản vá nhanh', fullInstaller: 'Bộ cài đầy đủ', updateWithPatch: 'Cập nhật bằng bản vá', downloadFullInstaller: 'Tải bộ cài đầy đủ', chooseUpdateMethod: 'Chọn bản vá nhanh hoặc tải bộ cài đầy đủ để cài đặt.', downloadingUpdate: 'Đang tải bản cập nhật', applyingPatch: 'Đang áp dụng bản vá', preparingInstall: 'Đã tải xong bộ cài', restartNow: 'Khởi động lại ngay', installNow: 'Cài đặt ngay', retry: 'Thử lại', fallbackInstaller: 'Dùng bộ cài đầy đủ', updateReady: 'Bản cập nhật đã sẵn sàng', updateFailed: 'Cập nhật không thành công', releaseNotes: 'Nội dung cập nhật', updateSizeUnknown: 'Không rõ dung lượng', updateChecking: 'Đang kiểm tra phiên bản mới…', updateProgress: 'Tiến trình cập nhật', patchPreferred: 'Ứng dụng sẽ ưu tiên tải bản vá nhỏ và tự chuyển sang bộ cài đầy đủ khi cần.', installerWillClose: 'Bộ cài sẽ mở và ShinaYuu Music sẽ đóng để hoàn tất cập nhật.', restartToFinish: 'Khởi động lại ShinaYuu Music để sử dụng phiên bản mới.',
      close: 'Đóng', search: 'Tìm trong thư viện…', loading: 'Đang tải…', failed: 'Không thể hoàn tất thao tác.', remove: 'Gỡ', play: 'Phát',
      connected: 'Đã kết nối', disconnected: 'Chưa kết nối', notConfigured: 'Chưa cấu hình', saved: 'Đã lưu.', mvUnavailable: 'Bài hiện tại không có video nền phù hợp.',
      runtime: 'ShinaYuu Music 2.0', tools: 'Tính năng ShinaYuu', localCount: '{n} bài cục bộ', mediaCount: '{n} tệp nền', mediaApplied: 'Đã áp dụng nền đa phương tiện.', mediaMissing: 'Không thể mở tệp nền này.', updateUnknown: 'Chưa kiểm tra', updateNotConfigured: 'Chưa cấu hình nguồn cập nhật'
    },
    en: {
      mvRestricted: 'YouTube does not allow this video to be embedded.',
      mvRemoved: 'This video is private or has been removed.',
      mvBlocked: 'YouTube blocked autoplay. Select Retry.',
      mvTimeout: 'The YouTube player did not respond.',
      mvIdentity: 'YouTube could not verify the player origin.',
      mvHls: 'Loading HLS video…',
      mvHlsReady: 'Playing HLS video in sync with audio.',
      mvWait: 'Play a YouTube Music track or YouTube video to see its MV.', mvLoading: 'Loading video…', mvReady: 'Showing the video for this track.', mvFailed: 'Video unavailable in the app.',
      mvCompat: 'Trying another video format…', mvEmbedding: 'Opening the YouTube player…',
      mvEmbedded: 'Using the YouTube player with automatic video quality.',
      mvRetry: 'Retry', mvPlayer: 'Use YouTube player', mvOpen: 'Open YouTube ↗',
      localLibrary: 'Local music library', addLocal: 'Add folder / archive', refresh: 'Rescan', sources: 'Sources', tracks: 'Tracks', noTracks: 'No local tracks yet.',
      localHint: 'Watch music folders or import ZIP / RAR / 7Z archives. The library persists after restart.',
      mediaLibrary: 'Background media library', chooseMedia: 'Choose image / video folder', changeFolder: 'Change folder', all: 'All', images: 'Images', videos: 'Videos', noMedia: 'No images or videos found.', apply: 'Apply',
      mvBackground: 'Now-playing MV background', mvHint: 'Use the exact YouTube video for the current track as the background without changing the UI or lyrics layout.', on: 'On', off: 'Off', full: 'Fill', fit: 'Fit', original: 'Original',
      discord: 'Discord Rich Presence', discordId: 'Discord Application ID', configure: 'Save configuration', reconnect: 'Reconnect', portal: 'Open Discord Developer Portal',
      update: 'ShinaYuu Music updates', checkUpdate: 'Check for updates', currentVersion: 'Current version', latestVersion: 'Latest version', upToDate: 'You are using the latest version.',
      updateAvailable: 'A new version is available', updateNow: 'Update now', later: 'Later', quickPatch: 'Quick patch', fullInstaller: 'Full installer', updateWithPatch: 'Update with patch', downloadFullInstaller: 'Download full installer', chooseUpdateMethod: 'Choose the quick patch or download the full installer.', downloadingUpdate: 'Downloading update', applyingPatch: 'Applying patch', preparingInstall: 'Installer downloaded', restartNow: 'Restart now', installNow: 'Install now', retry: 'Try again', fallbackInstaller: 'Use full installer', updateReady: 'The update is ready', updateFailed: 'Update failed', releaseNotes: 'What is new', updateSizeUnknown: 'Unknown size', updateChecking: 'Checking for a new version…', updateProgress: 'Update progress', patchPreferred: 'The app will prefer the smaller patch and fall back to the full installer when needed.', installerWillClose: 'The installer will open and ShinaYuu Music will close to finish the update.', restartToFinish: 'Restart ShinaYuu Music to use the new version.',
      close: 'Close', search: 'Search the library…', loading: 'Loading…', failed: 'The operation could not be completed.', remove: 'Remove', play: 'Play',
      connected: 'Connected', disconnected: 'Disconnected', notConfigured: 'Not configured', saved: 'Saved.', mvUnavailable: 'The current track has no suitable background video.',
      runtime: 'ShinaYuu Music 2.0', tools: 'ShinaYuu features', localCount: '{n} local tracks', mediaCount: '{n} background files', mediaApplied: 'Background media applied.', mediaMissing: 'This background file cannot be opened.', updateUnknown: 'Not checked', updateNotConfigured: 'Update source is not configured'
    }
  };

  function lang() { return window.appLanguage === 'en' ? 'en' : 'vi'; }
  function t(key, vars) {
    var table = copy[lang()] || copy.vi;
    var text = table[key] == null ? key : table[key];
    vars = vars || {};
    return String(text).replace(/\{(\w+)\}/g, function (_, name) { return vars[name] == null ? '' : vars[name]; });
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function toast(message) {
    try { if (typeof window.showToast === 'function') return window.showToast(message); } catch (_) {}
    console.info('[ShinaYuu2]', message);
  }
  function byId(id) { return document.getElementById(id); }
  function songKey(song) {
    song = song || {};
    return [song.provider || song.source || '', song.youtubeId || song.videoId || song.spotifyId || song.localKey || song.id || song.mid || '', song.name || song.title || '', song.artist || ''].join('|');
  }
  function currentSong() {
    try {
      if (Array.isArray(window.playQueue) && window.currentIdx >= 0) return window.playQueue[window.currentIdx] || null;
    } catch (_) {}
    return null;
  }
  function currentProvider(song) {
    try { if (typeof window.songProviderKey === 'function') return window.songProviderKey(song); } catch (_) {}
    song = song || {};
    if (song.type === 'local' || song.source === 'local' || song.localUrl) return 'local';
    if (song.provider === 'spotify' || song.spotifyId) return 'spotify';
    return song.sourceType === 'video' ? 'youtube-video' : 'youtube';
  }
  function readJson(key, fallback) {
    try { return Object.assign({}, fallback || {}, JSON.parse(localStorage.getItem(key) || '{}')); } catch (_) { return Object.assign({}, fallback || {}); }
  }
  function saveJson(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} }

  function installStyle() {
    if (byId('shinayuu-v2-native-style')) return;
    var style = document.createElement('style');
    style.id = 'shinayuu-v2-native-style';
    style.textContent = [
      '#shinayuu-mv-background{position:fixed;inset:0;width:100%;height:100%;z-index:0;object-fit:cover;object-position:center;opacity:0;visibility:hidden;background:#000;pointer-events:none;transition:opacity .28s ease,visibility .28s ease}',
      'body.shinayuu-mv-active:not(.shinayuu-mv-embedded) #shinayuu-mv-background{opacity:1;visibility:visible}',
      '#shinayuu-mv-embed{position:fixed;inset:0;width:100%;height:100%;border:0;z-index:0;pointer-events:none;opacity:0;transition:opacity .25s ease}',
      'body.shinayuu-mv-embedded #shinayuu-mv-embed{opacity:1}',
      'body.shinayuu-mv-active #album-bg,body.shinayuu-mv-active #album-bg-next,body.shinayuu-mv-active #sy-night{opacity:0!important}',
      'body.shinayuu-mv-active:not(.render-deep-sleep) #canvas-container{opacity:.46!important}',
      '#shinayuu-mv-recovery{display:flex;align-items:center;justify-content:flex-start;flex-wrap:wrap;gap:8px;grid-column:1/-1}',
      '#shinayuu-mv-recovery[hidden],#shinayuu-mv-recovery [hidden]{display:none!important}',
      '#shinayuu-mv-recovery a{font-size:12px;color:#bcdfff}',
      'body.shinayuu-mv-active[data-shinayuu-mv-mode="fit"] #shinayuu-mv-background{object-fit:contain}',
      'body.shinayuu-mv-active[data-shinayuu-mv-mode="original"] #shinayuu-mv-background{width:auto;height:auto;max-width:100%;max-height:100%;inset:0;margin:auto;object-fit:contain}',
      'body.shinayuu-mv-active #custom-bg-video{opacity:0!important}',
      'body.shinayuu-mv-active #custom-bg::before{opacity:0!important}',
      '.shinayuu-native-row{display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:center;gap:10px}',
      '.shinayuu-native-mark{display:grid;place-items:center;width:36px;height:36px;border:1px solid rgba(255,255,255,.15);border-radius:12px;background:rgba(255,255,255,.06);font:700 10px/1 Inter,sans-serif;letter-spacing:.08em;color:rgba(255,255,255,.82)}',
      '.shinayuu-native-row-actions{display:flex;align-items:center;justify-content:flex-end;gap:5px;flex-wrap:wrap}',
      '.shinayuu-native-status-card{margin:10px 0;padding:12px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:rgba(255,255,255,.035)}',
      '.shinayuu-native-status-card h4{margin:0 0 5px;font:700 12px/1.3 Inter,sans-serif;color:#fff}',
      '.shinayuu-native-status-card p{margin:0 0 9px;font:500 10px/1.45 Inter,sans-serif;color:rgba(255,255,255,.58)}',
      '.shinayuu-native-status-actions{display:flex;gap:6px;flex-wrap:wrap}',
      '#shinayuu-native-modal{position:fixed;inset:0;z-index:12050;display:none;align-items:center;justify-content:center;padding:56px 24px 28px;background:rgba(0,0,0,.64);backdrop-filter:blur(12px)}',
      '#shinayuu-native-modal.show{display:flex}',
      '.shinayuu-native-dialog{width:min(980px,94vw);height:min(720px,84vh);display:flex;flex-direction:column;overflow:hidden;border:1px solid rgba(255,255,255,.16);border-radius:24px;background:linear-gradient(160deg,rgba(21,24,34,.97),rgba(7,9,14,.96));box-shadow:0 30px 90px rgba(0,0,0,.55)}',
      '.shinayuu-native-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:17px 20px;border-bottom:1px solid rgba(255,255,255,.09)}',
      '.shinayuu-native-head h2{margin:0;font:700 18px/1.2 Inter,sans-serif;color:#fff}',
      '.shinayuu-native-head button{width:34px;height:34px;border:0;border-radius:12px;background:rgba(255,255,255,.08);color:#fff;font-size:20px;cursor:pointer}',
      '.shinayuu-native-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 18px;border-bottom:1px solid rgba(255,255,255,.07)}',
      '.shinayuu-native-toolbar input{flex:1;min-width:180px;height:36px;padding:0 12px;border:1px solid rgba(255,255,255,.13);border-radius:11px;background:rgba(0,0,0,.24);color:#fff;outline:none}',
      '.shinayuu-native-button{height:34px;padding:0 12px;border:1px solid rgba(255,255,255,.13);border-radius:11px;background:rgba(255,255,255,.07);color:#fff;font:600 11px/1 Inter,sans-serif;cursor:pointer}',
      '.shinayuu-native-button.primary{background:rgba(85,214,255,.17);border-color:rgba(85,214,255,.32)}',
      '.shinayuu-native-body{flex:1;min-height:0;overflow:auto;padding:16px 18px;overscroll-behavior:contain;contain:layout paint style}',
      '.shinayuu-native-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}',
      '.shinayuu-media-card{position:relative;min-height:130px;overflow:hidden;border:1px solid rgba(255,255,255,.1);border-radius:15px;background:rgba(255,255,255,.04);cursor:pointer}',
      '.shinayuu-media-card img{display:block;width:100%;height:110px;object-fit:cover;background:#090b10}',
      '.shinayuu-media-card .video-placeholder{display:grid;place-items:center;width:100%;height:110px;background:radial-gradient(circle at 50% 35%,rgba(77,198,255,.16),rgba(0,0,0,.35));font:800 13px/1 Inter,sans-serif;letter-spacing:.12em;color:rgba(255,255,255,.72)}',
      '.shinayuu-media-card span{display:block;padding:8px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:600 10px/1.3 Inter,sans-serif;color:rgba(255,255,255,.82)}',
      '.shinayuu-track-list{display:grid;gap:6px}',
      '.shinayuu-track-row{display:grid;grid-template-columns:42px minmax(0,1fr) auto;align-items:center;gap:10px;padding:7px 9px;border:1px solid transparent;border-radius:13px;background:rgba(255,255,255,.035);cursor:pointer}',
      '.shinayuu-track-row:hover{border-color:rgba(255,255,255,.13);background:rgba(255,255,255,.075)}',
      '.shinayuu-track-row img,.shinayuu-track-cover{width:42px;height:42px;border-radius:10px;object-fit:cover;background:linear-gradient(145deg,rgba(87,230,255,.18),rgba(126,91,255,.15))}',
      '.shinayuu-track-copy{min-width:0}.shinayuu-track-copy strong,.shinayuu-track-copy small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.shinayuu-track-copy strong{font:650 11px/1.4 Inter,sans-serif;color:#fff}.shinayuu-track-copy small{font:500 10px/1.35 Inter,sans-serif;color:rgba(255,255,255,.55)}',
      '.shinayuu-source-list{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:12px}.shinayuu-source-chip{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid rgba(255,255,255,.1);border-radius:11px;background:rgba(255,255,255,.04);font:600 10px/1 Inter,sans-serif;color:rgba(255,255,255,.7)}',
      '.shinayuu-source-chip button{border:0;background:transparent;color:rgba(255,255,255,.6);cursor:pointer}',
      '.shinayuu-empty{display:grid;place-items:center;min-height:180px;padding:24px;text-align:center;color:rgba(255,255,255,.5);font:600 12px/1.6 Inter,sans-serif}',
      '.shinayuu-config-form{display:grid;gap:10px;max-width:620px}.shinayuu-config-form label{font:600 11px/1.3 Inter,sans-serif;color:rgba(255,255,255,.7)}.shinayuu-config-form input{height:40px;padding:0 12px;border:1px solid rgba(255,255,255,.13);border-radius:11px;background:rgba(0,0,0,.24);color:#fff;outline:none}',
      '#shinayuu-native-modal[data-kind="discord"]{background:radial-gradient(circle at 50% 18%,rgba(101,79,197,.19),rgba(0,0,0,.68) 48%);backdrop-filter:blur(18px) saturate(1.18)}',
      '#shinayuu-native-modal[data-kind="discord"] .shinayuu-native-dialog{width:min(680px,94vw);height:auto;max-height:min(760px,90vh);border-color:rgba(196,185,255,.24);background:linear-gradient(145deg,rgba(31,26,53,.88),rgba(10,12,22,.82));box-shadow:0 34px 110px rgba(0,0,0,.62),inset 0 1px 0 rgba(255,255,255,.1);backdrop-filter:blur(28px) saturate(1.34)}',
      '#shinayuu-native-modal[data-kind="discord"] .shinayuu-native-toolbar{display:none}',
      '#shinayuu-native-modal[data-kind="discord"] .shinayuu-native-body{padding:18px;overflow:auto}',
      '.shinayuu-discord-liquid{display:grid;gap:13px}.shinayuu-discord-modal-hero{display:grid;grid-template-columns:58px minmax(0,1fr) auto;align-items:center;gap:13px;padding:15px;border:1px solid rgba(255,255,255,.11);border-radius:18px;background:linear-gradient(135deg,rgba(145,108,255,.13),rgba(81,210,255,.07));box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}',
      '.shinayuu-discord-modal-avatar{display:block;box-sizing:border-box;flex:0 0 58px;width:58px;height:58px;min-width:0;min-height:0;max-width:100%;max-height:100%;overflow:hidden;border-radius:17px;object-fit:cover;background:linear-gradient(145deg,#7866dc,#4daee7);box-shadow:0 12px 28px rgba(0,0,0,.25)}.shinayuu-discord-modal-avatar.fallback{display:grid;place-items:center;font:800 16px/1 Inter,sans-serif;color:#fff}',
      '.shinayuu-discord-preview{min-width:0;overflow:hidden;box-sizing:border-box}.shinayuu-discord-preview-icon{position:relative;box-sizing:border-box;display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;min-width:42px;min-height:42px;max-width:42px;max-height:42px;overflow:hidden;border-radius:12px}.shinayuu-discord-preview-icon img{display:block!important;box-sizing:border-box!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:100%!important;max-height:100%!important;object-fit:contain!important;object-position:center!important;margin:0!important;padding:0!important;border:0!important;border-radius:inherit!important}',
      '.shinayuu-discord-modal-copy{min-width:0}.shinayuu-discord-kicker{display:block;margin-bottom:5px;font:750 8px/1 Inter,sans-serif;letter-spacing:.16em;color:rgba(176,202,255,.66)}.shinayuu-discord-modal-copy h3{margin:0;font:750 16px/1.2 Inter,sans-serif;color:#fff}.shinayuu-discord-modal-copy p{margin:5px 0 0;font:500 10px/1.45 Inter,sans-serif;color:rgba(255,255,255,.56)}',
      '.shinayuu-discord-status{padding:6px 9px;border:1px solid rgba(255,255,255,.1);border-radius:999px;background:rgba(255,255,255,.055);font:700 9px/1 Inter,sans-serif;color:rgba(255,255,255,.58)}.shinayuu-discord-status.online{border-color:rgba(86,237,174,.28);background:rgba(57,213,148,.11);color:#8ff3c5}',
      '.shinayuu-discord-preview{display:grid;grid-template-columns:42px minmax(0,1fr) auto;align-items:center;gap:10px;padding:11px 12px;border:1px solid rgba(255,255,255,.09);border-radius:15px;background:rgba(9,10,18,.38)}.shinayuu-discord-preview-icon{display:grid;place-items:center;width:42px;height:42px;border-radius:12px;background:linear-gradient(145deg,rgba(112,92,222,.9),rgba(71,170,226,.85));font:800 10px/1 Inter,sans-serif;color:#fff}.shinayuu-discord-preview strong,.shinayuu-discord-preview span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.shinayuu-discord-preview strong{font:700 11px/1.35 Inter,sans-serif;color:#fff}.shinayuu-discord-preview span{font:500 9.5px/1.35 Inter,sans-serif;color:rgba(255,255,255,.55)}.shinayuu-discord-preview small{font:600 8px/1 Inter,sans-serif;color:rgba(255,255,255,.35)}',
      '.shinayuu-discord-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;min-width:0}.shinayuu-discord-fields label{display:grid;min-width:0;gap:5px;padding:11px;border:1px solid rgba(255,255,255,.09);border-radius:14px;background:rgba(255,255,255,.035)}.shinayuu-discord-fields label>span{font:700 10px/1.2 Inter,sans-serif;color:rgba(255,255,255,.84)}.shinayuu-discord-fields label>small{min-height:26px;font:500 8.5px/1.4 Inter,sans-serif;color:rgba(255,255,255,.42)}.shinayuu-discord-fields input{box-sizing:border-box;width:100%;min-width:0;max-width:100%;height:38px;padding:0 11px;border:1px solid rgba(255,255,255,.11);border-radius:11px;background:rgba(2,4,10,.34);color:#fff;outline:none;box-shadow:inset 0 1px 0 rgba(255,255,255,.045)}.shinayuu-discord-fields input:focus{border-color:rgba(120,213,255,.42);box-shadow:0 0 0 3px rgba(95,185,255,.08),inset 0 1px 0 rgba(255,255,255,.05)}.shinayuu-discord-image-picker{grid-column:1/-1}.shinayuu-discord-image-picker input[type=file]{height:auto;min-height:38px;padding:7px;font-size:10px}.shinayuu-discord-image-note{display:block;grid-column:1/-1;font:500 9px/1.5 Inter,sans-serif;color:rgba(255,255,255,.46)}',
      '.shinayuu-discord-switches{display:grid;grid-template-columns:1fr 1fr;gap:10px}.shinayuu-discord-switches label{display:flex;align-items:flex-start;gap:9px;padding:11px;border:1px solid rgba(255,255,255,.08);border-radius:14px;background:rgba(255,255,255,.03);cursor:pointer}.shinayuu-discord-switches input{margin-top:2px;accent-color:#8e7cff}.shinayuu-discord-switches strong,.shinayuu-discord-switches small{display:block}.shinayuu-discord-switches strong{font:650 9.5px/1.3 Inter,sans-serif;color:rgba(255,255,255,.8)}.shinayuu-discord-switches small{margin-top:3px;font:500 8px/1.4 Inter,sans-serif;color:rgba(255,255,255,.4)}',
      '.shinayuu-discord-diagnostic{padding:10px 11px;border:1px solid rgba(255,255,255,.075);border-radius:12px;background:rgba(0,0,0,.18);font:500 9px/1.45 Inter,sans-serif;color:rgba(255,255,255,.52)}.shinayuu-discord-actions{display:flex;justify-content:flex-end;gap:7px;flex-wrap:wrap}.shinayuu-discord-actions .primary{min-width:138px}',
      '@media(max-width:620px){.shinayuu-discord-modal-hero{grid-template-columns:48px minmax(0,1fr)}.shinayuu-discord-modal-avatar{width:48px;height:48px;border-radius:14px}.shinayuu-discord-status{grid-column:1/-1;justify-self:start}.shinayuu-discord-fields,.shinayuu-discord-switches{grid-template-columns:1fr}}',
      '#shinayuu-discord-settings-panel{position:fixed;inset:0;z-index:12150;display:none;align-items:center;justify-content:center;padding:34px;background:rgba(3,5,12,.62);backdrop-filter:blur(18px) saturate(1.18);-webkit-backdrop-filter:blur(18px) saturate(1.18)}',
      '#shinayuu-discord-settings-panel.show{display:flex}',
      '.shinayuu-discord-panel-backdrop{position:absolute;inset:0}',
      '.shinayuu-discord-panel-dialog{position:relative;width:min(760px,94vw);max-height:min(820px,90vh);display:flex;flex-direction:column;overflow:hidden;border:1px solid rgba(203,194,255,.24);border-radius:26px;background:linear-gradient(145deg,rgba(33,28,57,.91),rgba(8,10,19,.86));box-shadow:0 38px 130px rgba(0,0,0,.62),inset 0 1px 0 rgba(255,255,255,.12),0 0 70px rgba(105,96,255,.09);backdrop-filter:blur(34px) saturate(1.34);-webkit-backdrop-filter:blur(34px) saturate(1.34)}',
      '.shinayuu-discord-panel-head{position:relative;display:flex;align-items:center;justify-content:space-between;gap:14px;padding:18px 20px;border-bottom:1px solid rgba(255,255,255,.09);background:linear-gradient(135deg,rgba(145,108,255,.10),rgba(81,210,255,.035))}',
      '.shinayuu-discord-panel-head>div{display:grid;gap:4px}.shinayuu-discord-panel-head span{font:800 7.5px/1 Inter,Segoe UI,sans-serif;letter-spacing:.17em;color:rgba(176,202,255,.64)}.shinayuu-discord-panel-head h2{margin:0;font:750 18px/1.2 Inter,Segoe UI,sans-serif;color:#fff}',
      '.shinayuu-discord-panel-close{all:unset;display:grid;place-items:center;width:34px;height:34px;border:1px solid rgba(255,255,255,.10);border-radius:11px;background:rgba(255,255,255,.055);color:#fff;font:600 20px/1 Inter,Segoe UI,sans-serif;cursor:pointer}.shinayuu-discord-panel-close:hover{background:rgba(255,255,255,.095)}',
      '.shinayuu-discord-panel-body{min-height:0;overflow:auto;padding:17px 19px 20px}.shinayuu-discord-panel-content{max-width:720px;margin:0 auto}',
      '@media(max-width:680px){#shinayuu-discord-settings-panel{padding:10px}.shinayuu-discord-panel-dialog{width:100%;max-height:96vh;border-radius:20px}.shinayuu-discord-panel-head{padding:14px 15px}.shinayuu-discord-panel-body{padding:12px}.shinayuu-discord-panel-head h2{font-size:16px}}',
      '#shinayuu-native-modal[data-kind="update"]{padding:24px}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-native-dialog{width:min(520px,calc(100vw - 48px));height:auto;max-height:min(430px,calc(100vh - 48px));margin:auto;border-radius:18px}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-native-head{padding:13px 15px}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-native-head h2{font-size:15px}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-native-head button{width:30px;height:30px;border-radius:10px;font-size:18px}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-native-toolbar{display:none}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-native-body{flex:0 1 auto;padding:15px;overflow:auto}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-config-form{gap:7px;max-width:none}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-config-form input{height:36px}',
      '#shinayuu-native-modal[data-kind="update"] .shinayuu-empty{min-height:120px;padding:18px}',
      '.shinayuu-update-shell{display:grid;gap:13px}',
      '.shinayuu-update-hero{display:grid;grid-template-columns:52px minmax(0,1fr);align-items:center;gap:12px;padding:13px;border:1px solid rgba(116,222,255,.2);border-radius:15px;background:linear-gradient(135deg,rgba(75,196,255,.1),rgba(139,102,255,.08))}',
      '.shinayuu-update-logo{position:relative;display:grid;place-items:center;overflow:hidden;flex:0 0 52px;width:52px;min-width:52px;max-width:52px;height:52px;min-height:52px;max-height:52px;border-radius:15px;background:linear-gradient(145deg,rgba(97,222,255,.24),rgba(136,93,255,.22));box-shadow:inset 0 0 0 1px rgba(255,255,255,.13);font:850 13px/1 Inter,sans-serif;letter-spacing:.08em;color:#fff}.shinayuu-update-logo>img{display:block!important;width:42px!important;height:42px!important;min-width:0!important;min-height:0!important;max-width:42px!important;max-height:42px!important;object-fit:contain!important;object-position:center!important;border:0!important;border-radius:12px!important;margin:0!important;padding:0!important;box-shadow:none!important}.shinayuu-update-logo-badge{position:absolute;right:2px;bottom:2px;display:grid;place-items:center;width:16px;height:16px;border-radius:999px;background:rgba(8,12,22,.92);box-shadow:0 0 0 1px rgba(255,255,255,.22);font:800 9px/1 Inter,sans-serif;color:#fff}',
      '.shinayuu-update-copy strong,.shinayuu-update-copy span{display:block}.shinayuu-update-copy strong{font:750 14px/1.35 Inter,sans-serif;color:#fff}.shinayuu-update-copy span{margin-top:5px;font:600 10px/1.4 Inter,sans-serif;color:rgba(255,255,255,.58)}',
      '.shinayuu-update-version{display:flex;align-items:center;justify-content:center;gap:9px;padding:9px 12px;border-radius:12px;background:rgba(0,0,0,.22);font:750 11px/1 Inter,sans-serif;color:rgba(255,255,255,.82)}',
      '.shinayuu-update-version b{color:#82e5ff}.shinayuu-update-notes{display:grid;gap:6px;padding:0 2px}.shinayuu-update-notes h3{margin:0 0 2px;font:720 11px/1.3 Inter,sans-serif;color:rgba(255,255,255,.82)}.shinayuu-update-note{position:relative;padding-left:14px;font:500 10.5px/1.45 Inter,sans-serif;color:rgba(255,255,255,.62)}.shinayuu-update-note:before{content:"";position:absolute;left:2px;top:.55em;width:4px;height:4px;border-radius:50%;background:#7ddfff}',
      '.shinayuu-update-mode{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 11px;border:1px solid rgba(255,255,255,.09);border-radius:12px;background:rgba(255,255,255,.035)}.shinayuu-update-mode strong{font:700 10.5px/1.35 Inter,sans-serif;color:#fff}.shinayuu-update-mode span{font:550 9.5px/1.35 Inter,sans-serif;color:rgba(255,255,255,.5);text-align:right}',
      '.shinayuu-update-progress{display:grid;gap:7px;padding:11px;border:1px solid rgba(255,255,255,.09);border-radius:12px;background:rgba(0,0,0,.2)}.shinayuu-update-progress-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font:650 10px/1.3 Inter,sans-serif;color:rgba(255,255,255,.74)}.shinayuu-update-progress-track{height:7px;overflow:hidden;border-radius:999px;background:rgba(255,255,255,.08)}.shinayuu-update-progress-fill{height:100%;width:0;border-radius:inherit;background:linear-gradient(90deg,#6adfff,#9c7dff);transition:width .22s ease}.shinayuu-update-progress-meta{display:flex;justify-content:space-between;gap:10px;font:500 9px/1.35 Inter,sans-serif;color:rgba(255,255,255,.45)}',
      '.shinayuu-update-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}.shinayuu-update-actions .shinayuu-native-button{min-width:104px}.shinayuu-update-actions .primary{min-width:136px}',
      '#fx-update-now-btn{width:100%;min-height:39px;margin-top:7px;border:1px solid rgba(102,222,255,.28);border-radius:11px;background:linear-gradient(135deg,rgba(65,198,255,.15),rgba(143,94,255,.13));color:#fff;font:750 10.5px/1 Inter,sans-serif;cursor:pointer}#fx-update-now-btn[hidden],#shinayuu-native-update-now[hidden]{display:none!important}',
      '@media(max-width:900px){.shinayuu-native-dialog{width:96vw;height:88vh}.shinayuu-native-grid{grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}}',
      '@media(max-width:680px){#shinayuu-native-modal{padding:48px 8px 8px}.shinayuu-native-dialog{width:100%;height:94vh;border-radius:18px}.shinayuu-native-row{grid-template-columns:38px minmax(0,1fr)}.shinayuu-native-row-actions{grid-column:1/-1;justify-content:flex-start}.shinayuu-native-toolbar{padding:10px}.shinayuu-native-body{padding:10px}.shinayuu-native-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function ensureModal() {
    var modal = byId('shinayuu-native-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'shinayuu-native-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = '<div class="shinayuu-native-dialog" onclick="event.stopPropagation()"><div class="shinayuu-native-head"><h2 id="shinayuu-native-modal-title">ShinaYuu Music 2.0</h2><button type="button" id="shinayuu-native-close">×</button></div><div class="shinayuu-native-toolbar" id="shinayuu-native-toolbar"></div><div class="shinayuu-native-body" id="shinayuu-native-body"></div></div>';
    modal.addEventListener('click', closeModal);
    document.body.appendChild(modal);
    byId('shinayuu-native-close').addEventListener('click', closeModal);
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !modal.classList.contains('show')) return;
      event.preventDefault();
      event.stopPropagation();
      closeModal();
    }, true);
    return modal;
  }
  function openModal(title, toolbarHtml, bodyHtml, kind) {
    ensureModal();
    var modal = byId('shinayuu-native-modal');
    byId('shinayuu-native-modal-title').textContent = title;
    byId('shinayuu-native-toolbar').innerHTML = toolbarHtml || '';
    byId('shinayuu-native-body').innerHTML = bodyHtml || '';
    modal.dataset.kind = String(kind || 'default');
    modal.classList.add('show');
  }
  function closeModal() { var modal = byId('shinayuu-native-modal'); if (modal) { modal.classList.remove('show'); modal.dataset.kind = ''; } }

  async function loadLocalLibrary(force) {
    if (typeof bridge.getLocalMusicLibrary !== 'function') return state.local;
    var result = force && typeof bridge.refreshLocalMusicLibrary === 'function' ? await bridge.refreshLocalMusicLibrary() : await bridge.getLocalMusicLibrary();
    if (result && Array.isArray(result.tracks)) state.local = result;
    refreshNativeStatusCards();
    return state.local;
  }
  async function addLocalSource() {
    try {
      if (typeof bridge.addLocalMusicSource !== 'function') throw new Error('LOCAL_LIBRARY_UNAVAILABLE');
      var result = await bridge.addLocalMusicSource();
      if (result && result.canceled) return;
      if (result && Array.isArray(result.tracks)) state.local = result;
      else await loadLocalLibrary(false);
      openLocalLibrary();
    } catch (error) { console.warn(error); toast(t('failed')); }
  }
  function localToolbar() {
    return '<input id="shinayuu-local-search" type="search" placeholder="' + escapeHtml(t('search')) + '">' +
      '<button class="shinayuu-native-button primary" id="shinayuu-local-add" type="button">' + escapeHtml(t('addLocal')) + '</button>' +
      '<button class="shinayuu-native-button" id="shinayuu-local-refresh" type="button">' + escapeHtml(t('refresh')) + '</button>';
  }
  function localBodyHtml(query) {
    var tracks = Array.isArray(state.local.tracks) ? state.local.tracks : [];
    var sources = Array.isArray(state.local.sources) ? state.local.sources : [];
    var needle = String(query || '').trim().toLowerCase();
    var filtered = tracks.filter(function (track) {
      if (!needle) return true;
      return [track.name, track.title, track.artist, track.album].join(' ').toLowerCase().indexOf(needle) >= 0;
    });
    var sourceHtml = '<div class="shinayuu-source-list">' + sources.map(function (source) {
      return '<div class="shinayuu-source-chip"><span>' + escapeHtml(source.label || source.path || source.id) + ' · ' + Number(source.trackCount || 0) + '</span><button type="button" data-remove-source="' + escapeHtml(source.id || '') + '" title="' + escapeHtml(t('remove')) + '">×</button></div>';
    }).join('') + '</div>';
    if (!filtered.length) return sourceHtml + '<div class="shinayuu-empty">' + escapeHtml(t('noTracks')) + '<br>' + escapeHtml(t('localHint')) + '</div>';
    var visible = filtered.slice(0, 400);
    return sourceHtml + '<div class="shinayuu-track-list">' + visible.map(function (track) {
      var id = track.localKey || track.id || '';
      var cover = track.cover ? '<img loading="lazy" decoding="async" src="' + escapeHtml(track.cover) + '" alt="">' : '<div class="shinayuu-track-cover"></div>';
      return '<div class="shinayuu-track-row" data-local-track="' + escapeHtml(id) + '">' + cover + '<div class="shinayuu-track-copy"><strong data-i18n-skip>' + escapeHtml(track.name || track.title || 'Unknown') + '</strong><small data-i18n-skip>' + escapeHtml([track.artist, track.album].filter(Boolean).join(' · ')) + '</small></div><button class="shinayuu-native-button" type="button">' + escapeHtml(t('play')) + '</button></div>';
    }).join('') + '</div>';
  }
  function bindLocalModal() {
    var search = byId('shinayuu-local-search');
    if (search) search.addEventListener('input', function () { byId('shinayuu-native-body').innerHTML = localBodyHtml(search.value); bindLocalBody(); });
    var add = byId('shinayuu-local-add'); if (add) add.addEventListener('click', addLocalSource);
    var refresh = byId('shinayuu-local-refresh'); if (refresh) refresh.addEventListener('click', async function () { refresh.disabled = true; await loadLocalLibrary(true); refresh.disabled = false; openLocalLibrary(search ? search.value : ''); });
    bindLocalBody();
  }
  function bindLocalBody() {
    var body = byId('shinayuu-native-body'); if (!body) return;
    body.onclick = async function (event) {
      var remove = event.target.closest && event.target.closest('[data-remove-source]');
      if (remove) {
        event.stopPropagation();
        if (typeof bridge.removeLocalMusicSource === 'function') {
          var result = await bridge.removeLocalMusicSource(remove.getAttribute('data-remove-source') || '');
          if (result && Array.isArray(result.tracks)) state.local = result;
          openLocalLibrary();
        }
        return;
      }
      var row = event.target.closest && event.target.closest('[data-local-track]');
      if (!row) return;
      var id = row.getAttribute('data-local-track') || '';
      var tracks = Array.isArray(state.local.tracks) ? state.local.tracks : [];
      var index = tracks.findIndex(function (track) { return String(track.localKey || track.id || '') === id; });
      if (index < 0) return;
      window.playlist = tracks.slice();
      closeModal();
      if (typeof window.playSearchResult === 'function') window.playSearchResult(index);
    };
  }
  async function openLocalLibrary(query) {
    openModal(t('localLibrary'), localToolbar(), '<div class="shinayuu-empty">' + escapeHtml(t('loading')) + '</div>');
    try { await loadLocalLibrary(false); } catch (error) { console.warn(error); }
    byId('shinayuu-native-body').innerHTML = localBodyHtml(query || '');
    bindLocalModal();
    var search = byId('shinayuu-local-search'); if (search && query) search.value = query;
  }

  async function chooseMediaFolder() {
    try {
      if (typeof bridge.chooseBackgroundMediaFolder !== 'function') throw new Error('BACKGROUND_LIBRARY_UNAVAILABLE');
      var result = await bridge.chooseBackgroundMediaFolder();
      if (!result || result.canceled) return;
      if (result.ok) {
        state.media = result;
        try { localStorage.setItem(STORAGE.mediaFolder, result.folderPath || ''); } catch (_) {}
        openMediaLibrary();
      }
    } catch (error) { console.warn(error); toast(t('failed')); }
  }
  async function loadRememberedMedia() {
    var folder = '';
    try { folder = localStorage.getItem(STORAGE.mediaFolder) || ''; } catch (_) {}
    if (!folder || typeof bridge.getCachedBackgroundMediaFolder !== 'function') return state.media;
    var result = await bridge.getCachedBackgroundMediaFolder(folder);
    if (result && result.ok) state.media = result;
    refreshNativeStatusCards();
    return state.media;
  }
  function mediaToolbar() {
    var hasFolder = !!state.media.folderPath;
    var folderLabel = state.media.folderPath || state.media.folderName || (hasFolder ? '' : t('noMedia'));
    var countLabel = t('mediaCount', { n: (state.media.items || []).length });
    return '<input id="shinayuu-media-search" type="search" placeholder="' + escapeHtml(t('search')) + '">' +
      '<button class="shinayuu-native-button primary" id="shinayuu-media-folder" type="button">' + escapeHtml(hasFolder ? t('changeFolder') : t('chooseMedia')) + '</button>' +
      '<button class="shinayuu-native-button active" data-media-filter="all" type="button">' + escapeHtml(t('all')) + '</button>' +
      '<button class="shinayuu-native-button" data-media-filter="image" type="button">' + escapeHtml(t('images')) + '</button>' +
      '<button class="shinayuu-native-button" data-media-filter="video" type="button">' + escapeHtml(t('videos')) + '</button>' +
      '<div class="shinayuu-media-folder-meta"><span title="' + escapeHtml(folderLabel) + '">' + escapeHtml(folderLabel) + '</span><span>' + escapeHtml(countLabel) + '</span></div>';
  }
  function mediaBodyHtml(filter, query) {
    filter = filter || 'all';
    var needle = String(query || '').trim().toLowerCase();
    var items = (Array.isArray(state.media.items) ? state.media.items : []).filter(function (item) {
      return (filter === 'all' || item.type === filter) && (!needle || String(item.name || item.relativePath || '').toLowerCase().indexOf(needle) >= 0);
    }).slice(0, 400);
    if (!items.length) return '<div class="shinayuu-empty">' + escapeHtml(t('noMedia')) + '</div>';
    return '<div class="shinayuu-native-grid">' + items.map(function (item) {
      var preview = item.type === 'image' ? '<img loading="lazy" decoding="async" src="' + escapeHtml(item.url) + '" alt="">' : '<video muted playsinline preload="metadata" src="' + escapeHtml(item.url) + '"></video>';
      return '<div class="shinayuu-media-card" data-media-id="' + escapeHtml(item.id || '') + '">' + preview + '<span data-i18n-skip>' + escapeHtml(item.name || item.relativePath || '') + '</span></div>';
    }).join('') + '</div>';
  }
  function bindMediaModal() {
    var filter = 'all';
    var search = byId('shinayuu-media-search');
    function render() { byId('shinayuu-native-body').innerHTML = mediaBodyHtml(filter, search ? search.value : ''); bindMediaBody(); }
    if (search) search.addEventListener('input', render);
    var choose = byId('shinayuu-media-folder'); if (choose) choose.addEventListener('click', chooseMediaFolder);
    Array.prototype.forEach.call(document.querySelectorAll('[data-media-filter]'), function (button) {
      button.addEventListener('click', function () {
        filter = button.getAttribute('data-media-filter') || 'all';
        Array.prototype.forEach.call(document.querySelectorAll('[data-media-filter]'), function (item) { item.classList.toggle('active', item === button); });
        render();
      });
    });
    bindMediaBody();
  }
  function bindMediaBody() {
    var body = byId('shinayuu-native-body'); if (!body) return;
    body.onclick = function (event) {
      var card = event.target.closest && event.target.closest('[data-media-id]');
      if (!card) return;
      var id = card.getAttribute('data-media-id') || '';
      var item = (state.media.items || []).find(function (entry) { return String(entry.id || '') === id; });
      if (!item) return;
      if (!item.url) { toast(t('mediaMissing')); return; }
      if (typeof window.setCustomBackgroundMedia === 'function') {
        var applied = window.setCustomBackgroundMedia({ type: item.type, src: item.url, name: item.name, mime: item.mime, size: item.size }, true);
        if (applied && applied.type === item.type && String(applied.src || '') === String(item.url || '')) {
          toast(t('mediaApplied'));
          closeModal();
        } else {
          toast(t('mediaMissing'));
        }
      }
    };
  }
  async function openMediaLibrary() {
    if (!state.media.items.length) await loadRememberedMedia().catch(function () {});
    openModal(t('mediaLibrary'), mediaToolbar(), mediaBodyHtml('all', ''), 'media');
    bindMediaModal();
  }

  function ensureMvVideo() {
    var video = byId('shinayuu-mv-background');
    if (video) return video;
    var stage = byId('canvas-container');
    if (!stage) return null;
    video = document.createElement('video');
    video.id = 'shinayuu-mv-background';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.setAttribute('aria-hidden', 'true');
    // Above the album and background layers, below the existing 3D scene.
    stage.parentNode.insertBefore(video, stage);
    return video;
  }
  function loadMvState() {
    state.mv = Object.assign(state.mv, readJson(STORAGE.mv, { enabled: false, quality: 'max', mode: 'full' }));
    if (!/^(fhd|2k|4k|max)$/.test(state.mv.quality)) state.mv.quality = 'max';
    if (!/^(full|fit|original)$/.test(state.mv.mode)) state.mv.mode = 'full';
    applyMvUi();
  }
  function saveMvState() { saveJson(STORAGE.mv, { enabled: !!state.mv.enabled, quality: state.mv.quality, mode: state.mv.mode }); }
  function applyMvUi() {
    document.body.setAttribute('data-shinayuu-mv-mode', state.mv.mode);
    var toggle = byId('shinayuu-mv-toggle');
    if (toggle) { toggle.textContent = state.mv.enabled ? t('on') : t('off'); toggle.classList.toggle('active', !!state.mv.enabled); }
    Array.prototype.forEach.call(document.querySelectorAll('[data-shinayuu-mv-quality]'), function (button) { button.classList.toggle('active', button.getAttribute('data-shinayuu-mv-quality') === state.mv.quality); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-shinayuu-mv-mode]'), function (button) { button.classList.toggle('active', button.getAttribute('data-shinayuu-mv-mode') === state.mv.mode); });
    var mark = byId('shinayuu-mv-mark');
    if (mark) mark.setAttribute('aria-pressed', String(state.mv.enabled));
    if (toggle) toggle.setAttribute('aria-pressed', String(state.mv.enabled));
    if (!state.mv.enabled) stopMvVideo();
    showMvStatus(state.mv.enabled ? state.mv.status || 'mvWait' : 'mvHint');
  }
  function setMvEnabled(enabled) {
    state.mv.enabled = !!enabled;
    saveMvState();
    applyMvUi();
    if (state.mv.enabled) {
      if (!videoIdForSong(currentSong())) toast(t('mvWait'));
      updateMvForCurrentTrack(true);
    }
  }
  function setMvQuality(quality) {
    if (!/^(fhd|2k|4k|max)$/.test(quality)) return;
    state.mv.quality = quality;
    saveMvState(); applyMvUi(); updateMvForCurrentTrack(true);
  }
  function setMvMode(mode) { if (/^(full|fit|original)$/.test(mode)) { state.mv.mode = mode; saveMvState(); applyMvUi(); } }
  function showMvStatus(key) {
    state.mv.status = key;
    var hint = byId('shinayuu-mv-hint');
    var message = t(key);
    if (key === 'mvFailed' && state.mv.failure) message = state.mv.failure;
    if (key === 'mvReady' && state.mv.hls) message = t('mvHlsReady');
    if (hint && hint.textContent !== message) hint.textContent = message;
    var recovery = byId('shinayuu-mv-recovery');
    if (!recovery) return;
    var id = videoIdForSong(currentSong());
    var canEmbed = /^[a-zA-Z0-9_-]{11}$/.test(id);
    var retry = byId('shinayuu-mv-retry'), embed = byId('shinayuu-mv-use-player'), link = byId('shinayuu-mv-open');
    recovery.hidden = !state.mv.enabled || !id;
    retry.hidden = key !== 'mvFailed' && key !== 'mvEmbedded';
    retry.textContent = t('mvRetry');
    embed.hidden = !canEmbed || key === 'mvEmbedded' || key === 'mvEmbedding' || key === 'mvFailed';
    embed.textContent = t('mvPlayer');
    link.hidden = !canEmbed || key !== 'mvFailed';
    link.textContent = t('mvOpen');
    if (!link.hidden) link.href = 'https://www.youtube.com/watch?v=' + id;
    else link.removeAttribute('href');
    if (embed.hidden && retry.hidden && link.hidden) recovery.hidden = true;
  }
  function stopMvVideo() {
    if (state.mv.audioProbe) state.mv.audioProbe.abort();
    state.mv.audioProbe = null;
    state.mv.waitForAudio = false;
    if (state.mv.cancel) state.mv.cancel.abort();
    state.mv.cancel = null;
    state.mv.requestToken += 1;
    state.mv.currentKey = '';
    clearDirectMv();
  }
  function clearDirectMv() {
    document.body.classList.remove('shinayuu-mv-active');
    var video = ensureMvVideo();
    if (!video) return;
    video.onerror = null;
    if (state.mv.hls) {
      var hls = state.mv.hls;
      state.mv.hls = null;
      hls.destroy();
    }
    delete video.dataset.videoId;
    if (!video.hasAttribute('src')) return;
    try { video.pause(); } catch (_) {}
    video.removeAttribute('src');
    try { video.load(); } catch (_) {}
  }
  function descriptorCacheKey(id) { return [id, state.mv.quality].join('|'); }
  async function fetchMvDescriptor(videoId, refresh, compatibility, signal, avoid, hlsOnly, playback) {
    var key = descriptorCacheKey(videoId) + (hlsOnly ? '|hls' : compatibility ? '|compat' : '');
    var cached = state.mv.descriptorCache[key];
    if (!playback && !refresh && cached && Date.now() - cached.at < 8 * 60 * 1000) return cached.value;
    var url = '/api/youtube-video/song/video?id=' + encodeURIComponent(videoId) + '&quality=' + encodeURIComponent(state.mv.quality) + (refresh ? '&refresh=1' : '') + (compatibility ? '&compat=1' : '');
    if (avoid && !hlsOnly) url += '&avoid=' + encodeURIComponent(avoid);
    if (hlsOnly) url += '&hls=1';
    if (playback) url += '&playback=1';
    var request = new AbortController();
    function abort() { request.abort(); }
    if (signal.aborted) throw new Error('MV_CANCELLED');
    signal.addEventListener('abort', abort, { once: true });
    var timeout = setTimeout(abort, 25000);
    try {
      var response = await fetch(url, { signal: request.signal });
      var data = await response.json();
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    }
    if (signal.aborted || !response.ok || !data || data.playable === false || !(data.proxyUrl || data.url)) throw new Error(data && data.code || 'MV_UNAVAILABLE');
    var entries = Object.keys(state.mv.descriptorCache);
    if (entries.length >= 24) delete state.mv.descriptorCache[entries[0]];
    state.mv.descriptorCache[key] = { at: Date.now(), value: data };
    return data;
  }
  function videoIdForSong(song) {
    if (!song || song.type === 'podcast') return '';
    var provider = currentProvider(song);
    if (provider !== 'youtube' && provider !== 'youtube-video') return '';
    return String(song.youtubeId || song.id || song.mid || song.songmid || song.videoId || '').trim();
  }
  // This decoder is loaded only on a real HLS fallback. All manifests and
  // segments come from the local, token-scoped, same-origin proxy.
  var hlsLibrary;
  function loadMvHls() {
    if (hlsLibrary) return hlsLibrary;
    hlsLibrary = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = '/js/vendor/hls.light-1.6.15.min.js';
      script.onload = function () {
        if (window.Hls && window.Hls.isSupported()) resolve(window.Hls);
        else reject(new Error('HLS_UNSUPPORTED'));
      };
      script.onerror = function () { reject(new Error('HLS_LOAD')); };
      document.head.appendChild(script);
    }).catch(function (error) { hlsLibrary = null; throw error; });
    return hlsLibrary;
  }
  function loadMvFrame(video, src, signal, Hls) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(fail, 15000);
      function cleanup() {
        clearTimeout(timer);
        signal.removeEventListener('abort', fail);
        video.removeEventListener('loadeddata', ready);
        video.removeEventListener('error', fail);
      }
      function ready() {
        if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return fail();
        cleanup();
        resolve();
      }
      function fail() { cleanup(); reject(new Error('MV_FRAME_UNAVAILABLE')); }
      if (signal.aborted) return fail();
      signal.addEventListener('abort', fail, { once: true });
      video.addEventListener('loadeddata', ready, { once: true });
      video.addEventListener('error', fail, { once: true });
      video.muted = true;
      if (!Hls) {
        video.src = src;
        video.load();
        return;
      }
      if (!/^\/api\/mv-hls\?stream=[\w-]+$/.test(src)) return fail();
      var hls = state.mv.hls = new Hls({
        startPosition: mvClock().seconds, maxBufferLength: 16, maxMaxBufferLength: 30,
        maxBufferSize: 24 * 1024 * 1024, backBufferLength: 8, enableWorker: true
      });
      hls.on(Hls.Events.ERROR, function (_, detail) {
        if (!detail.fatal || signal.aborted || state.mv.hls !== hls) return;
        if (video.onerror) video.onerror();
        else fail();
      });
      hls.on(Hls.Events.MEDIA_ATTACHED, function () {
        if (!signal.aborted && state.mv.hls === hls) hls.loadSource(src);
      });
      hls.attachMedia(video);
    });
  }
  function mvClock() {
    var handoff = window.shinayuuAutoMixHandoffClock;
    var mixing = handoff && handoff.active && handoff.media;
    var player = mixing || window.audio;
    // A queue change precedes the new media binding. The outgoing track
    // may still report its last position (including after a paused seek).
    if (!mixing && player && (
      (player.__mineradioTrackSwitchToken != null && window.trackSwitchToken != null &&
        player.__mineradioTrackSwitchToken !== window.trackSwitchToken) ||
      (player.__mineradioQueueItemKey && typeof window.playbackMediaMatchesCurrentQueueItem === 'function' &&
        !window.playbackMediaMatchesCurrentQueueItem(player))
    )) return { seconds: 0, running: false, rate: 1 };
    var seconds = typeof window.getPlaybackCurrentSeconds === 'function'
      ? Number(window.getPlaybackCurrentSeconds()) : Number(player && player.currentTime);
    return {
      seconds: Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
      running: window.activePlaybackTransport === 'spotify' ? !!window.playing :
        !!player && !player.paused && !player.ended,
      rate: Number(player && player.playbackRate) || 1
    };
  }
  // Use YouTube's separate cross-origin player when the raw stream is not
  // available. Never inject provider scripts into the desktop document.
  function startEmbeddedMv(videoId, signal, failed) {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return failed('INVALID_ID');
    var origin = 'https://www.youtube.com';
    var url = new URL('/embed/' + videoId, origin);
    url.search = new URLSearchParams({
      enablejsapi: '1', origin: location.origin, playsinline: '1', mute: '1',
      start: String(Math.floor(mvClock().seconds)), rel: '0'
    });
    var frame = document.createElement('iframe');
    frame.id = 'shinayuu-mv-embed';
    frame.title = 'YouTube';
    frame.dataset.videoId = videoId;
    frame.allow = 'autoplay; encrypted-media; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.tabIndex = -1;
    var ready = false, playing = false, lastTime = null, rate = 1;
    var lastSeek = -Infinity, lastCommand = -Infinity, shown = false;
    function active() {
      return !signal.aborted && videoId === videoIdForSong(currentSong()) && frame.isConnected;
    }
    function send(event, func, args) {
      if (!active() || !frame.contentWindow) return;
      frame.contentWindow.postMessage(JSON.stringify({ event: event, id: frame.id, func: func, args: args || [] }), origin);
    }
    function command(func, args) { send('command', func, args); }
    function listen() { if (!ready) send('listening'); }
    function sync(force) {
      if (!active() || !ready) return;
      var clock = mvClock();
      var now = performance.now();
      if (force || (lastTime !== null && Math.abs(lastTime - clock.seconds) > 1.5 && now - lastSeek > 4000)) {
        lastSeek = now;
        if (clock.seconds > 0 || lastTime !== null) command('seekTo', [clock.seconds, true]);
      }
      if (rate !== clock.rate) {
        rate = clock.rate;
        command('setPlaybackRate', [rate]);
      }
      if (force || (clock.running !== playing && now - lastCommand > 1800)) {
        lastCommand = now;
        command('mute');
        command(clock.running ? 'playVideo' : 'pauseVideo');
      }
    }
    function receive(event) {
      if (event.origin !== origin || event.source !== frame.contentWindow || !active()) return;
      var data;
      try { data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch (_) { return; }
      if (!data || typeof data !== 'object') return;
      if (data.event === 'onError') return failed(Number(data.info) || 'PLAYER');
      if (data.event === 'onAutoplayBlocked') return failed('AUTOPLAY');
      var info = data.info || {};
      if (!ready && (data.event === 'onReady' || data.event === 'initialDelivery')) {
        ready = true;
        clearInterval(handshake);
        command('addEventListener', ['onStateChange']);
        command('addEventListener', ['onError']);
        command('addEventListener', ['onAutoplayBlocked']);
        bindMvClock();
        sync(true);
      }
      if (!ready) return;
      if (Number.isFinite(info.currentTime)) lastTime = info.currentTime;
      var status = data.event === 'onStateChange' ? data.info : info.playerState;
      if (status === 1 || status === 2 || status === 0) playing = status === 1;
      if (info.muted === false) command('mute');
      if (!shown && (playing || (!mvClock().running && (status === 2 || status === 5)))) {
        shown = true;
        clearTimeout(deadline);
        document.body.classList.add('shinayuu-mv-active', 'shinayuu-mv-embedded');
        state.mv.waitForAudio = false;
        showMvStatus('mvEmbedded');
      }
    }
    function dispose() {
      clearTimeout(deadline);
      clearInterval(handshake);
      window.removeEventListener('message', receive);
      frame.onload = frame.onerror = null;
      frame.remove();
      state.mv.embedSync = null;
      document.body.classList.remove('shinayuu-mv-embedded');
    }
    showMvStatus('mvEmbedding');
    state.mv.embedSync = sync;
    window.addEventListener('message', receive);
    signal.addEventListener('abort', dispose, { once: true });
    frame.onload = listen;
    frame.onerror = function () { failed('NETWORK'); };
    var handshake = setInterval(listen, 400);
    var deadline = setTimeout(function () { failed('TIMEOUT'); }, 20000);
    frame.src = url.href;
    var stage = byId('canvas-container');
    stage.parentNode.insertBefore(frame, stage);
  }
  // The regular 700 ms clock tick doubles as a one-shot rendezvous with
  // playback. An empty cache must leave a working or pending iframe alone.
  async function tryLateMvSource(videoId, key) {
    if (!state.mv.waitForAudio || !mvClock().running ||
        (state.mv.status !== 'mvFailed' && state.mv.status !== 'mvEmbedding')) return;
    state.mv.waitForAudio = false;
    var probe = state.mv.audioProbe = new AbortController();
    try {
      var descriptor = await fetchMvDescriptor(videoId, false, false, probe.signal, '', false, true);
      if (probe.signal.aborted || !state.mv.enabled || state.mv.currentKey !== key ||
          videoIdForSong(currentSong()) !== videoId ||
          (state.mv.status !== 'mvFailed' && state.mv.status !== 'mvEmbedding')) return;
      updateMvForCurrentTrack(true, false, false, descriptor);
    } catch (_) {
      // No matching video was present. Leave the original player and error intact.
    } finally {
      if (state.mv.audioProbe === probe) state.mv.audioProbe = null;
    }
  }
  function updateMvForCurrentTrack(force, embedOnly, refresh, playbackDescriptor) {
    if (!state.mv.enabled) return;
    var videoId = videoIdForSong(currentSong());
    if (!videoId) {
      if (state.mv.currentKey) stopMvVideo();
      if (state.mv.status !== 'mvWait') showMvStatus('mvWait');
      return;
    }
    var key = descriptorCacheKey(videoId);
    if (!force && key === state.mv.currentKey) {
      if (state.mv.waitForAudio) tryLateMvSource(videoId, key);
      return syncMvPlayback();
    }
    stopMvVideo();
    state.mv.currentKey = key;
    state.mv.waitForAudio = !embedOnly && !playbackDescriptor && !mvClock().running;
    var token = state.mv.requestToken;
    var controller = state.mv.cancel = new AbortController();
    var video = ensureMvVideo();
    function current() {
      return state.mv.enabled && token === state.mv.requestToken && !controller.signal.aborted &&
        videoIdForSong(currentSong()) === videoId;
    }
    state.mv.failure = '';
    var directCode = '';
    var hlsAvailable = false;
    var hlsTried = false;
    function fail(code) {
      if (!current()) return;
      controller.abort();
      clearDirectMv();
      var reason = ({ 101: 'mvRestricted', 150: 'mvRestricted', 100: 'mvRemoved', 153: 'mvIdentity',
        TIMEOUT: 'mvTimeout', NETWORK: 'mvTimeout', AUTOPLAY: 'mvBlocked' })[code] || 'mvFailed';
      var detail = [directCode, code && 'YT ' + code].filter(Boolean).join(' · ');
      state.mv.failure = t(reason) + (detail ? ' (' + detail + ')' : '');
      showMvStatus('mvFailed');
      toast(state.mv.failure);
    }
    function usePlayer() {
      if (!current()) return;
      clearDirectMv();
      startEmbeddedMv(videoId, controller.signal, fail);
    }
    async function attempt(compat, avoid, hlsOnly) {
      if (!video) return fail();
      clearDirectMv();
      showMvStatus(hlsOnly ? 'mvHls' : compat ? 'mvCompat' : 'mvLoading');
      var descriptor;
      var recovering = false;
      function recover(error) {
        if (!current() || recovering) return;
        recovering = true;
        var isHls = hlsOnly || (descriptor && descriptor.transport === 'hls');
        var errorCode = String(error && error.message || '');
        directCode = isHls ? 'HLS' : descriptor ? 'MEDIA ' + Number(video.error && video.error.code || 0) :
          errorCode === 'YOUTUBE_AUTH_REQUIRED' ? 'AUTH' : error && error.name === 'AbortError' ? 'TIMEOUT' : 'SOURCE';
        delete state.mv.descriptorCache[key + (hlsOnly ? '|hls' : compat ? '|compat' : '')];
        if (isHls) {
          hlsTried = true;
          // A first HLS descriptor can precede the independent direct client.
          if (!hlsOnly && !compat && descriptor) return attempt(true, descriptor.formatId);
          return usePlayer();
        }
        if (!compat && descriptor) return attempt(true, descriptor.formatId);
        if (hlsAvailable && !hlsTried) return attempt(false, '', true);
        return usePlayer();
      }
      try {
        descriptor = (!compat && !hlsOnly && playbackDescriptor) ||
          await fetchMvDescriptor(videoId, !!refresh || compat || hlsOnly, compat, controller.signal, avoid, hlsOnly);
        if (!current()) return;
        hlsAvailable = hlsAvailable || !!descriptor.hasHlsFallback;
        var Hls = descriptor.transport === 'hls' ? await loadMvHls() : null;
        if (!current()) return;
        video.dataset.videoId = videoId;
        video.dataset.compatibility = compat ? '1' : '0';
        await loadMvFrame(video, descriptor.proxyUrl || descriptor.url, controller.signal, Hls);
        if (!current()) return;
        video.onerror = recover;
        state.mv.lastFrameAt = performance.now();
        state.mv.lastFrameTime = video.currentTime;
        document.body.classList.add('shinayuu-mv-active');
        state.mv.waitForAudio = false;
        showMvStatus('mvReady');
        syncMvPlayback(true);
      } catch (error) {
        return recover(error);
      }
    }
    if (embedOnly) return usePlayer();
    return attempt(false);
  }
  var mvPlayer;
  function bindMvClock() {
    if (mvPlayer === window.audio) return;
    var events = ['play', 'pause', 'seeking', 'seeked', 'ratechange', 'ended'];
    events.forEach(function (name) {
      if (mvPlayer) mvPlayer.removeEventListener(name, syncMvEvent);
      if (window.audio) window.audio.addEventListener(name, syncMvEvent);
    });
    mvPlayer = window.audio;
  }
  function syncMvEvent(event) {
    if (state.mv.enabled) syncMvPlayback(event.type === 'seeked' || event.type === 'play' || event.type === 'pause');
  }
  function syncMvPlayback(force) {
    if (!state.mv.enabled) return;
    if (state.mv.embedSync) {
      bindMvClock();
      return state.mv.embedSync(force);
    }
    if (state.mv.status !== 'mvReady') return;
    bindMvClock();
    var video = ensureMvVideo();
    if (!video || !video.src || video.dataset.videoId !== videoIdForSong(currentSong())) return;
    var clock = mvClock();
    var now = performance.now();
    if (!clock.running || force || (!video.seeking && video.readyState >= 2 && video.currentTime !== state.mv.lastFrameTime)) {
      state.mv.lastFrameTime = video.currentTime;
      state.mv.lastFrameAt = now;
    } else if (now - state.mv.lastFrameAt > 9000 && !document.hidden && video.onerror) {
      return video.onerror();
    }
    if (video.readyState < 1) return;
    if (clock.rate > 0 && video.playbackRate !== clock.rate) video.playbackRate = clock.rate;
    // Repeated seeks while buffering can prevent the decoder from ever
    // reaching the requested frame, particularly on long GOPs and 4K media.
    var target = clock.seconds;
    if (Number.isFinite(video.duration)) target = Math.min(target, Math.max(0, video.duration - 0.05));
    var drift = Math.abs(video.currentTime - target);
    if ((force && drift > 0.06) || (!video.seeking && video.readyState >= 2 && drift > 0.55)) {
      try { video.currentTime = target; } catch (_) {}
    }
    if (!clock.running) {
      if (!video.paused) video.pause();
    } else if (video.paused && !video.ended) {
      var onError = video.onerror;
      video.play().catch(function (err) {
        if (err.name !== 'AbortError' && onError && video.onerror === onError) onError();
      });
    }
  }

  function discordConnectionLabel(discordState) {
    discordState = discordState || {};
    if (discordState.connecting) return t('connecting');
    if (discordState.connected) return t('connected');
    if (discordState.configured) return t('disconnected');
    return t('notConfigured');
  }

  function ensureDiscordLiquidPanel() {
    var panel = byId('shinayuu-discord-settings-panel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'shinayuu-discord-settings-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'shinayuu-discord-panel-title');
    panel.innerHTML = '<div class="shinayuu-discord-panel-backdrop" data-discord-panel-close="1"></div>' +
      '<section class="shinayuu-discord-panel-dialog">' +
        '<header class="shinayuu-discord-panel-head"><div><span>DISCORD RICH PRESENCE</span><h2 id="shinayuu-discord-panel-title">Thiết lập Discord</h2></div><button type="button" class="shinayuu-discord-panel-close" data-discord-panel-close="1" aria-label="Đóng">×</button></header>' +
        '<div class="shinayuu-discord-panel-body" id="shinayuu-discord-panel-body"></div>' +
      '</section>';
    panel.addEventListener('click', function (event) {
      var close = event.target && event.target.closest ? event.target.closest('[data-discord-panel-close]') : null;
      if (close) closeDiscordLiquidPanel();
    });
    document.body.appendChild(panel);
    return panel;
  }
  function closeDiscordLiquidPanel() {
    var panel = byId('shinayuu-discord-settings-panel');
    if (panel) panel.classList.remove('show');
  }
  async function openDiscordSettings() {
    // Use the proven ShinaYuu native Liquid Glass modal container. Keeping the
    // Discord panel inside the same modal stack avoids stacking-context and
    // transformed-root issues that can hide a standalone fixed overlay in the
    // packaged Chromium renderer.
    var discordState = {};
    try {
      if (typeof bridge.getDiscordState === 'function') discordState = await bridge.getDiscordState();
    } catch (error) {
      console.warn('[DiscordSettingsPanel] state read failed:', error && error.message || error);
    }
    state.discord = discordState || {};
    var config = state.discord.config || {};
    var profile = state.discord.profile || {};
    var status = discordConnectionLabel(state.discord);
    var profileName = profile.displayName || profile.username || 'Discord';
    var avatar = profile.avatarUrl
      ? '<img class="shinayuu-discord-modal-avatar" src="' + escapeHtml(profile.avatarUrl) + '" alt="">'
      : '<div class="shinayuu-discord-modal-avatar fallback">DC</div>';
    var activity = state.discord.activity || {};
    var nowPlaying = activity.title
      ? '<strong>' + escapeHtml(activity.title) + '</strong><span>' + escapeHtml(activity.artist || activity.source || 'ShinaYuu Music') + '</span>'
      : '<strong>ShinaYuu Music</strong><span>Visual Music Experience</span>';
    var diagnostic = state.discord.errorDetail || state.discord.error || (state.discord.connected
      ? 'Discord Rich Presence đang hoạt động.'
      : 'Nhập Application ID rồi nhấn Lưu và kết nối.');
    var body = '' +
      '<div class="shinayuu-discord-liquid">' +
        '<div class="shinayuu-discord-modal-hero">' + avatar +
          '<div class="shinayuu-discord-modal-copy"><span class="shinayuu-discord-kicker">DISCORD RICH PRESENCE</span><h3>' + escapeHtml(profileName) + '</h3><p>Hiển thị bài đang phát, nguồn nhạc và tiến độ của ShinaYuu Music trên Discord.</p></div>' +
          '<span class="shinayuu-discord-status ' + (state.discord.connected ? 'online' : '') + '">' + escapeHtml(status) + '</span>' +
        '</div>' +
        '<div class="shinayuu-discord-preview"><div class="shinayuu-discord-preview-icon"><img id="shinayuu-discord-preview-logo" src="' + escapeHtml(/^https:\/\//i.test(String(config.largeImageKey || '')) ? config.largeImageKey : 'assets/shinayuu-app-icon.png') + '" alt="ShinaYuu Music"></div><div>' + nowPlaying + '</div><small>Live preview</small></div>' +
        '<div class="shinayuu-discord-fields">' +
          '<label><span>' + escapeHtml(t('discordId')) + '</span><small>ID của ứng dụng trong Discord Developer Portal</small><input id="shinayuu-discord-app-id" inputmode="numeric" autocomplete="off" spellcheck="false" value="' + escapeHtml(config.applicationId || state.discord.applicationId || '') + '" placeholder="123456789012345678"></label>' +
          '<label><span>Asset Key / URL ảnh HTTPS</span><small>Nhập key đã upload lên Developer Portal hoặc URL ảnh công khai</small><input id="shinayuu-discord-image-key" autocomplete="off" spellcheck="false" value="' + escapeHtml(config.largeImageKey || 'shinayuu') + '" placeholder="shinayuu hoặc https://..."></label>' +
          '<label class="shinayuu-discord-image-picker"><span>Chọn ảnh tuỳ chỉnh</span><small>Chọn PNG, JPEG, WebP hoặc GIF để xem trước logo</small><input id="shinayuu-discord-image-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>' +
          '<small class="shinayuu-discord-image-note">Lưu ý: file trên máy chỉ dùng để xem trước. Để người khác nhìn thấy ảnh trên Discord, hãy upload ảnh vào Developer Portal và nhập Asset Key, hoặc dùng URL HTTPS công khai.</small>' +
        '</div>' +
        '<div class="shinayuu-discord-switches">' +
          '<label><input id="shinayuu-discord-enabled" type="checkbox" ' + (config.enabled !== false ? 'checked' : '') + '><span><strong>Bật Discord Rich Presence</strong><small>Tự kết nối lại khi Discord được mở.</small></span></label>' +
          '<label><input id="shinayuu-discord-cover" type="checkbox" ' + (config.preferTrackCover !== false ? 'checked' : '') + '><span><strong>Ưu tiên ảnh bìa bài hát</strong><small>Tự dùng asset ShinaYuu nếu Discord từ chối ảnh ngoài.</small></span></label>' +
        '</div>' +
        '<div class="shinayuu-discord-diagnostic">' + escapeHtml(diagnostic) + '</div>' +
        '<div class="shinayuu-discord-actions">' +
          '<button class="shinayuu-native-button primary" id="shinayuu-discord-save" type="button">Lưu và kết nối</button>' +
          '<button class="shinayuu-native-button" id="shinayuu-discord-reconnect" type="button">' + escapeHtml(t('reconnect')) + '</button>' +
          '<button class="shinayuu-native-button" id="shinayuu-discord-portal" type="button">' + escapeHtml(t('portal')) + '</button>' +
        '</div>' +
      '</div>';
    openModal(t('discord'), '', body, 'discord');
    var previewLogo = byId('shinayuu-discord-preview-logo');
    var localImageSelected = false;
    var imageKeyInput = byId('shinayuu-discord-image-key');
    var imageFileInput = byId('shinayuu-discord-image-file');
    if (previewLogo) previewLogo.onerror = function () { previewLogo.onerror = null; previewLogo.src = 'assets/shinayuu-app-icon.png'; };
    if (imageKeyInput) imageKeyInput.addEventListener('input', function () {
      var value = String(imageKeyInput.value || '').trim();
      if (previewLogo && /^https:\/\//i.test(value)) { previewLogo.onerror = function () { previewLogo.onerror = null; previewLogo.src = 'assets/shinayuu-app-icon.png'; }; previewLogo.src = value; }
      else if (previewLogo && !localImageSelected) previewLogo.src = 'assets/shinayuu-app-icon.png';
    });
    if (imageFileInput) imageFileInput.addEventListener('change', function () {
      var file = imageFileInput.files && imageFileInput.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp|gif)$/i.test(String(file.type || ''))) { toast('Hãy chọn ảnh PNG, JPEG, WebP hoặc GIF.'); imageFileInput.value = ''; return; }
      if (file.size > 5 * 1024 * 1024) { toast('Ảnh phải nhỏ hơn 5 MB.'); imageFileInput.value = ''; return; }
      var reader = new FileReader();
      reader.onload = function () { if (previewLogo && typeof reader.result === 'string') { localImageSelected = true; previewLogo.src = reader.result; } };
      reader.onerror = function () { toast('Không thể đọc file ảnh đã chọn.'); };
      reader.readAsDataURL(file);
    });
    var appInput = byId('shinayuu-discord-app-id');
    if (appInput) setTimeout(function () { try { appInput.focus(); appInput.select(); } catch (_) {} }, 40);
    var save = byId('shinayuu-discord-save');
    if (save) save.onclick = async function () {
      var id = String(byId('shinayuu-discord-app-id').value || '').replace(/\D/g, '');
      var imageKey = String(byId('shinayuu-discord-image-key').value || 'shinayuu').trim() || 'shinayuu';
      if (/^https?:\/\//i.test(imageKey)) {
        try { var customImageUrl = new URL(imageKey); if (customImageUrl.protocol !== 'https:') { toast('Ảnh Discord tuỳ chỉnh cần dùng URL HTTPS công khai.'); return; } }
        catch (_) { toast('URL ảnh Discord không hợp lệ.'); return; }
      }
      if (imageKey.length > 2048) { toast('Asset Key / URL ảnh quá dài.'); return; }
      var enabled = !!byId('shinayuu-discord-enabled').checked;
      var preferTrackCover = !!byId('shinayuu-discord-cover').checked;
      if (enabled && !/^\d{17,24}$/.test(id)) { toast('Application ID Discord không hợp lệ.'); return; }
      if (typeof bridge.configureDiscord === 'function') state.discord = await bridge.configureDiscord({ enabled: enabled, applicationId: id, largeImageKey: imageKey, largeImageText: 'ShinaYuu Music', showTrack: true, preferTrackCover: preferTrackCover });
      updateDiscordActivity(true);
      toast(localImageSelected && !/^https:\/\//i.test(imageKey)
        ? 'Đã lưu cấu hình. Để ảnh đã chọn hiển thị trên Discord cho người khác, hãy upload ảnh lên Developer Portal và nhập Asset Key.'
        : t('saved'));
      closeModal(); refreshNativeStatusCards();
    };
    var reconnect = byId('shinayuu-discord-reconnect');
    if (reconnect) reconnect.onclick = async function () {
      try { if (typeof bridge.reconnectDiscord === 'function') state.discord = await bridge.reconnectDiscord(); } catch (error) { console.warn('[DiscordReconnect]', error); }
      openDiscordSettings();
    };
    var portal = byId('shinayuu-discord-portal');
    if (portal) portal.onclick = function () { if (typeof bridge.openDiscordDeveloperPortal === 'function') bridge.openDiscordDeveloperPortal(); };
  }

  function formatUpdateBytes(value) {
    var bytes = Number(value || 0);
    if (!bytes || bytes < 1) return t('updateSizeUnknown');
    if (bytes < 1024) return Math.round(bytes) + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0) + ' MB';
    return (bytes / 1073741824).toFixed(1) + ' GB';
  }
  function formatUpdateSpeed(value) {
    var speed = Number(value || 0);
    return speed > 0 ? formatUpdateBytes(speed) + '/s' : '—';
  }
  function setFriendlyUpdateNote(mode, version) {
    var note = byId('fx-check-update-note');
    var emoji = byId('fx-check-update-note-emoji');
    if (!note) return;
    var isAvailable = mode === 'available';
    note.textContent = isAvailable
      ? (window.appLanguage === 'en' ? 'A new update is hereee!' : 'Có Update mới nèee')
      : (window.appLanguage === 'en' ? 'No updates yet :3' : 'Chưa có update đâu nha :3');
    if (emoji) {
      emoji.src = isAvailable ? 'assets/update-note-has-update.webp' : 'assets/update-note-no-update.webp';
      emoji.alt = '';
      emoji.title = version ? String(version) : '';
    }
  }
  function updateReleaseInfo(latest) {
    latest = latest || {};
    var release = latest.release || {};
    return {
      currentVersion: String(latest.currentVersion || state.update.current && state.update.current.version || ''),
      latestVersion: String(latest.latestVersion || release.version || ''),
      release: release,
      notes: Array.isArray(release.notes) ? release.notes.filter(Boolean).slice(0, 4) : [],
      patchAvailable: !!release.patchAvailable,
      patchSize: Number(release.patch && release.patch.size || 0),
      installerSize: Number(release.asset && release.asset.size || 0)
    };
  }
  function setUpdateCardState(latest) {
    state.update.latest = latest || state.update.latest;
    var info = updateReleaseInfo(state.update.latest || {});
    var available = !!(state.update.latest && state.update.latest.updateAvailable && info.latestVersion);
    var staticStatus = byId('fx-check-update-status');
    var staticMain = byId('fx-check-update-main');
    var staticNow = byId('fx-update-now-btn');
    var nativeStatus = byId('shinayuu-native-update-status');
    var nativeNow = byId('shinayuu-native-update-now');
    if (staticNow && staticNow.dataset.syBound !== '1') { staticNow.dataset.syBound = '1'; staticNow.onclick = openLatestUpdatePrompt; }
    if (nativeNow && nativeNow.dataset.syBound !== '1') { nativeNow.dataset.syBound = '1'; nativeNow.onclick = openLatestUpdatePrompt; }
    if (available) {
      setFriendlyUpdateNote('available', info.latestVersion);
      if (staticStatus) staticStatus.textContent = t('updateAvailable') + ': ' + info.latestVersion;
      if (staticMain && !staticMain.dataset.busy) staticMain.textContent = t('checkUpdate');
      if (staticNow) { staticNow.hidden = false; staticNow.textContent = t('updateNow') + ' · ' + info.latestVersion; }
      if (nativeStatus) nativeStatus.textContent = t('updateAvailable') + ': ' + info.latestVersion;
      if (nativeNow) { nativeNow.hidden = false; nativeNow.textContent = t('updateNow'); }
    } else {
      var remoteOlder = !!(state.update.latest && state.update.latest.remoteOlderThanCurrent);
      setFriendlyUpdateNote('idle', remoteOlder ? info.latestVersion : info.currentVersion);
      if (staticNow) staticNow.hidden = true;
      if (nativeNow) nativeNow.hidden = true;
      if (nativeStatus && state.update.current) {
        nativeStatus.textContent = remoteOlder
          ? ((window.appLanguage === 'en' ? 'Update source is older than installed version: ' : 'Nguồn cập nhật đang thấp hơn phiên bản đang cài: ') + String(info.latestVersion || '—'))
          : (t('currentVersion') + ': ' + String(state.update.current.version || ''));
      }
      if (staticStatus) {
        staticStatus.textContent = remoteOlder
          ? ((window.appLanguage === 'en' ? 'Update source is older: ' : 'Nguồn cập nhật cũ hơn: ') + String(info.latestVersion || '—'))
          : (t('currentVersion') + ': ' + String(info.currentVersion || ''));
      }
    }
  }
  function updateNotesHtml(notes) {
    if (!notes || !notes.length) return '';
    return '<div class="shinayuu-update-notes"><h3>' + escapeHtml(t('releaseNotes')) + '</h3>' + notes.map(function (note) {
      return '<div class="shinayuu-update-note">' + escapeHtml(note) + '</div>';
    }).join('') + '</div>';
  }
  function bindUpdatePromptActions(latest) {
    var later = byId('shinayuu-update-later');
    var patch = byId('shinayuu-update-patch');
    var installer = byId('shinayuu-update-installer');
    if (later) later.onclick = closeModal;
    if (patch) patch.onclick = function () { startUpdateInstall(latest, false); };
    if (installer) installer.onclick = function () { startUpdateInstall(latest, true); };
  }
  function updateAppLogoMarkup(status) {
    var badge = status ? '<span class="shinayuu-update-logo-badge ' + escapeHtml(status) + '">' + escapeHtml(status === 'success' ? '✓' : status === 'error' ? '!' : '') + '</span>' : '';
    return '<div class="shinayuu-update-logo"><img src="assets/shinayuu-app-icon.png" alt="ShinaYuu Music">' + badge + '</div>';
  }
  function renderUpdateAvailable(latest) {
    var info = updateReleaseInfo(latest);
    var mode = info.patchAvailable ? t('quickPatch') : t('fullInstaller');
    var size = info.patchAvailable ? info.patchSize : info.installerSize;
    var summary = info.release.summary || t('chooseUpdateMethod');
    var actionButtons = '<button class="shinayuu-native-button" id="shinayuu-update-later" type="button">' + escapeHtml(t('later')) + '</button>';
    if (info.patchAvailable) {
      actionButtons += '<button class="shinayuu-native-button primary" id="shinayuu-update-patch" type="button">' + escapeHtml(t('updateWithPatch')) + '</button>';
    }
    actionButtons += '<button class="shinayuu-native-button' + (info.patchAvailable ? ' installer' : ' primary') + '" id="shinayuu-update-installer" type="button">' + escapeHtml(t('downloadFullInstaller')) + '</button>';
    var body = '<div class="shinayuu-update-shell">' +
      '<div class="shinayuu-update-hero">' + updateAppLogoMarkup('') + '<div class="shinayuu-update-copy"><strong>' + escapeHtml(t('updateAvailable')) + '</strong><span>' + escapeHtml(summary) + '</span></div></div>' +
      '<div class="shinayuu-update-version"><span>' + escapeHtml(info.currentVersion) + '</span><span>→</span><b>' + escapeHtml(info.latestVersion) + '</b></div>' +
      updateNotesHtml(info.notes) +
      '<div class="shinayuu-update-mode"><strong>' + escapeHtml(mode) + '</strong><span>' + escapeHtml(formatUpdateBytes(size)) + '<br>' + escapeHtml(info.patchAvailable ? t('chooseUpdateMethod') : t('installerWillClose')) + '</span></div>' +
      '<div class="shinayuu-update-actions has-installer-choice">' + actionButtons + '</div>' +
      '</div>';
    openModal(t('update'), '', body, 'update');
    bindUpdatePromptActions(latest);
  }
  function renderUpdateProgress(job) {
    job = job || {};
    var percent = Math.max(0, Math.min(100, Number(job.progress || 0)));
    var title = job.mode === 'patch' && percent >= 85 ? t('applyingPatch') : t('downloadingUpdate');
    var received = formatUpdateBytes(job.received || 0);
    var total = Number(job.total || 0) > 0 ? formatUpdateBytes(job.total) : t('updateSizeUnknown');
    var body = '<div class="shinayuu-update-shell">' +
      '<div class="shinayuu-update-hero">' + updateAppLogoMarkup('') + '<div class="shinayuu-update-copy"><strong>' + escapeHtml(title) + '</strong><span>' + escapeHtml(job.message || t('updateProgress')) + '</span></div></div>' +
      '<div class="shinayuu-update-progress"><div class="shinayuu-update-progress-head"><span>' + escapeHtml(t('updateProgress')) + '</span><strong>' + Math.round(percent) + '%</strong></div><div class="shinayuu-update-progress-track"><div class="shinayuu-update-progress-fill" style="width:' + percent + '%"></div></div><div class="shinayuu-update-progress-meta"><span>' + escapeHtml(received + ' / ' + total) + '</span><span>' + escapeHtml(formatUpdateSpeed(job.speedBps)) + '</span></div></div>' +
      '<div class="shinayuu-update-mode"><strong>' + escapeHtml(job.mode === 'patch' ? t('quickPatch') : t('fullInstaller')) + '</strong><span>' + escapeHtml(job.sourceLabel || '') + '</span></div>' +
      '</div>';
    openModal(t('update'), '', body, 'update');
  }
  function renderUpdateFailure(job, latest) {
    job = job || {};
    var canFallback = job.mode === 'patch';
    var body = '<div class="shinayuu-update-shell">' +
      '<div class="shinayuu-update-hero">' + updateAppLogoMarkup('error') + '<div class="shinayuu-update-copy"><strong>' + escapeHtml(t('updateFailed')) + '</strong><span>' + escapeHtml(job.message || job.errorReason || job.error || t('failed')) + '</span></div></div>' +
      '<div class="shinayuu-update-actions"><button class="shinayuu-native-button" id="shinayuu-update-cancel" type="button">' + escapeHtml(t('later')) + '</button><button class="shinayuu-native-button primary" id="shinayuu-update-retry" type="button">' + escapeHtml(canFallback ? t('fallbackInstaller') : t('retry')) + '</button></div>' +
      '</div>';
    openModal(t('update'), '', body, 'update');
    var cancel = byId('shinayuu-update-cancel'); if (cancel) cancel.onclick = closeModal;
    var retry = byId('shinayuu-update-retry'); if (retry) retry.onclick = function () { startUpdateInstall(latest, canFallback); };
  }
  function renderUpdateReady(job) {
    job = job || {};
    var patch = job.mode === 'patch';
    var body = '<div class="shinayuu-update-shell">' +
      '<div class="shinayuu-update-hero">' + updateAppLogoMarkup('success') + '<div class="shinayuu-update-copy"><strong>' + escapeHtml(t('updateReady')) + '</strong><span>' + escapeHtml(patch ? t('restartToFinish') : t('installerWillClose')) + '</span></div></div>' +
      '<div class="shinayuu-update-version"><span>' + escapeHtml(state.update.current && state.update.current.version || '') + '</span><span>→</span><b>' + escapeHtml(job.version || updateReleaseInfo(state.update.latest || {}).latestVersion) + '</b></div>' +
      '<div class="shinayuu-update-actions"><button class="shinayuu-native-button" id="shinayuu-update-ready-later" type="button">' + escapeHtml(t('later')) + '</button><button class="shinayuu-native-button primary" id="shinayuu-update-ready-action" type="button">' + escapeHtml(patch ? t('restartNow') : t('installNow')) + '</button></div>' +
      '</div>';
    openModal(t('update'), '', body, 'update');
    var later = byId('shinayuu-update-ready-later'); if (later) later.onclick = closeModal;
    var action = byId('shinayuu-update-ready-action');
    if (action) action.onclick = async function () {
      action.disabled = true;
      try {
        if (patch) {
          if (typeof bridge.restartApp !== 'function') throw new Error('RESTART_UNAVAILABLE');
          var restarted = await bridge.restartApp();
          if (restarted && restarted.ok === false) throw new Error(restarted.error || 'RESTART_FAILED');
        } else {
          var result;
          if (typeof bridge.installUpdateInstaller === 'function') result = await bridge.installUpdateInstaller(job.filePath || '');
          else if (typeof bridge.openUpdateInstaller === 'function') result = await bridge.openUpdateInstaller(job.filePath || '');
          else throw new Error('INSTALLER_OPEN_UNAVAILABLE');
          if (result && result.ok === false) throw new Error(result.error || 'INSTALLER_OPEN_FAILED');
        }
      } catch (error) {
        action.disabled = false;
        toast(error && error.message || t('failed'));
      }
    };
  }
  async function readUpdateJob(id, mode) {
    var route = mode === 'patch' ? '/api/update/patch/status' : '/api/update/download/status';
    var response = await fetch(route + '?id=' + encodeURIComponent(id || ''), { cache: 'no-store' });
    if (!response.ok) throw new Error('UPDATE_STATUS_HTTP_' + response.status);
    return response.json();
  }
  function stopUpdatePolling() {
    if (state.update.pollTimer) clearTimeout(state.update.pollTimer);
    state.update.pollTimer = 0;
  }
  async function pollUpdateJob(id, mode, latest) {
    stopUpdatePolling();
    try {
      var job = await readUpdateJob(id, mode);
      state.update.job = job;
      if (job.status === 'ready') { renderUpdateReady(job); return; }
      if (job.status === 'error' || job.ok === false) { renderUpdateFailure(job, latest); return; }
      renderUpdateProgress(job);
      state.update.pollTimer = setTimeout(function () { pollUpdateJob(id, mode, latest); }, 550);
    } catch (error) {
      renderUpdateFailure({ mode: mode, error: error && error.message || 'UPDATE_STATUS_FAILED', message: t('failed') }, latest);
    }
  }
  async function startUpdateInstall(latest, forceInstaller) {
    latest = latest || state.update.latest;
    if (!latest || !latest.updateAvailable) return checkUpdate();
    var release = latest.release || {};
    var usePatch = !forceInstaller && !!release.patchAvailable;
    renderUpdateProgress({ mode: usePatch ? 'patch' : 'installer', progress: 0, message: t('updateChecking') });
    try {
      var response = await fetch(usePatch ? '/api/update/patch' : '/api/update/download', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      var job = await response.json();
      if (!response.ok || !job || job.ok === false || !job.id) throw Object.assign(new Error(job && job.error || 'UPDATE_START_FAILED'), { updateJob: job });
      state.update.job = job;
      renderUpdateProgress(job);
      pollUpdateJob(job.id, usePatch ? 'patch' : 'installer', latest);
      return job;
    } catch (error) {
      var failed = error && error.updateJob || { mode: usePatch ? 'patch' : 'installer', error: error && error.message || 'UPDATE_START_FAILED' };
      failed.mode = failed.mode || (usePatch ? 'patch' : 'installer');
      renderUpdateFailure(failed, latest);
      return failed;
    }
  }
  async function fetchUpdateJson(path, label) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 15000) : null;
    try {
      var response = await fetch(path, { cache: 'no-store', credentials: 'same-origin', signal: controller ? controller.signal : undefined });
      if (!response.ok) throw new Error(label + '_HTTP_' + response.status);
      var type = String(response.headers && response.headers.get && response.headers.get('content-type') || '').toLowerCase();
      if (type && type.indexOf('application/json') < 0) throw new Error(label + '_NOT_JSON');
      try { return await response.json(); }
      catch (_) { throw new Error(label + '_INVALID_JSON'); }
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error(label + '_TIMEOUT');
      if (error && /^UPDATE_|^VERSION_/.test(String(error.message || ''))) throw error;
      throw new Error(label + '_NETWORK_FAILED: ' + String(error && error.message || error || 'fetch failed'));
    } finally { if (timer) clearTimeout(timer); }
  }
  async function fetchUpdateSnapshot() {
    var values = await Promise.all([fetchUpdateJson('/api/app/version', 'VERSION'), fetchUpdateJson('/api/update/latest', 'UPDATE_LATEST')]);
    var current = values[0];
    var latest = values[1];
    state.update.current = current || {};
    state.update.latest = latest || {};
    state.update.config = current && current.update || {};
    setUpdateCardState(latest);
    return { current: current, latest: latest };
  }
  async function checkUpdate(options) {
    options = options || {};
    var automatic = options.automatic === true;
    if (!automatic) openModal(t('update'), '', '<div class="shinayuu-empty">' + escapeHtml(t('updateChecking')) + '</div>', 'update');
    try {
      var snapshot = await fetchUpdateSnapshot();
      var current = snapshot.current || {};
      var latest = snapshot.latest || {};
      var latestVersion = latest.latestVersion || latest.version || latest.tagName || '';
      var currentVersion = current.version || current.displayVersion || '';
      var configured = !((current.update && current.update.configured === false) || latest.configured === false);
      var updateAvailable = configured && !!latest.updateAvailable;
      var remoteOlderThanCurrent = configured && !!latest.remoteOlderThanCurrent;
      var result = { ok: true, configured: configured, updateAvailable: updateAvailable, remoteOlderThanCurrent: remoteOlderThanCurrent, currentVersion: currentVersion, latestVersion: latestVersion, latest: latest };
      if (updateAvailable) {
        var promptKey = 'shinayuu-update-auto-prompted-v2';
        var prompted = '';
        try { prompted = localStorage.getItem(promptKey) || ''; } catch (_) {}
        if (!automatic || prompted !== String(latestVersion || '')) {
          if (automatic) {
            try { localStorage.setItem(promptKey, String(latestVersion || '')); } catch (_) {}
            toast(t('updateAvailable') + ': ' + latestVersion);
          }
          renderUpdateAvailable(latest);
        }
      } else if (!automatic) {
        var remoteOlder = configured && !!latest.remoteOlderThanCurrent;
        var message = !configured ? t('updateNotConfigured') : (remoteOlder
          ? (window.appLanguage === 'en' ? 'The configured update source is older than this installation.' : 'Nguồn cập nhật hiện tại cũ hơn phiên bản đang cài.')
          : t('upToDate'));
        var versionLine = remoteOlder
          ? ((window.appLanguage === 'en' ? 'Remote release: ' : 'Bản phát hành từ máy chủ: ') + String(latestVersion || '—') + ' · ' + (window.appLanguage === 'en' ? 'installed: ' : 'đang cài: ') + String(currentVersion || '—'))
          : (t('currentVersion') + ': ' + currentVersion);
        var body = '<div class="shinayuu-update-shell"><div class="shinayuu-update-hero">' + updateAppLogoMarkup('success') + '<div class="shinayuu-update-copy"><strong>' + escapeHtml(message) + '</strong><span>' + escapeHtml(versionLine) + '</span></div></div><div class="shinayuu-update-actions"><button class="shinayuu-native-button primary" id="shinayuu-update-close" type="button">' + escapeHtml(t('close')) + '</button></div></div>';
        openModal(t('update'), '', body, 'update');
        var close = byId('shinayuu-update-close'); if (close) close.onclick = closeModal;
      }
      return result;
    } catch (error) {
      if (!automatic) {
        byId('shinayuu-native-body').innerHTML = '<div class="shinayuu-empty">' + escapeHtml(t('failed')) + '</div>';
      }
      throw error;
    }
  }
  function openLatestUpdatePrompt() {
    if (state.update.latest && state.update.latest.updateAvailable) renderUpdateAvailable(state.update.latest);
    else checkUpdate();
  }
  function scheduleAutomaticUpdateChecks() {
    fetch('/api/app/version', { cache: 'no-store' }).then(function (response) { return response.ok ? response.json() : {}; }).then(function (current) {
      state.update.current = current || {};
      var config = current && current.update || {};
      state.update.config = config;
      if (config.autoPrompt === false) return;
      var delay = Math.max(1500, Number(config.checkDelayMs || 10000));
      var interval = Math.max(60000, Number(config.checkIntervalMs || 21600000));
      setTimeout(function () { checkUpdate({ automatic: true }).catch(function () {}); }, delay);
      setInterval(function () { checkUpdate({ automatic: true }).catch(function () {}); }, interval);
    }).catch(function () {});
  }

  function injectNativeControls() {
    var uploadPanel = byId('upload-panel');
    if (uploadPanel && !byId('shinayuu-local-library-choice')) {
      var localChoice = document.createElement('button');
      localChoice.id = 'shinayuu-local-library-choice';
      localChoice.className = 'upload-choice';
      localChoice.type = 'button';
      localChoice.innerHTML = '<svg fill="none" stroke-width="2" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><path d="M9 16V10l7-1v6"></path><circle cx="7" cy="16" r="2"></circle><circle cx="14" cy="15" r="2"></circle></svg><span><strong>' + escapeHtml(t('localLibrary')) + '</strong><small>' + escapeHtml(t('localHint')) + '</small></span>';
      localChoice.onclick = function () { try { if (typeof window.closeUploadPanel === 'function') window.closeUploadPanel(); } catch (_) {} openLocalLibrary(); };
      uploadPanel.appendChild(localChoice);
    }
    var bgRow = document.querySelector('.bg-media-row');
    if (bgRow) {
      var mvRow = document.createElement('div');
      mvRow.className = 'lyric-color-row image-pick-row shinayuu-native-row';
      mvRow.id = 'shinayuu-mv-row';
      mvRow.innerHTML = '<button type="button" id="shinayuu-mv-mark" class="shinayuu-native-mark" aria-labelledby="shinayuu-mv-label">MV</button><div class="fx-color-row-label"><span id="shinayuu-mv-label">' + escapeHtml(t('mvBackground')) + '</span><small id="shinayuu-mv-hint" aria-live="polite">' + escapeHtml(t('mvHint')) + '</small></div><div class="shinayuu-native-row-actions"><button class="fx-mini-btn ghost" id="shinayuu-mv-toggle" type="button"></button><button class="fx-mini-btn ghost" data-shinayuu-mv-quality="fhd" type="button">FHD</button><button class="fx-mini-btn ghost" data-shinayuu-mv-quality="2k" type="button">2K</button><button class="fx-mini-btn ghost" data-shinayuu-mv-quality="4k" type="button">4K</button><button class="fx-mini-btn ghost" data-shinayuu-mv-quality="max" type="button">MAX</button><button class="fx-mini-btn ghost" data-shinayuu-mv-mode="full" type="button">Fill</button><button class="fx-mini-btn ghost" data-shinayuu-mv-mode="fit" type="button">Fit</button><button class="fx-mini-btn ghost" data-shinayuu-mv-mode="original" type="button">1:1</button></div>';
      mvRow.insertAdjacentHTML('beforeend', '<div id="shinayuu-mv-recovery" hidden><button type="button" class="fx-mini-btn ghost" id="shinayuu-mv-use-player"></button><button type="button" class="fx-mini-btn ghost" id="shinayuu-mv-retry"></button><a id="shinayuu-mv-open" target="_blank" rel="noopener noreferrer"></a></div>');
      bgRow.insertAdjacentElement('afterend', mvRow);
      byId('shinayuu-mv-use-player').onclick = function () { updateMvForCurrentTrack(true, true); };
      byId('shinayuu-mv-retry').onclick = function () { updateMvForCurrentTrack(true, false, true); };
      byId('shinayuu-mv-mark').onclick = byId('shinayuu-mv-toggle').onclick = function () { setMvEnabled(!state.mv.enabled); };
      Array.prototype.forEach.call(mvRow.querySelectorAll('[data-shinayuu-mv-quality]'), function (button) { button.onclick = function () { setMvQuality(button.getAttribute('data-shinayuu-mv-quality')); }; });
      Array.prototype.forEach.call(mvRow.querySelectorAll('[data-shinayuu-mv-mode]'), function (button) { button.onclick = function () { setMvMode(button.getAttribute('data-shinayuu-mv-mode')); }; });
    }
    var discordCard = byId('discord-advanced-card');
    var discordNeedsNormalize = discordCard && discordCard.getAttribute('data-shinayuu-discord-card-v2') !== '1';
    if (discordNeedsNormalize) {
      // Older 2.1.x HTML could leave an inline Discord form here. Normalize the
      // entire card at runtime, not merely append a button, so old controls can
      // never remain as a second configuration surface.
      discordCard.innerHTML = '' +
        '<div class="sy-discord-settings-glow" aria-hidden="true"></div>' +
        '<div class="sy-discord-settings-main">' +
          '<div class="sy-discord-settings-icon" aria-hidden="true">⌁</div>' +
          '<div class="sy-discord-settings-copy"><span>DISCORD RICH PRESENCE</span><strong id="discord-profile-name">Discord chưa kết nối</strong><small id="discord-profile-note">Thiết lập Rich Presence, ảnh bìa và trạng thái bài hát.</small><em id="discord-card-state">Chưa cấu hình</em></div>' +
          '<span class="sy-discord-settings-status" id="discord-status-pill"><i></i><b id="discord-status-text">Ngoại tuyến</b></span>' +
        '</div>' +
        '<div class="sy-discord-settings-preview"><span>●</span><div><strong id="discord-now-title">ShinaYuu Music</strong><small id="discord-now-meta">Visual Music Experience</small></div><em id="discord-now-progress">Live</em></div>' +
        '<button class="sy-discord-settings-open" id="discord-open-settings" type="button" aria-label="Mở thiết lập Discord">⚙ Thiết lập Discord</button>';
      discordCard.setAttribute('data-shinayuu-discord-card-v2', '1');
    }
    // The tabbed console moves registered controls out of the legacy fold before boot.
    var advancedBody = byId('shinayuu-native-slot') || document.querySelector('.fx-advanced-body');
    if (advancedBody && !byId('shinayuu-native-settings-section')) {
      var section = document.createElement('div');
      section.id = 'shinayuu-native-settings-section';
      section.innerHTML = '<div class="fx-section-label" id="shinayuu-native-tools-label">' + escapeHtml(t('tools')) + '</div>' +
        '<div class="shinayuu-native-status-card"><h4 id="shinayuu-native-local-title">' + escapeHtml(t('localLibrary')) + '</h4><p id="shinayuu-native-local-status">' + escapeHtml(t('localCount', { n: 0 })) + '</p><div class="shinayuu-native-status-actions"><button class="fx-mini-btn ghost" id="shinayuu-native-local-open" type="button">' + escapeHtml(t('localLibrary')) + '</button><button class="fx-mini-btn ghost" id="shinayuu-native-local-add" type="button">' + escapeHtml(t('addLocal')) + '</button></div></div>' +
        (discordCard ? '' : '<div class="shinayuu-native-status-card"><h4 id="shinayuu-native-discord-title">' + escapeHtml(t('discord')) + '</h4><p id="shinayuu-native-discord-status">' + escapeHtml(t('notConfigured')) + '</p><div class="shinayuu-native-status-actions"><button class="fx-mini-btn ghost" id="shinayuu-native-discord-open" type="button">' + escapeHtml(t('configure')) + '</button></div></div>') +
        (byId('shinayuu-update-check-card') ? '' : '<div class="shinayuu-native-status-card"><h4 id="shinayuu-native-update-title">' + escapeHtml(t('update')) + '</h4><p id="shinayuu-native-update-status">' + escapeHtml(t('updateUnknown')) + '</p><div class="shinayuu-native-status-actions"><button class="fx-mini-btn ghost" id="shinayuu-native-update-check" type="button">' + escapeHtml(t('checkUpdate')) + '</button><button class="fx-mini-btn ghost" id="shinayuu-native-update-now" type="button" hidden>' + escapeHtml(t('updateNow')) + '</button></div></div>');
      advancedBody.appendChild(section);
      byId('shinayuu-native-local-open').onclick = openLocalLibrary;
      byId('shinayuu-native-local-add').onclick = addLocalSource;
      if (byId('shinayuu-native-discord-open')) byId('shinayuu-native-discord-open').onclick = openDiscordSettings;
      if (byId('shinayuu-native-update-check')) byId('shinayuu-native-update-check').onclick = checkUpdate;
      if (byId('shinayuu-native-update-now')) byId('shinayuu-native-update-now').onclick = openLatestUpdatePrompt;
    }
    var discordOpenSettings = byId('discord-open-settings');
    if (discordOpenSettings && discordOpenSettings.dataset.shinayuuDirectBound !== '1') {
      discordOpenSettings.dataset.shinayuuDirectBound = '1';
      discordOpenSettings.onclick = function (event) { event.preventDefault(); event.stopPropagation(); openDiscordSettings().catch(function (error) { console.warn('[DiscordSettingsPanel]', error); }); };
    }
    var discordCardFinal = byId('discord-advanced-card');
    if (discordCardFinal && discordCardFinal.dataset.shinayuuDiscordBound !== '1') {
      discordCardFinal.dataset.shinayuuDiscordBound = '1';
      discordCardFinal.setAttribute('tabindex', '0');
      discordCardFinal.addEventListener('click', function (event) { if (!event.target.closest('button,input,a')) openDiscordSettings(); });
      discordCardFinal.addEventListener('keydown', function (event) { if ((event.key === 'Enter' || event.key === ' ') && !event.target.closest('button,input,a')) { event.preventDefault(); openDiscordSettings(); } });
    }
    applyMvUi();
  }

  function refreshNativeText() {
    var mapping = {
      'shinayuu-mv-label': t('mvBackground'), 'shinayuu-mv-hint': t('mvHint'),
      'shinayuu-native-tools-label': t('tools'), 'shinayuu-native-local-title': t('localLibrary'),
      'shinayuu-native-discord-title': t('discord'), 'shinayuu-native-update-title': t('update')
    };
    Object.keys(mapping).forEach(function (id) { var el = byId(id); if (el) el.textContent = mapping[id]; });
    var localChoice = byId('shinayuu-local-library-choice');
    if (localChoice) localChoice.innerHTML = '<svg fill="none" stroke-width="2" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><path d="M9 16V10l7-1v6"></path><circle cx="7" cy="16" r="2"></circle><circle cx="14" cy="15" r="2"></circle></svg><span><strong>' + escapeHtml(t('localLibrary')) + '</strong><small>' + escapeHtml(t('localHint')) + '</small></span>';
    var ids = [
      ['shinayuu-native-local-open', 'localLibrary'], ['shinayuu-native-local-add', 'addLocal'],
      ['shinayuu-native-discord-open', 'configure'], ['shinayuu-native-update-check', 'checkUpdate'], ['shinayuu-native-update-now', 'updateNow']
    ];
    ids.forEach(function (pair) { var el = byId(pair[0]); if (el) el.textContent = t(pair[1]); });
    applyMvUi(); refreshNativeStatusCards(); setUpdateCardState();
  }
  function refreshNativeStatusCards() {
    var localStatus = byId('shinayuu-native-local-status'); if (localStatus) localStatus.textContent = t('localCount', { n: (state.local.tracks || []).length });
    var discordStatus = byId('shinayuu-native-discord-status'); if (discordStatus) discordStatus.textContent = state.discord && state.discord.connected ? t('connected') : (state.discord && state.discord.configured ? t('disconnected') : t('notConfigured'));
  }
  function discordPlaybackSnapshot(song) {
    song = song || currentSong();
    if (!song) return null;
    var provider = currentProvider(song);
    var handoff = window.shinayuuAutoMixHandoffClock;
    var spotify = window.spotifyDirectState;
    var player = handoff && handoff.active && handoff.media ? handoff.media : window.audio;
    var spotifyActive = !!(spotify && spotify.active && (window.activePlaybackTransport === 'spotify' || provider === 'spotify'));
    var isPlaying = spotifyActive
      ? !!spotify.isPlaying
      : !!(player && !player.paused && !player.ended);
    var position = typeof window.getPlaybackCurrentSeconds === 'function'
      ? Number(window.getPlaybackCurrentSeconds()) || 0
      : Number(player && player.currentTime || 0);
    var duration = typeof window.getPlaybackDurationSeconds === 'function'
      ? Number(window.getPlaybackDurationSeconds()) || 0
      : Number(player && player.duration || song.duration || 0);
    if (duration > 10000) duration /= 1000;
    var cover = '';
    try { if (typeof window.songCoverSrc === 'function') cover = window.songCoverSrc(song, 512) || ''; } catch (_) {}
    cover = cover || song.cover || song.pic || song.albumImage || song.thumbnail || '';
    return {
      title: song.name || song.title || 'ShinaYuu Music',
      artist: song.artist || song.author || song.singer || '',
      album: song.album || song.albumName || '',
      source: provider,
      cover: cover,
      isPlaying: isPlaying,
      positionSec: Math.max(0, position),
      durationSec: Math.max(0, duration)
    };
  }

  var discordActivityLastSignature = '';
  function updateDiscordActivity(immediate) {
    if (typeof bridge.updateDiscordActivity !== 'function') return;
    var payload = discordPlaybackSnapshot();
    if (!payload) return;
    payload.immediate = !!immediate;
    var signature = [payload.title, payload.artist, payload.source, payload.isPlaying ? 1 : 0, Math.round(payload.positionSec / 2), Math.round(payload.durationSec)].join('|');
    if (!immediate && signature === discordActivityLastSignature) return;
    discordActivityLastSignature = signature;
    bridge.updateDiscordActivity(payload).catch(function () {});
  }

  function bindDiscordPlaybackActivity() {
    var player = window.audio;
    if (player && !player._shinayuuDiscordPresenceBound) {
      player._shinayuuDiscordPresenceBound = true;
      ['play', 'pause', 'seeked', 'loadedmetadata', 'durationchange', 'ended'].forEach(function (name) {
        player.addEventListener(name, function () { updateDiscordActivity(true); });
      });
    }
    window.addEventListener('shinayuu-spotify-track-started', function () { setTimeout(function () { updateDiscordActivity(true); }, 120); });
    document.addEventListener('shinayuu-playback-state', function () { updateDiscordActivity(true); });
  }


  window.openShinaYuuBackgroundMediaLibrary = function () {
    return openMediaLibrary().catch(function (error) { console.warn(error); toast(t('failed')); });
  };

  // Publish the Discord opener before boot. This makes the explicit HTML button
  // independent from the rest of the native-controls initialization lifecycle.
  window.openShinaYuuDiscordLiquidSettings = openDiscordSettings;
  document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest ? event.target.closest('#discord-open-settings, #shinayuu-native-discord-open') : null;
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openDiscordSettings().catch(function (error) { console.warn('[DiscordSettingsPanel]', error); });
  }, true);

  function boot() {
    installStyle(); ensureModal(); ensureMvVideo(); loadMvState(); injectNativeControls();
    setTimeout(function () { loadLocalLibrary(false).catch(function () {}); loadRememberedMedia().catch(function () {}); }, 1800);
    if (typeof bridge.getDiscordState === 'function') setTimeout(function () { bridge.getDiscordState().then(function (value) { state.discord = value || {}; refreshNativeStatusCards(); }).catch(function () {}); }, 2600);
    if (typeof bridge.onLocalMusicChanged === 'function') bridge.onLocalMusicChanged(function (value) { if (value && Array.isArray(value.tracks)) state.local = value; refreshNativeStatusCards(); });
    if (typeof bridge.onDiscordPresenceState === 'function') bridge.onDiscordPresenceState(function (value) { state.discord = value || {}; refreshNativeStatusCards(); });
    document.addEventListener('shinayuu-language-change', refreshNativeText);
    bindDiscordPlaybackActivity();
    document.addEventListener('shinayuu-open-discord-liquid-settings', function () { openDiscordSettings(); });
    window.openShinaYuuDiscordLiquidSettings = openDiscordSettings;
    document.addEventListener('shinayuu-track-change', function () { updateMvForCurrentTrack(false); updateDiscordActivity(true); setTimeout(function () { updateDiscordActivity(true); }, 480); });
    setInterval(function () { updateMvForCurrentTrack(false); }, 700);
    updateMvForCurrentTrack(false);
    setInterval(function () { updateDiscordActivity(false); }, 5000);
    setTimeout(scheduleAutomaticUpdateChecks, 1200);
    document.addEventListener('visibilitychange', function () {
      // Keep the video clock attached to playback in both directions. Chromium
      // may report hidden merely because another Windows app covers ShinaYuu.
      syncMvPlayback(true);
      if (!document.hidden) updateMvForCurrentTrack(false);
    });
    window.addEventListener('focus', function () { syncMvPlayback(true); });
    window.ShinaYuuV2 = Object.assign(window.ShinaYuuV2 || {}, {
      openLocalLibrary: openLocalLibrary,
      addLocalSource: addLocalSource,
      openMediaLibrary: openMediaLibrary,
      chooseMediaFolder: chooseMediaFolder,
      setMvEnabled: setMvEnabled,
      setMvQuality: setMvQuality,
      setMvMode: setMvMode,
      openDiscordSettings: openDiscordSettings,
      checkUpdate: checkUpdate,
      openLatestUpdatePrompt: openLatestUpdatePrompt,
      startUpdateInstall: startUpdateInstall
    });
  }
  // Publish the critical entry points before boot() so the legacy Advanced
  // Update button can never win a race against native-panel initialization.
  window.ShinaYuuV2 = Object.assign(window.ShinaYuuV2 || {}, {
    openDiscordSettings: openDiscordSettings,
    checkUpdate: checkUpdate,
    openLatestUpdatePrompt: openLatestUpdatePrompt,
    startUpdateInstall: startUpdateInstall
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 0); }, { once: true });
  else setTimeout(boot, 0);
})();
