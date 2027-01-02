'use strict';
// Diagnostic for disposable GitHub-hosted Windows runners. No real accounts,
// providers or licenses. The installer input is read-only throughout this test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { _electron } = require('playwright');

function patterns(ffmpeg, dir) {
  const make = (size, ...args) => execFileSync(ffmpeg, [
    '-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=' + size + ':rate=15',
    '-t', '18', '-an', '-g', '30', ...args
  ], { cwd: dir, timeout: 30000 });
  make('320x180', '-c:v', 'libvpx', '-deadline', 'realtime', 'pattern.webm');
  make('352x198', '-c:v', 'libx264', '-preset', 'ultrafast', '-f', 'hls', '-hls_time', '2',
    '-hls_list_size', '0', '-hls_segment_filename', 'pattern%d.ts', 'pattern.m3u8');
}

// Use the packaged binary, adjacent VMP signature and runtime files unmodified.
// Substitute only the app's main process in the temporary copy so no provider,
// updater, OAuth client or server starts. The renderer uses the actual package.
function copyRuntime(source, dest) {
  const appDir = path.join(dest, 'resources', 'app');
  fs.cpSync(source, dest, {
    recursive: true, filter: file => file !== path.join(source, 'resources', 'app')
  });
  fs.mkdirSync(appDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({
    name: 'shinayuu-offline-smoke', version: '1.0.0', main: 'main.cjs'
  }));
  fs.writeFileSync(path.join(appDir, 'main.cjs'), `
    const { app, BrowserWindow } = require('electron');
    let win;
    app.whenReady().then(() => {
      win = new BrowserWindow({
        width: 1280, height: 760,
        webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false }
      });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      return win.loadURL('about:blank');
    });
  `);
  return path.join(dest, 'ShinaYuuMusic.exe');
}

async function exercise(page, root, dir) {
  const errors = [], lookups = [];
  let pagePattern;
  const base = 'http://127.0.0.1';
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort('blockedbyclient');
    const name = url.pathname;
    if (name === '/api/youtube-video/song/video') {
      const id = url.searchParams.get('id');
      lookups.push(id);
      if (id === 'offline-hls') {
        return route.fulfill({ json: { transport: 'hls', proxyUrl: '/api/mv-hls?stream=offline' } });
      }
      if (id !== 'offline-vp8' || !pagePattern) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: { proxyUrl: pagePattern } });
    }
    if (name === '/api/mv-hls') return route.fulfill({
      path: path.join(dir, 'pattern.m3u8'), contentType: 'application/vnd.apple.mpegurl'
    });
    if (/^\/api\/pattern\d+\.ts$/.test(name)) return route.fulfill({
      path: path.join(dir, path.basename(name)), contentType: 'video/mp2t'
    });
    const file = path.resolve(root, '.' + (name === '/' ? '/index.html' : name));
    if (file.startsWith(root + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      return route.fulfill({ path: file });
    }
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(() => {
    if (location.hostname !== '127.0.0.1') return;
    localStorage.setItem('mineradio-startup-fast-skip-v1', '1');
    localStorage.setItem('mineradio-visual-guide-seen-v2', '1');
    window.desktopWindow = { isDesktop: true, onStateChange() {} };
  });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#shinayuu-mv-toggle', { state: 'attached' });

  // Capability discovery only. Never create keys, a session or a license request.
  const capability = await page.evaluate(async () => {
    if (!navigator.requestMediaKeySystemAccess) return 'EME API unavailable';
    try {
      const access = await Promise.race([
        navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
          initDataTypes: ['cenc'], audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }]
        }]),
        new Promise(resolve => setTimeout(() => resolve(null), 5000))
      ]);
      return access ? access.keySystem + ' audio supported' : 'unavailable (timeout)';
    } catch (error) { return 'unavailable (' + error.name + ')'; }
  });
  console.log('Widevine capability:', capability);

  pagePattern = await page.evaluate(bytes => {
    window.runLoginGuideParticles = window.showLoginModal = () => {};
    window.audio = Object.assign(new EventTarget(), { paused: false, currentTime: 8, playbackRate: 1 });
    window.getPlaybackCurrentSeconds = () => window.audio.currentTime;
    window.testTrack = id => {
      window.audio.paused = false;
      window.audio.currentTime = 8;
      playQueue = [{ id, youtubeId: id, name: 'Silent pattern', provider: 'youtube-video', sourceType: 'video' }];
      currentIdx = 0;
      document.dispatchEvent(new Event('shinayuu-track-change'));
    };
    applyDiyMode(true, { save: false });
    toggleFxPanel(true);
    return URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], { type: 'video/webm' }));
  }, fs.readFileSync(path.join(dir, 'pattern.webm'), 'base64'));
  await page.locator('#fx-console-tab-interface').click();
  await page.locator('#shinayuu-mv-toggle').click();
  for (const [id, width] of [['offline-vp8', 320], ['offline-hls', 352]]) {
    await page.evaluate(id => window.testTrack(id), id);
    await page.waitForFunction(({ id, width }) => {
      const v = document.querySelector('#shinayuu-mv-background');
      return v?.dataset.videoId === id && v.videoWidth === width && v.muted && !v.paused &&
        v.currentTime > 8.2 && v.readyState >= 2 && !v.seeking && getComputedStyle(v).opacity === '1';
    }, { id, width });
    await page.evaluate(() => {
      window.audio.paused = true;
      window.audio.currentTime = 1.5;
      window.audio.dispatchEvent(new Event('seeked'));
    });
    await page.waitForFunction(() => {
      const v = document.querySelector('#shinayuu-mv-background');
      return v.paused && v.muted && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - 1.5) < 0.15;
    });
    console.log(id, 'muted playback and rewind from 8s to 1.5s passed');
  }
  await page.locator('#shinayuu-mv-toggle').click();
  assert.equal(await page.locator('#shinayuu-mv-background').getAttribute('src'), null);
  assert.deepEqual(lookups, ['offline-vp8', 'offline-hls']);
  assert.deepEqual(errors, []);
}

