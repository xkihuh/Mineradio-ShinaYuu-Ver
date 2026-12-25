// Studio is a view of the existing player. Queue, media and clocks still belong to the renderer.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const studio = byId('studio');
  const restore = byId('studio-restore');
  const body = document.body;
  if (!studio || !window.__shinayuuModulesLoaded) return;
  const find = selector => studio.querySelector(selector);
  const action = key => find('[data-action="' + key + '"]');
  const read = key => { try { return localStorage.getItem('shinayuu-studio-' + key); } catch { return null; } };
  const save = (key, value) => { try { localStorage.setItem('shinayuu-studio-' + key, value); } catch {} };
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  let classic = read('home') === 'classic';
  let motion = read('motion') !== 'off';
  let visible = false;
  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const model = find('.st-model');
  const object = find('.st-object');
  const albums = find('.st-albums');
  const volume = find('.st-tools input');
  const seek = find('.st-timeline input');
  const title = find('.st-song');
  const cover = find('.st-cover img');
  let seeking = false;
  let frame = 0;

  function resetTilt() {
    cancelAnimationFrame(frame);
    frame = 0;
    model.style.removeProperty('--yaw');
    model.style.removeProperty('--pitch');
  }
  function applyMotion() {
    const enabled = motion && !lessMotion.matches;
    studio.classList.toggle('st-motion', enabled);
    action('motion').setAttribute('aria-checked', String(enabled));
    action('motion').disabled = lessMotion.matches;
    if (!enabled) resetTilt();
  }
  lessMotion.addEventListener('change', applyMotion);
  object.addEventListener('pointermove', event => {
    if (frame || !visible || !motion || lessMotion.matches || event.pointerType === 'touch') return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const rect = object.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      model.style.setProperty('--yaw', (event.clientX - rect.left) / rect.width * 20 - 10 + 'deg');
      model.style.setProperty('--pitch', 7 - (event.clientY - rect.top) / rect.height * 14 + 'deg');
    });
  });
  object.addEventListener('pointerleave', resetTilt);
  object.addEventListener('pointercancel', resetTilt);

  function translate() {
    const en = window.appLanguage === 'en';
    studio.querySelectorAll('[data-en]').forEach(el => {
      el.dataset.vi ||= el.textContent;
      text(el, en ? el.dataset.en : el.dataset.vi);
    });
    studio.querySelectorAll('[data-label-en]').forEach(el => {
      el.dataset.labelVi ||= el.getAttribute('aria-label');
      el.setAttribute('aria-label', en ? el.dataset.labelEn : el.dataset.labelVi);
      el.title = el.getAttribute('aria-label');
    });
    text(action('language'), en ? 'EN' : 'VI');
  }
  function renderSlider(input, fraction) {
    const value = Math.max(0, Math.min(1, fraction || 0));
    input.value = value;
    input.style.setProperty('--level', (value * 100).toFixed(2) + '%');
  }
  function syncTime() {
    if (!visible || seeking) return;
    const duration = getPlaybackDurationSeconds();
    const time = getPlaybackCurrentSeconds();
    seek.disabled = !(duration > 0 && Number.isFinite(duration));
    renderSlider(seek, seek.disabled ? 0 : time / duration);
    text(seek.previousElementSibling, formatProgramTime(time));
    text(seek.nextElementSibling, formatProgramTime(seek.disabled ? 0 : duration));
  }
  function syncVolume() {
    if (!visible) return;
    renderSlider(volume, targetVolume);
    action('volume').classList.toggle('st-muted', targetVolume <= 0.01);
  }
  function syncPlayer() {
    if (!visible) return;
    const song = homeDashboardCurrentSong();
    const src = homeDashboardSongCover(song, 180);
    if (src !== (cover.getAttribute('src') || '')) {
      cover.hidden = !src;
      if (src) cover.src = src;
      else cover.removeAttribute('src');
    }
    title.hidden = !song;
    title.previousElementSibling.hidden = !!song;
    text(title, song ? String(song.name || song.title || '') : '');
    text(find('.st-meta small'), homeDashboardSubtitle(song) || 'ShinaYuu Music');
    action('like').disabled = !song;
    action('like').setAttribute('aria-pressed', String(!!song && isSongLiked(song)));
    action('prev').disabled = action('next').disabled = !playQueue.length;
    action('play').classList.toggle('st-playing', !!playing);
    if (action('mode').dataset.mode !== playMode) {
      action('mode').dataset.mode = playMode;
      action('mode').querySelector('svg').innerHTML = playModeIconMarkup(playMode);
    }
    syncTime();
    syncVolume();
  }
  cover.onerror = () => { cover.hidden = true; };
  const clockObserver = new MutationObserver(syncTime);
  const volumeObserver = new MutationObserver(syncVolume);
  const playerObserver = new MutationObserver(syncPlayer);
  function updateVisibility() {
    const isHome = body.classList.contains('empty-home-active') && !body.classList.contains('desktop-wallpaper-mode');
    restore.hidden = !isHome || !classic;
    if (visible === (isHome && !classic)) return;
    visible = isHome && !classic;
    studio.hidden = !visible;
    body.classList.toggle('studio-open', visible);
    homeDashboardUpdateVideoPower();
    if (visible) {
      syncPlayer();
      clockObserver.observe(byId('time-display'), { childList: true });
      volumeObserver.observe(byId('volume-value'), { childList: true });
      for (const id of ['control-title-text', 'play-icon', 'play-mode-icon', 'home-next-title']) {
        playerObserver.observe(byId(id), { childList: true });
      }
    } else {
      clockObserver.disconnect();
      volumeObserver.disconnect();
      playerObserver.disconnect();
      resetTilt();
      seeking = false;
    }
  }
  function setClassic(value) {
    classic = value;
    save('home', value ? 'classic' : 'studio');
    updateVisibility();
    (value ? restore : action('home')).focus({preventScroll:true});
  }
  const openPlaylists = () => openPlaylistPanelTab('playlists', true);
  const actions = {
    home: () => { find('.st-main').scrollTop = 0; albums.scrollLeft = 0; },
    stage: () => dismissHomePage({reason: 'studio-stage'}),
    classic: () => setClassic(true),
    motion: () => { motion = !motion; save('motion', motion ? 'on' : 'off'); applyMotion(); },
    language: () => setAppLanguage(window.appLanguage === 'en' ? 'vi' : 'en'),
    import: () => triggerUploadInput('audio'),
    daily: () => playHomeDaily(),
    tracks: () => openHomeDashboardPanel('daily'),
    recommend: () => openHomeDashboardRadio(),
    discover: () => openHomeDashboardCharts(),
    local: () => window.ShinaYuuV2?.openLocalLibrary ? window.ShinaYuuV2.openLocalLibrary() : openHomeLocalImport(),
    history: () => openHomeDashboardPanel('history'),
    lists: openPlaylists,
    heart: async () => {
      openPlaylists();
      if (!userPlaylists.some(item => item.id === 'app-liked')) await refreshUserPlaylists(true);
      if (playlistPanelDetailState.key !== 'app:app-liked') await openPlaylistPanelDetail('app','app-liked', action('heart').title);
    },
    left: () => albums.prepend(albums.lastElementChild),
    right: () => albums.append(albums.firstElementChild),
    prev: () => prevTrack(true),
    next: () => nextTrack(true),
    play: () => homeDashboardCurrentSong() || playQueue.length ? togglePlay() : runHomeSearch(''),
    mode: () => cyclePlayMode(),
    like: () => toggleLikeSong(homeDashboardCurrentSong()),
    queue: () => openPlaylistPanelTab('queue', true),
    volume: () => setVolume(targetVolume > 0.01 ? 0 : lastNonZeroVolume || 1, true)
  };
  studio.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.query) return runHomeSearch(button.dataset.query, 'song');
    const invoke = actions[button.dataset.action];
    if (!invoke) return;
    await invoke();
    syncPlayer();
  });
  volume.addEventListener('input', () => { setVolume(Number(volume.value), true); syncVolume(); });
  seek.addEventListener('input', () => {
    seeking = true;
    renderSlider(seek, Number(seek.value));
    text(seek.previousElementSibling, formatProgramTime(getPlaybackDurationSeconds() * Number(seek.value)));
  });
  seek.addEventListener('change', () => {
    seeking = false;
    commitProgressSeek(getPlaybackDurationSeconds() * Number(seek.value), !!playing);
  });
  seek.addEventListener('pointercancel', () => { seeking = false; syncTime(); });
  studio.addEventListener('keydown', e => {
    if (e.key === ' ' || (e.target.matches('input') && e.key.startsWith('Arrow'))) e.stopPropagation();
  });
  restore.addEventListener('click', () => setClassic(false));
  document.addEventListener('shinayuu-language-change', translate);
  document.addEventListener('shinayuu-track-change', syncPlayer);
  new MutationObserver(updateVisibility).observe(body, {attributes:true, attributeFilter:['class']});
  applyMotion();
  translate();
  updateVisibility();
})();
