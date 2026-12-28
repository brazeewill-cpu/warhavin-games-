/** Exercise the source gallery and local rendering preference on a small phone. */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');

const root = path.resolve(__dirname, '..');
const mime = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.webmanifest':'application/manifest+json' };
const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) return response.writeHead(403).end();
    response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    response.end(await fs.readFile(file));
  } catch { response.writeHead(404).end(); }
});

async function gallery(page) {
  const menu = page.locator('#menu');
  const tap = name => menu.getByRole('button', { name, exact:true }).tap();
  await tap('3D model gallery');
  const canvas = page.locator('#model-turntable');
  const picker = menu.getByRole('combobox', { name:'3D model' });
  const digest = () => canvas.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const { width, height } = element;
    const { data } = element.getContext('2d').getImageData(0, 0, width, height);
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) opaque++;
    if (opaque < width * height * .01) throw Error('Empty model surface');
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).join('/');
  });
  await canvas.waitFor();
  const names = await picker.locator('option').allTextContents();
  assert.equal(names.length, 19);
  const renders = [];
  for (const [index, name] of names.entries()) {
    await picker.selectOption({ index });
    assert.equal(await canvas.getAttribute('aria-label'), name + ' in 3D');
    assert.ok(await menu.evaluate(m => m.scrollWidth <= m.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1));
    renders.push(await digest());
  }
  assert.equal(new Set(renders).size, names.length);
  console.log('PASS 19 distinct visible 3D models fit a 320px phone');

  await tap('Next');
  assert.equal(await digest(), renders[0]);
  await tap('Previous');
  assert.equal(await digest(), renders.at(-1));
  await canvas.press('ArrowRight');
  assert.notEqual(await digest(), renders.at(-1));
  await tap('Reset');
  assert.equal(await digest(), renders.at(-1));
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const session = await page.context().newCDPSession(page);
  for (const [type, fraction] of [['touchStart', .3], ['touchMove', .7], ['touchEnd', null]]) {
    const touchPoints = fraction ? [{ x:box.x + box.width * fraction, y:box.y + box.height / 2 }] : [];
    await session.send('Input.dispatchTouchEvent', { type, touchPoints });
  }
  await session.detach();
  assert.notEqual(await digest(), renders.at(-1));
  await menu.getByRole('button', {name:'Reset', exact:true}).press('Enter');
  assert.equal(await digest(), renders.at(-1));
  console.log('PASS previous, next, keyboard orbit, touch drag and reset');
}

async function battlefield(page) {
  const models = page.getByLabel('3D battlefield models', { exact:true });
  const options = async () => {
    await page.locator('#menu-button').tap();
    await page.getByRole('button', { name:'Options', exact:true }).tap();
  };
  const check = async expected => {
    await page.locator('#focus-home').tap();
    await waitForAsync(page, async () => (await import('./src/main.js')).getRuntimeStats().camera.zoom >= 16);
    assert.equal(await page.evaluate(async () => (await import('./src/main.js')).getViewStats().models), expected);
  };
  await page.locator('#menu-back').tap();
  await page.locator('#main-campaign').tap();
  await check(true);
  await options();
  await models.uncheck();
  await page.locator('#menu-close').tap();
  await check(false);
  await waitForAsync(page, async () => {
    const { preferences, autosave } = (await import('./src/main.js')).getRuntimeStats();
    return [preferences, autosave].every(s => !s.pending && !s.inFlight);
  });
  await page.reload({ waitUntil:'networkidle' });
  await check(false);
  await options();
  assert.equal(await models.isChecked(), false);
  await models.check();
  await page.locator('#menu-close').tap();
  await check(true);
  console.log('PASS battlefield model setting switches views and survives reload');
}

