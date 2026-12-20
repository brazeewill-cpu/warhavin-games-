/** Real-browser acceptance for regions, new defenses, tactical orders and recovery.
 * Test fixtures write through the real IndexedDB store; the application exposes
 * no mutable state or fault-injection API for these checks.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'expeditions-browser');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.json':'application/json', '.webmanifest':'application/manifest+json' };

async function run() {
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (pathname === '/fixture-seed.html') {
        response.setHeader('Content-Type','text/html');
        return response.end('<!doctype html><title>Acceptance fixture setup</title>');
      }
      const bundled = pathname.startsWith('/bundled/');
      const base = bundled ? path.join(root, 'release', 'site') : root;
      const relative = bundled ? pathname.slice('/bundled'.length) : pathname;
      const filename = path.resolve(base, '.' + (relative === '/' ? '/index.html' : relative));
      if (!filename.startsWith(base + path.sep)) return response.writeHead(403).end();
      response.setHeader('Content-Type', types[path.extname(filename)] || 'application/octet-stream');
      response.setHeader('Cache-Control', 'no-store');
      response.end(await fs.readFile(filename));
    } catch { response.writeHead(404).end(); }
  });
  let browser;
  const results = [];
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox'] });
    const origin = `http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output, { recursive:true });
    const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const stats = page => page.evaluate(async () => (await import('./src/main.js')).getRuntimeStats());
    const saved = page => page.evaluate(async () => {
      const store = await (await import('./src/storage.js')).openSaveStore();
      try { return await store.loadAuto(); } finally { await store.close(); }
    });
    const idle = page => waitForAsync(page, async () => {
      const s = (await import('./src/main.js')).getRuntimeStats().autosave;
      return s.pending === 0 && s.inFlight === 0 && !s.queuedResets;
    });
    const noOverflow = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal page overflow');
    async function scenario(name, action, options={}) {
      const context = await browser.newContext({ viewport:options.viewport || {width:1440,height:900}, serviceWorkers:options.offline ? 'allow' : 'block' });
      const errors = [];
      let page;
      try {
        await context.addInitScript(() => { window.__expansionUnhandled=[];window.addEventListener('unhandledrejection', event => window.__expansionUnhandled.push(String(event.reason))); });
        if(!options.offline){
          await context.addInitScript(()=>{window.__recordCalls=0;window.__failRecord=localStorage.getItem('test-fail-next-record')==='1';localStorage.removeItem('test-fail-next-record');});
          await context.route('**/src/storage.js',async route=>{const source=await fs.readFile(path.join(root,'src/storage.js'),'utf8');await route.fulfill({contentType:'text/javascript',body:source.replace('export async function openSaveStore(','async function actualOpenSaveStore(')+`
export {actualOpenSaveStore as __rawStore};export async function openSaveStore(options){const s=await actualOpenSaveStore(options);return new Proxy(s,{get(target,key){if(key==='recordExpeditionResult')return result=>{window.__recordCalls++;if(window.__failRecord){window.__failRecord=false;return Promise.reject(new Error('Injected record failure'));}return target.recordExpeditionResult(result);};return Reflect.get(target,key);}});}`});});
        }
        page = await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + (options.offline ? '/bundled/' : '/'), {waitUntil:'networkidle'});
        await page.getByRole('button', {name:'Main campaign',exact:true}).waitFor();
        const detail = await action(page, context);
        await noOverflow(page);
        assert.deepEqual(errors, [], 'no unhandled browser exceptions');
        assert.deepEqual(await page.evaluate(() => window.__expansionUnhandled), [], 'no unhandled rejected operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});
        console.log(`PASS ${name}`);
      } catch (error) {
        console.error('FAILED SCENARIO', name, JSON.stringify(await page?.evaluate(async () => ({
          stats:(await import('./src/main.js')).getRuntimeStats(),
          menu:document.querySelector('#menu-content')?.textContent,
          notice:document.querySelector('#notification')?.textContent,
        })).catch(() => null), null, 2));
        throw error;
      } finally { await context.close(); }
    }
    async function seedProgress(page, completed) {
      await page.evaluate(async completed => {
        const store = await (await import('./src/storage.js')).openSaveStore();
        try { await store.writeProgress({completed}); } finally { await store.close(); }
      }, completed);
      await page.reload({waitUntil:'networkidle'});
      await page.getByRole('button', {name:'Main campaign',exact:true}).waitFor();
    }
    async function jump(page, x, y) {
      await page.locator('#view-settings').evaluate(element => { element.open=true; });
      await page.locator('#jump-column').fill(String(x+1));await page.locator('#jump-row').fill(String(y+1));await page.locator('#jump-button').click();
      await page.locator('#view-settings').evaluate(element => { element.open=false; });
      await page.locator('#battlefield').scrollIntoViewIfNeeded();await frame(page);
    }
    async function selectAt(page, x, y) {
      await jump(page,x,y);await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);
    }

    const records=page=>page.evaluate(async()=>{const m=await import('./src/storage.js'),s=await(m.__rawStore||m.openSaveStore)();try{return{records:await s.readExpeditionRecords(),progress:await s.readProgress()};}finally{s.close();}});
    async function seed(page,config={},bundled=false){
      await page.goto(origin+'/fixture-seed.html');
      await page.evaluate(async config=>{
        const game=await import('/src/engine.js'),rules=await import('/src/expeditions.js'),transport=await import('/src/storage.js');
        const state=game.createExpedition(config.custom?rules.createCustomExpedition(config.custom):config.id||'endless-first-meadow',config.seed??123);
        if(config.wave){game.startWave(state);state.elapsed=config.elapsed||0;state.objective.holdTime=state.objective.type==='survive'?state.elapsed:0;}
        if(config.regrowth){state.flood.hp=0;const tile=state.tiles[state.flood.y*200+state.flood.x];tile.slime=0;delete state.flood.depths[tile.y*200+tile.x];state.expedition.regrowthRemaining=config.regrowth;}
        if(config.retired)game.endExpedition(state);
        if(!game.validateState(state))throw Error('Invalid browser expedition fixture');
        localStorage.removeItem('slimewar-emergency');if(config.fail)localStorage.setItem('test-fail-next-record','1');
        const store=await(transport.__rawStore||transport.openSaveStore)();try{await store.saveAuto(state);}finally{await store.close();}
      },config);
      await page.goto(origin+(bundled?'/bundled/':'/'),{waitUntil:'networkidle'});await frame(page);
    }
    await scenario('mobile contracts and seeded custom loadout are playable',async page=>{
      await page.getByRole('button',{name:'Expeditions',exact:true}).click();await page.getByRole('button',{name:'Challenge contracts',exact:true}).click();
      assert.equal(await page.locator('[data-expedition-id]').count(),3);
      await page.getByRole('button',{name:'View Meadow Breaker',exact:true}).click();await page.locator('#expedition-seed').fill('51');await page.getByRole('button',{name:'Start expedition',exact:true}).click();await idle(page);
      assert.equal((await stats(page)).mode,'expedition');assert.equal((await saved(page)).seed,51);assert.equal(await page.locator('.tower-card[data-type="arc"]').isDisabled(),true);
      await page.locator('#menu-button').click();await page.getByRole('button',{name:'Expeditions',exact:true}).click();await page.getByRole('button',{name:'Custom expedition',exact:true}).click();
      await page.locator('#custom-region').selectOption('2');await page.locator('#custom-duration').fill('30');await page.locator('#custom-pressure').selectOption('0.5');await page.locator('#custom-seed').fill('123');
      await page.locator('[data-loadout-type]').evaluateAll(inputs=>inputs.forEach(input=>input.checked=input.dataset.loadoutType==='bolt'));
      assert.ok(await page.locator('.loadout-option').evaluateAll(labels=>labels.every(label=>label.getBoundingClientRect().height>=48)));await page.screenshot({path:path.join(output,'custom-builder-390x844.png'),fullPage:true});
      const epoch=(await stats(page)).runEpoch;
      await page.locator('form.custom-expedition').evaluate(form=>{for(let i=0;i<100;i++)form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});await idle(page);
      const state=await saved(page);assert.equal(state.seed,123);assert.equal(state.expedition.id,'custom');assert.deepEqual(state.expedition.allowedTowers,['bolt']);assert.equal(state.objective.holdRequired,30);assert.equal((await stats(page)).runEpoch,epoch+1);
      const same=await page.evaluate(async()=>{const a=await import('./src/engine.js'),b=await import('./src/expeditions.js'),s=a.createExpedition(b.createCustomExpedition({region:2,durationSeconds:30,pressure:.5,allowedTowers:['bolt']}),123);const db=await(await import('./src/storage.js')).openSaveStore();try{return JSON.stringify(s.tiles)===JSON.stringify((await db.loadAuto()).tiles);}finally{db.close();}});assert.ok(same);
      return{contracts:3,customSeed:123,launchActivations:100,acceptedLaunches:1};
    },{viewport:{width:390,height:844}});
    await scenario('survival pause and manual slots preserve source reformation',async page=>{
      await seed(page,{custom:{durationSeconds:30},wave:true,elapsed:10,regrowth:1});await idle(page);
      const source = page.locator('#flood-value');
      const checkCountdown = async () => {
        assert.equal(await source.innerText(), 'Source reforms in 1s · No new expansion points');
        assert.match(await page.locator('#expedition-status').textContent(), /Source reforms in 1s/);
      };
      await checkCountdown();
      const before=await saved(page);await page.waitForTimeout(150);assert.equal((await saved(page)).elapsed,before.elapsed);
      await page.locator('#save-button').click();await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{return(await s.listSlots())[0].exists;}finally{s.close();}});
      await page.getByText('Slot 1 · Custom First Meadow',{exact:true}).waitFor();
      await page.locator('#menu-back').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();await idle(page);
      await page.locator('#save-button').click();await page.locator('#menu').getByRole('button',{name:'Load',exact:true}).first().click();await page.getByRole('button',{name:'Confirm',exact:true}).click();await idle(page);
      assert.equal((await stats(page)).mode,'expedition');assert.equal((await saved(page)).expedition.regrowthRemaining,1);
      await checkCountdown();
      await source.scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(output,'source-countdown.png')});
      await page.locator('#pause-button').click();
      await waitForAsync(page,async()=>{
        const run=(await import('./src/main.js')).getRuntimeStats();
        return run.expedition?.resurgences===1 && document.querySelector('#flood-value').textContent.startsWith('Core 1000 HP');
      });
      await page.locator('#pause-button').click();await idle(page);assert.equal((await saved(page)).flood.hp,1000);
      await frame(page);
      assert.match(await source.innerText(), /^Core 1000 HP · [0-9]+ \/ 500 points · [0-9.]+× · source depth [0-9.]+$/);
      assert.match(await page.locator('#expedition-status').textContent(), /Resurgences 1/);
      await page.screenshot({path:path.join(output,'survival-reformation.png'),fullPage:true});
      return {manualSlot:1,reformedHp:1000,pausedRecovery:true,sourceCountdown:true,liveSourceRestored:true};
    });
    await scenario('freezing a paused survival source refreshes inspection and the accessible map label',async page=>{
      await seed(page,{wave:true,regrowth:20});
      await page.locator('#inspect-button').click();
      await page.locator('#focus-source').click();
      const check = async phrase => {
        await frame(page);
        for(const id of ['flood-value','expedition-status','inspection-summary']){
          assert.ok((await page.locator('#'+id).innerText()).includes(phrase),id+' should say '+phrase);
        }
        assert.ok((await page.locator('#battlefield').getAttribute('aria-label')).includes(phrase));
        const run = await stats(page);
        assert.ok(run.paused);
        assert.equal(run.elapsed,0);
      };
      const change = async labels => {
        await page.locator('#battlefield').focus();
        await page.keyboard.press('c');
        for(const label of labels)await page.getByLabel(label,{exact:true}).click();
        await page.locator('#menu-close').click();
      };
      const active='Source reforms in 20s', frozen='Source return frozen · 20s left';
      const master='Enable cheats', freeze='Freeze Flood expansion and damage';
      await check(active);
      await change([master,freeze]);await check(frozen);
      await change([master]);await check(active);
      await change([master]);await check(frozen);
      await change([freeze]);await check(active);
      return {frozenWhilePaused:true,masterToggle:true,accessibleLabel:true,elapsed:0};
    },{viewport:{width:390,height:844}});
    await scenario('ranked timed survival earns a medal without campaign unlocks',async page=>{
      await seed(page,{id:'survive-first-meadow',wave:true,elapsed:119.9});await page.locator('#pause-button').click();
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='saved');
      await page.getByRole('heading',{name:'Expedition result',exact:true}).waitFor();const data=await records(page);
      assert.equal(data.records.best['survive-first-meadow'].medal,'gold');assert.deepEqual(data.progress.completed,[]);
      await page.screenshot({path:path.join(output,'medal-result.png'),fullPage:true});return{medal:'gold',campaignUnlocks:0};
    });
    await scenario('ending endless survival banks a local personal best',async page=>{
      await seed(page,{wave:true,elapsed:121});await page.locator('#end-expedition-button').click();await page.getByRole('button',{name:'Confirm end expedition',exact:true}).click();
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='saved');const data=await records(page);
      assert.equal(data.records.best['endless-first-meadow'].medal,'bronze');assert.deepEqual(data.progress.completed,[]);
      await page.getByRole('button',{name:'Expeditions',exact:true}).last().click();await page.getByRole('button',{name:'Personal bests',exact:true}).click();await page.locator('[data-expedition-id="endless-first-meadow"]').waitFor();assert.match(await page.locator('#menu-content').textContent(),/bronze/);
      return{retired:true,medal:'bronze',campaignUnlocks:0};
    });
    for(const reload of[false,true])await scenario(`failed result persistence recovers by ${reload?'reload':'one explicit retry'}`,async page=>{
      await seed(page,{wave:true,elapsed:130,retired:true,fail:true});
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='failed');
      assert.equal((await saved(page)).phase,'lost');assert.equal((await saved(page)).mode,'expedition');assert.equal(Object.keys((await records(page)).records.best).length,0);
      if(reload)await page.reload({waitUntil:'networkidle'});
      else{
        await page.locator('#menu-back').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();assert.equal((await stats(page)).mode,'expedition');
        await page.getByRole('button',{name:'Retry saving result',exact:true}).evaluate(button=>{for(let i=0;i<100;i++)button.click();});
      }
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='saved');
      assert.equal((await records(page)).records.best['endless-first-meadow'].medal,'bronze');assert.equal(await page.evaluate(()=>__recordCalls),reload?1:2);
      return{reload,terminalResultRetained:true,recordCalls:reload?1:2};
    });
    await scenario('independent IndexedDB stores merge concurrent best records atomically',async page=>{
      const result=await page.evaluate(async()=>{
        const t=await import('./src/storage.js'),g=await import('./src/engine.js'),c=await import('./src/expeditions.js'),a=await(t.__rawStore||t.openSaveStore)(),b=await(t.__rawStore||t.openSaveStore)();
        try{const summaries=Array.from({length:20},(_,i)=>{const s=g.createExpedition('endless-first-meadow');g.startWave(s);s.elapsed=121+i;s.kills=i*3;g.endExpedition(s);return c.scoreExpedition(s);});await Promise.all(summaries.map((r,i)=>(i%2?a:b).recordExpeditionResult(r)));const data=await a.readExpeditionRecords();return{score:data.best['endless-first-meadow'].score,expected:summaries.at(-1).score,keys:Object.keys(data.best).length};}finally{a.close();b.close();}
      });assert.equal(result.score,result.expected);assert.equal(result.keys,1);return result;
    });
    await scenario('bundled custom expeditions restore offline',async(page,context)=>{
      await seed(page,{custom:{region:3,durationSeconds:45},seed:777},true);
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async k=>(await(await caches.open(k)).keys()).map(r=>r.url)))).flat();return urls.some(u=>u.endsWith('/src/expeditions.js'));});
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);
      assert.equal((await stats(page)).mode,'expedition');assert.equal((await saved(page)).seed,777);assert.equal((await saved(page)).objective.holdRequired,45);return{offline:true,seed:777};
    },{offline:true,viewport:{width:390,height:844}});
    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),results},null,2)+'\n');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
