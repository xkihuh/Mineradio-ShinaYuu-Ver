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
  await page.goto('http://localhost/');
  const click = key => page.locator('#studio [data-action="' + key + '"]').first().click();
  await page.waitForSelector('body.studio-open #studio');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector('#shinayuu-native-settings-section', {state:'attached', timeout:8000});
  await page.evaluate(() => {
    const draw = renderer.render.bind(renderer);
    window.stageDraws = 0;
    renderer.render = (...args) => { window.stageDraws++; return draw(...args); };
  });
  for (const [width,height] of [[540,720],[960,540],[1280,720],[1366,768],[1920,1080],[1440,900]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(360);
    const issues = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const problems = [];
      if (box('#top-right').top < box('#desktop-titlebar').bottom) problems.push('title bar');
      if (box('#search-stack').right > box('#studio [data-action=import]').left) problems.push('search');
      if (box('.st-actions').bottom > box('.st-hero').bottom) problems.push('hero');
      if (box('.st-dock').bottom > innerHeight+1) problems.push('dock');
      if (document.querySelector('.st-main').scrollWidth > document.querySelector('.st-main').clientWidth) problems.push('overflow');
      return problems;
    });
    assert.deepEqual(issues, [], 'Layout at ' + width + ': ' + issues);
  }
  await click('language');
  assert.equal(await page.locator('#studio h2').innerText(), 'Explore by mood');
  await click('language');
  await click('right');
  assert.equal(await page.locator('.st-albums strong').first().innerText(), 'J-Pop');
  await click('left');
  await page.locator('.st-object').hover();
  await page.waitForFunction(() => document.querySelector('.st-model').style.getPropertyValue('--yaw'));
  await click('motion');
  assert.equal(await page.locator('#studio.st-motion').count(), 0);
  await click('motion');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForSelector('#studio [data-action=motion]:disabled');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForSelector('#studio.st-motion');
  await click('volume');
  assert.equal(await page.evaluate(() => targetVolume), 0);
  await click('volume');
  await click('history');
  await page.waitForSelector('#home-dashboard-modal:visible');
  await page.keyboard.press('Escape');
  await click('local');
  await page.waitForSelector('#shinayuu-native-modal.show');
  await page.keyboard.press('Escape');
  await click('lists');
  await page.waitForSelector('#playlist-panel.peek');
  await page.mouse.move(800,420);
  await page.waitForTimeout(480);
  assert.equal(await page.evaluate(() => window.stageDraws), 0);
  await click('classic');
  await page.waitForFunction(() => window.stageDraws > 0);
  await page.locator('#studio-restore').click();
  await click('stage');
  await page.waitForSelector('body:not(.studio-open)');
  await page.keyboard.press('Home');
  await page.waitForSelector('body.studio-open');
  await page.locator('.st-albums button').first().click();
  assert.equal(await page.locator('#search-input').inputValue(), 'Lofi chill beats');
  assert.deepEqual(errors, []);
  console.log('Studio 3D renderer checks passed');
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--enable-unsafe-swiftshader']});
  try { await check(await browser.newPage()); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