async function physicalCombat(page, origin) {
  // Keep real browser input and rendering, but only advance simulation time explicitly.
  await page.addInitScript(() => {
    const paint = window.requestAnimationFrame.bind(window);
    let time = 100;
    window.requestAnimationFrame = callback => paint(() => callback(time));
    window.advance = ms => new Promise(resolve => {
      time += ms;
      paint(() => paint(() => resolve()));
    });
  });
  const advance = (ms = 0) => page.evaluate(ms => window.advance(ms), ms);
  const shots = () => page.evaluate(async () => (await import('./src/main.js')).getViewStats().visibleShots);
  const openPhysics = async () => {
    for (const name of ['Options', 'Battle physics']) {
      await page.getByRole('button', { name, exact:true }).tap();
    }
  };
  const jump = async () => {
    await page.locator('#view-settings summary').tap();
    await page.locator('#jump-column').fill('15');
    await page.locator('#jump-row').fill('1');
    await page.locator('#jump-button').tap();
    await page.locator('#view-settings summary').tap();
    await advance();
  };
  const checkpoint = async () => {
    await waitForAsync(page, async () => {
      const { autosave } = (await import('./src/main.js')).getRuntimeStats();
      return !autosave.pending && !autosave.inFlight && !autosave.queuedResets;
    });
    return page.evaluate(async () => {
      const store = await (await import('./src/storage.js')).openSaveStore();
      try {
        const { physics, flood, session } = await store.loadAuto();
        return { shots:physics.shots, hp:flood.hp, paused:session.paused };
      } finally { await store.close(); }
    });
  };

  await page.goto(origin);
  await openPhysics();
  const physical = page.getByLabel('Physical combat for new battles', { exact:true });
  assert.equal(await physical.isChecked(), false);
  await physical.check();
  await page.locator('#menu-back').tap();
  await page.locator('#main-campaign').tap();
  await jump();
  // The first mission has a clear three-tile firing lane to the Flood core.
  await page.locator('#battlefield').press('Enter');
  await page.locator('#battlefield').press('Enter');
  await page.locator('#target-priority').selectOption('source');
  await advance();
  assert.match(await page.locator('#target-preview').textContent(), /Flood core.*Flight time 0\.27 s/);
  await page.locator('#start-button').tap();
  await advance();
  await advance(100);
  await advance(50);
  assert.ok(await shots() > 0);
  await page.locator('#menu-button').tap();
  await openPhysics();
  assert.match(await page.locator('#physics-status').textContent(), /Physical combat.*Locked/);
  assert.equal(await page.getByLabel('Physical combat in this battle').count(), 0);
  await physical.uncheck();
  await page.locator('#menu-close').tap();
  const saved = await checkpoint();
  assert.equal(saved.paused, true);
  assert.equal(saved.hp, 1000);
  assert.equal(saved.shots.length, 1);
  assert.ok(saved.shots[0].age > 0);
  await page.locator('#menu-button').tap();
  await page.getByRole('button', { name:'3D battlefield', exact:true }).tap();
  const sector = page.getByLabel('Battlefield sector');
  const scene = page.locator('#model-turntable');
  const renders = new Set();
  for (const value of ['home', 'neutral', 'map', 'flood']) {
    await sector.selectOption(value);
    assert.match(await page.locator('.model-stage output').textContent(), /Columns .*Rows .*Flood tiles/);
    const pixels = await scene.evaluate(canvas => canvas.toDataURL());
    assert.ok(pixels.length > 10000);
    renders.add(pixels);
  }
  assert.equal(renders.size, 4);
  const locator=page.getByRole('application',{name:/Battlefield locator/});
  const location=page.locator('.model-stage output');
  await sector.selectOption('full');
  assert.match(await location.textContent(),/Full map · 200 × 100 · .*Flood tiles/);
  const full=await scene.evaluate(canvas=>canvas.toDataURL());
  assert.ok(full.length>5000 && !renders.has(full));
  await scene.press('ArrowRight');
  await advance();
  assert.notEqual(await scene.evaluate(canvas=>canvas.toDataURL()),full);
  await locator.press('ArrowLeft');
  await advance();
  assert.match(await location.textContent(),/Columns 97–103 · Rows 48–54/);
  await sector.selectOption('full');
  assert.equal(await scene.evaluate(canvas=>canvas.toDataURL()),full);
  console.log('PASS full 3D map rotates and returns from detailed inspection');
  await locator.tap({position:{x:1,y:1}});
  await advance();
  assert.equal(await sector.inputValue(),'map');
  assert.match(await location.textContent(),/Columns 1–7 · Rows 1–7/);
  await locator.press('ArrowRight');
  await locator.press('Shift+ArrowDown');
  await advance();
  assert.match(await location.textContent(),/Columns 2–8 · Rows 8–14/);
  await page.getByRole('button',{name:'East',exact:true}).tap();
  await advance();
  assert.match(await location.textContent(),/Columns 9–15 · Rows 8–14/);
  const box=await locator.boundingBox();
  await locator.tap({position:{x:box.width-2,y:box.height-2}});
  await advance();
  assert.match(await location.textContent(),/Columns 194–200 · Rows 94–100/);
  // Start in the bottom-right corner. A blocked step must not eat the
  // first reverse step, even if all the input arrives in one frame.
  const burst=await locator.evaluate(async map=>{
    const canvas=document.querySelector('#model-turntable');
    const ctx=canvas.getContext('2d'), paint=ctx.putImageData;
    let paints=0;
    ctx.putImageData=function(...args){paints++;return paint.apply(this,args);};
    try{
      const press=(key,shiftKey=false)=>map.dispatchEvent(new KeyboardEvent('keydown',
        {key,shiftKey,bubbles:true,cancelable:true}));
      for(let i=0;i<10;i++)press('ArrowRight');
      for(let i=0;i<20;i++)press('ArrowLeft');
      for(let i=0;i<5;i++)press('ArrowUp',true);
      canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
      await window.advance(0);
      return paints;
    }finally{ctx.putImageData=paint;}
  });
  assert.match(await location.textContent(),/Columns 174–180 · Rows 59–65/);
  assert.equal(burst,1,'35 locator steps and rotation should draw one scene');
  await page.getByRole('button',{name:'Reset',exact:true}).tap();
  assert.match(await location.textContent(),/Columns 174–180 · Rows 59–65/);
  await locator.evaluate(map=>{
    map.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}));
    const picker=document.querySelector('[aria-label="Battlefield sector"]');
    picker.value='full';
    picker.dispatchEvent(new Event('change'));
  });
  await advance();
  assert.equal(await scene.evaluate(canvas=>canvas.toDataURL()),full);
  console.log('PASS rapid sector steps share a paint, reset keeps position and new selections win');
  await sector.selectOption('flood');
  console.log('PASS full battlefield locator supports touch, arrows, sector steps and edge clamping');
  await page.getByRole('button', { name:'Left', exact:true }).tap();
  await advance();
  assert.ok(!renders.has(await scene.evaluate(canvas => canvas.toDataURL())));
  assert.ok(await page.locator('#menu').evaluate(menu => menu.scrollWidth <= menu.clientWidth + 1));
  // Queue a final step in the same event as dismissal. Its frame must
  // leave the old canvas untouched after the menu loses ownership.
  const oldScene=await scene.elementHandle();
  const lastFrame=await oldScene.evaluate(canvas=>canvas.toDataURL());
  await locator.evaluate(map=>document.querySelector('#menu-close').addEventListener('click',()=>{
    map.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',shiftKey:true}));
  },{capture:true,once:true}));
  await page.locator('#menu-close').tap();
  await advance();
  assert.equal(await oldScene.evaluate(canvas=>canvas.toDataURL()),lastFrame);
  await oldScene.dispose();
  assert.deepEqual(await checkpoint(), saved);
  console.log('PASS 3D battlefield shows four sectors without advancing the paused shot');
  await page.reload({ waitUntil:'networkidle' });
  await jump();
  await advance(100);
  assert.equal(await shots(), 1);
  assert.deepEqual(await checkpoint(), saved);
  await page.locator('#resume-button').tap();
  await advance();
  for (let i = 0; i < 3; i++) await advance(100);
  await page.locator('#pause-button').tap();
  assert.equal(await shots(), 0);
  assert.equal((await checkpoint()).hp, 978);
  console.log('PASS opt-in physical combat restores a paused projectile and applies one hit on resume');
}

async function run() {
  let browser;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox'] });
    const page = await browser.newPage({ viewport:{width:320,height:568}, isMobile:true, hasTouch:true, serviceWorkers:'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = 'http://127.0.0.1:' + server.address().port;
    await page.goto(origin);
    await gallery(page);
    await battlefield(page);
    await page.close();
    const battle = await browser.newPage({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, serviceWorkers:'block' });
    battle.on('pageerror', error => errors.push(error.message));
    await physicalCombat(battle, origin);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
