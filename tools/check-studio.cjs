'use strict';
// Optional offline smoke test. Run after prepare:renderer with Playwright installed.
// All provider and desktop services are stubbed, no credentials or media required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../public');

async function check(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (url.hostname === 'localhost' && file.startsWith(root + path.sep)
        && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(() => {
    localStorage.setItem('mineradio-startup-fast-skip-v1','1');
    localStorage.setItem('mineradio-visual-guide-seen-v2','1');
    window.desktopWindow = { isDesktop:true, onStateChange() {} };
  });
  page.setDefaultTimeout(7000);
  await page.goto('http://localhost/',{waitUntil:'domcontentloaded',timeout:75000});
  await page.waitForSelector('body.empty-home-active #empty-home.sy-orbit-on');
  await page.waitForSelector('#shinayuu-native-settings-section', { state:'attached', timeout:8000 });
  await page.evaluate(() => {
    // Keep the delayed guest sign-in tour out of this layout test.
    window.runLoginGuideParticles = () => {};
    window.showLoginModal = () => {};
  });
  await page.evaluate(() => document.fonts.ready);
  for (const [width,height] of [[540,720],[960,540],[1280,720],[1366,768],[1920,1080],[1440,900]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(480);
    const issues = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const problems = [];
      if (box('#top-right').top < box('#desktop-titlebar').bottom) problems.push('title bar');
      if (box('#search-box').right > box('#top-right').left) problems.push('search');
      for(const el of document.querySelectorAll('#empty-home .home-grid .home-card')) {
        const r = el.getBoundingClientRect();
        if(r.right>innerWidth+1||r.left<0||r.height<100) problems.push('shortcuts');
      }
      if (document.querySelectorAll('#empty-home .home-grid .home-card').length !== 4) problems.push('card count');
      const rail=document.querySelector('.home-insight-rail');
      if(innerHeight>=720 && innerWidth>=1280 && rail.scrollHeight>rail.clientHeight+2) problems.push('clipped dock');
      if(document.querySelector('#studio')||document.body.classList.contains('studio-open'))problems.push('replacement home');
      if(box('#sy-orbit').height<70)problems.push('planet');
      return problems;
    });
    assert.deepEqual(issues, [], 'Layout at ' + width);
  }
  await page.locator('#sy-sky-toggle').click();
  assert.equal(await page.locator('#sy-night.show-sky').count(),0);
  await page.locator('#sy-sky-toggle').click();
  await page.locator('#sy-night.show-world').waitFor({state:'attached'});
  await page.evaluate(()=>document.body.classList.add('custom-background-override'));
  await page.waitForSelector('#sy-night:not(.show-sky)',{state:'attached'});
  await page.evaluate(()=>document.body.classList.remove('custom-background-override'));
  await page.locator('.home-dashboard-tool').last().click();
  await page.waitForSelector('#home-dashboard-modal.open');
  await page.keyboard.press('Escape');
  await page.locator('#home-btn').click();
  await page.waitForSelector('body:not(.empty-home-active)');
  await page.locator('#home-btn').click();
  await page.waitForSelector('body.empty-home-active');
  await page.waitForTimeout(650);
  await page.locator('#sy-orbit').click({force:true});
  await page.waitForSelector('body:not(.empty-home-active)');
  await page.evaluate(()=>{applyDiyMode(true,{save:false});toggleFxPanel(true);});
  const tabs=page.locator('#fx-panel-tabs button[role=tab]');
  assert.equal(await tabs.count(),6);
  for(const tab of await tabs.all()){
    await tab.click({timeout:4000});
    assert.equal(await tab.getAttribute('aria-selected'),'true');
  }
  // An overflow scrollport once clipped the menus to the bottom control row.
  // Real clicks catch this even when the computed menu opacity is 1.
  await page.setViewportSize({width:540,height:720});
  await page.waitForSelector('body.ui-narrow');
  await page.evaluate(() => {
    toggleFxPanel(false);
    playQueue = [{id:'clock-test',name:'Test',provider:'local',duration:120000}];
    currentIdx = 0;
    setHomeControlsLocked(false);
    revealBottomControls(30000);
  });
  await page.locator('#lyrics-sync-btn').click();
  await page.locator('[data-lyric-offset-step="0.1"]').click();
  assert.equal(await page.locator('#lyric-progress-offset-value').innerText(), '+0.1s');
  await page.locator('[data-lyric-offset-reset]').click();
  assert.equal(await page.locator('#lyric-progress-offset-value').innerText(), '0.0s');
  const lyricsButton = page.locator('#lyrics-toggle-btn');
  await lyricsButton.click();
  await page.locator('[data-stage-text-mode="title"]').click();
  assert.equal(await lyricsButton.getAttribute('data-mode'), 'title');
  assert.equal(await lyricsButton.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(errors, []);
  console.log('Original Home, spatial layout, custom backgrounds, stage and six DIY tabs passed');
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:process.env.TEST_WEBGL ? ['--enable-unsafe-swiftshader'] : ['--disable-webgl']});
  try { await check(await browser.newPage()); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