async function main() {
  assert(process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true' &&
    process.env.SHINAYUU_SMOKE_RUNNER === 'github-hosted', 'Run only in a disposable GitHub-hosted Windows job');
  const source = path.resolve(process.argv[2] || 'dist/win-unpacked');
  const app = path.join(source, 'resources', 'app');
  const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'shinayuu-smoke-'));
  let electron;
  try {
    patterns(path.join(app, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'), dir);
    const executablePath = copyRuntime(source, path.join(dir, 'runtime'));
    assert(fs.statSync(executablePath + '.sig').size > 0);
    // The opt-in check lets the standard CastLabs updater fetch its official
    // component on a clean runner. All renderer routes remain local fixtures.
    const checkComponents = process.env.SHINAYUU_SMOKE_COMPONENTS === '1';
    const offline = ['--disable-background-networking', '--disable-component-update',
      '--host-resolver-rules=MAP * ~NOTFOUND'];
    electron = await _electron.launch({
      executablePath, timeout: 30000,
      args: ['--user-data-dir=' + path.join(dir, 'profile'), '--disable-webgl', ...(checkComponents ? [] : offline)]
    });
    const runtime = await electron.evaluate(({ app, components }) => ({
      packaged: app.isPackaged, version: process.versions.electron, castlabs: !!components
    }));
    console.log('Packaged runtime:', runtime);
    assert(runtime.packaged && runtime.castlabs);
    let componentReady = false;
    if (checkComponents) {
      const result = await electron.evaluate(async ({ components }) => {
        try {
          return await Promise.race([
            components.whenReady().then(() => 'ready'),
            new Promise(resolve => setTimeout(() => resolve('timeout'), 35000))
          ]);
        } catch (error) { return error.name; }
      });
      componentReady = result === 'ready';
      console.log('CastLabs component readiness:', result);
    }
    const page = await electron.firstWindow({ timeout: 15000 });
    try {
      await exercise(page, path.join(app, 'public'), dir);
    } catch (error) {
      console.error('MV state:', await page.evaluate(() => {
        const v = document.querySelector('#shinayuu-mv-background');
        return {
          hint: document.querySelector('#shinayuu-mv-hint')?.textContent,
          video: v?.dataset.videoId, width: v?.videoWidth, time: v?.currentTime,
          paused: v?.paused, ready: v?.readyState, error: v?.error?.code
        };
      }).catch(() => 'renderer unavailable'));
      throw error;
    }
    // Reuse the verified Electron runtime and packaged assets. This navigation
    // uses a different origin and an SDK fixture instead of a Spotify account.
    await page.goto('about:blank');
    await page.unrouteAll({behavior:'wait'});
    if (checkComponents) await require('./check-spotify-sync.cjs')(page, path.join(app, 'public'), componentReady);
  } finally {
    await electron?.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
