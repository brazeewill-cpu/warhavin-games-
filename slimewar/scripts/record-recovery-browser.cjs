/** Real IndexedDB recovery acceptance. Faults abort real browser transactions;
 * fixtures never add mutable state or privileged hooks to the game. */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'record-recovery-browser');
const recordKey = 'expedition-records-v1';
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.json':'application/json', '.webmanifest':'application/manifest+json' };

async function run() {
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (pathname === '/fixture-seed.html') return response.writeHead(200, {'Content-Type':'text/html'}).end('<!doctype html><title>Recovery fixture setup</title>');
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
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox']});
    const origin = `http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output, {recursive:true});
    const stats = page => page.evaluate(async () => (await import('./src/main.js')).getRuntimeStats());
    const idle = page => waitForAsync(page, async () => {
      const s = (await import('./src/main.js')).getRuntimeStats().autosave;
      return !s.pending && !s.inFlight && !s.queuedResets;
    });
    const raw = (page, key=recordKey) => page.evaluate(key => new Promise((resolve, reject) => {
      const request = indexedDB.open('slimewar-rebuild-v1', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result, transaction = database.transaction('records', 'readonly');
        let value = null;
        const read = transaction.objectStore('records').get(key);
        read.onsuccess = () => { value = read.result?.value ?? null; };
        transaction.oncomplete = () => { database.close();resolve(value); };
        transaction.onabort = transaction.onerror = () => { database.close();reject(transaction.error || Error('Fixture read failed')); };
      };
    }), key);
    const inspect = page => page.evaluate(async () => {
      const s = await (await import('./src/storage.js')).openSaveStore();
      try { return await s.inspectExpeditionRecovery(); } finally { await s.close(); }
    });
    const readResult = page => page.evaluate(async () => {
      const s = await (await import('./src/storage.js')).openSaveStore();
      try { return {records:await s.readExpeditionRecords(), auto:await s.loadAuto(), slot:await s.loadSlot(0), settings:await s.readSettings(), progress:await s.readProgress()}; }
      finally { await s.close(); }
    });
    async function seed(page, config={}) {
      await page.goto(origin + '/fixture-seed.html');
      const fixture = await page.evaluate(async config => {
        const g = await import('/src/engine.js'), e = await import('/src/expeditions.js'), t = await import('/src/storage.js');
        const old = g.createExpedition('endless-first-meadow', 24681357);
        g.startWave(old);old.elapsed=121;g.endExpedition(old);
        const best = e.scoreExpedition(old);
        const records = config.future ? {version:99,best:{[best.id]:best},future:{keep:'exact'}} : {version:1,best:{[best.id]:best}};
        if (config.corrupt !== false && !config.future) records.best.damaged={id:'damaged',score:'unreadable'};
        const store = await t.openSaveStore();
        try {
          await store.writeProgress({completed:[1,2]});
          await store.writeSettings({audio:false,volume:23,quality:360});
          await store.saveSlot(0, g.createLevel(7));
          if (config.terminal) {
            const current = g.createExpedition('endless-first-meadow', 11223344);
            g.startWave(current);current.elapsed=133;current.kills=2;g.endExpedition(current);
            if (!g.validateState(current)) throw Error('Invalid recovery fixture');
            await store.saveAuto(current);
          }
        } finally { await store.close(); }
        await new Promise((resolve, reject) => {
          const request = indexedDB.open('slimewar-rebuild-v1',1);
          request.onerror=()=>reject(request.error);
          request.onsuccess=()=>{
            const database=request.result, transaction=database.transaction('records','readwrite');
            transaction.objectStore('records').put({key:'expedition-records-v1',value:records});
            transaction.oncomplete=()=>{database.close();resolve();};
            transaction.onabort=transaction.onerror=()=>{database.close();reject(transaction.error);};
          };
        });
        localStorage.removeItem('slimewar-emergency');
        if(config.abortRecord)localStorage.setItem('fixture-abort-next-record','1');
        return {records,best};
      }, config);
      await page.goto(origin + (config.offline ? '/bundled/' : '/'), {waitUntil:'networkidle'});
      return fixture;
    }
    async function recovery(page, fromResult=false) {
      if (!fromResult) {
        await page.getByRole('button',{name:'Options',exact:true}).click();
      }
      await page.getByRole('button',{name:'Record recovery',exact:true}).click();
      await page.getByRole('heading',{name:'Record recovery',exact:true}).waitFor();
      await page.getByRole('button',{name:'Refresh inspection',exact:true}).waitFor();
    }
    async function repair(page, burst=false) {
      await page.getByRole('button',{name:'Review repair',exact:true}).click();
      await page.getByRole('heading',{name:'Repair local records?',exact:true}).waitFor();
      const confirm = page.getByRole('button',{name:'Confirm repair',exact:true});
      if (burst) await confirm.evaluate(button => { for(let i=0;i<100;i++)button.click(); });
      else await confirm.click();
      await page.locator('#record-archive').waitFor();
    }
    async function scenario(name, action, options={}) {
      const context = await browser.newContext({viewport:options.viewport || {width:1280,height:900},serviceWorkers:options.offline?'allow':'block'});
      const errors=[];
      let page;
      try {
        await context.addInitScript(() => {
          window.__recoveryUnhandled=[];window.__repairPuts=0;window.__recordAborts=0;window.__abortNextRepair=false;
          window.__abortNextRecord=localStorage.getItem('fixture-abort-next-record')==='1';
          localStorage.removeItem('fixture-abort-next-record');
          window.addEventListener('unhandledrejection',event=>window.__recoveryUnhandled.push(String(event.reason)));
          const original=IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put=function(value,...args){
            const record=value?.key==='expedition-records-v1', repair=record&&value?.value?.version===2;
            if(repair)window.__repairPuts++;
            const request=original.call(this,value,...args);
            if(record&&(window.__abortNextRecord||repair&&window.__abortNextRepair)){
              window.__abortNextRecord=false;window.__abortNextRepair=false;window.__recordAborts++;this.transaction.abort();
            }
            return request;
          };
        });
        page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});
        await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page,context);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
        assert.deepEqual(errors,[],'no unhandled browser exceptions');
        assert.deepEqual(await page.evaluate(()=>window.__recoveryUnhandled),[],'no unhandled rejected operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
      } catch(error) {
        console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent,stats:(await import('./src/main.js')).getRuntimeStats()})).catch(()=>null),null,2));throw error;
      } finally { await context.close(); }
    }

    await scenario('mobile corruption repair preserves the original and recovers a pending result',async page=>{
      const fixture=await seed(page,{terminal:true});
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='failed');
      const epoch=(await stats(page)).runEpoch;
      const protectedKeys=await Promise.all(['slot:0','settings','progress'].map(key=>raw(page,key)));
      await recovery(page,true);
      assert.deepEqual(JSON.parse(await page.locator('#record-original').inputValue()),fixture.records);
      await page.locator('#record-original').focus();
      await page.keyboard.press('Control+A');
      assert.ok(await page.locator('#record-original').evaluate(field=>field.readOnly&&field.selectionEnd===field.value.length),'original is keyboard-selectable and read-only');
      await repair(page,true);
      assert.equal(await page.evaluate(()=>window.__repairPuts),1,'one repair transaction for a 100-activation burst');
      assert.deepEqual(JSON.parse(await page.locator('#record-archive').inputValue()),fixture.records);
      assert.equal((await inspect(page)).status,'archived');
      assert.deepEqual(await Promise.all(['slot:0','settings','progress'].map(key=>raw(page,key))),protectedKeys);
      assert.equal((await readResult(page)).auto.phase,'lost','pending result journal remains until explicit retry');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile recovery has no horizontal overflow');
      await page.screenshot({path:path.join(output,'repaired-records-390x844.png'),fullPage:true});
      await page.getByRole('button',{name:'Return to expedition result',exact:true}).click();
      await page.getByRole('button',{name:'Retry saving result',exact:true}).click();
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='saved');
      await waitForAsync(page,async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{return await s.loadAuto()===null;}finally{await s.close();}});
      const result=await readResult(page);
      assert.equal(result.records.best[fixture.best.id].seed,11223344);
      assert.equal(result.auto,null,'journal clears only after the durable result');
      assert.equal(result.slot.level,7);assert.deepEqual(result.progress.completed,[1,2]);assert.equal(result.settings.volume,23);
      assert.equal((await stats(page)).runEpoch,epoch,'repair does not replace the active run');
      assert.deepEqual(JSON.parse((await inspect(page)).archiveJSON),fixture.records,'ordinary result merge retains original archive');
      await page.getByRole('button',{name:'Expeditions',exact:true}).click();await page.getByRole('button',{name:'Personal bests',exact:true}).click();
      await page.locator('[data-expedition-id="endless-first-meadow"]').getByRole('button',{name:/Replay best seed/}).waitFor();
      assert.doesNotMatch(await page.locator('#menu-content').textContent(),/records are corrupt/i,'a repaired re-read clears the current warning');
      return {repairActivations:100,repairTransactions:1,pendingResultRecovered:true,manualSlot:1,originalPreserved:true};
    },{viewport:{width:390,height:844}});

    await scenario('an aborted IndexedDB repair leaves exact original data and can retry',async page=>{
      const fixture=await seed(page);
      await recovery(page);await page.getByRole('button',{name:'Review repair',exact:true}).click();
      await page.evaluate(()=>{window.__abortNextRepair=true;});
      await page.getByRole('button',{name:'Confirm repair',exact:true}).click();
      await page.locator('#record-action-status').filter({hasText:'Records were not changed:'}).waitFor();
      assert.deepEqual(await raw(page),fixture.records);
      assert.equal(await page.evaluate(()=>window.__recordAborts),1);
      assert.equal((await inspect(page)).status,'corrupt');
      await page.getByRole('button',{name:'Refresh inspection',exact:true}).click();await repair(page);
      assert.deepEqual(JSON.parse((await inspect(page)).archiveJSON),fixture.records);
      return {realTransactionAborts:1,originalPreserved:true,retrySucceeded:true};
    });

    await scenario('stale archive removal cannot erase a concurrently improved best',async(page,context)=>{
      await seed(page);
      await page.evaluate(async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{await s.repairExpeditionRecords((await s.inspectExpeditionRecovery()).revision);}finally{await s.close();}});
      await recovery(page);await page.getByRole('button',{name:'Review archive removal',exact:true}).click();
      const second=await context.newPage();await second.goto(origin+'/fixture-seed.html');
      await second.evaluate(async()=>{const s=await(await import('/src/storage.js')).openSaveStore();try{const r=(await s.readExpeditionRecords()).best['endless-first-meadow'];await s.recordExpeditionResult({...r,score:r.score+999,kills:r.kills+1,seed:998877});}finally{await s.close();}});
      const changed=await raw(page);
      await page.getByRole('button',{name:'Confirm archive removal',exact:true}).click();
      await page.locator('#record-action-status').filter({hasText:'Records were not changed:'}).waitFor();
      assert.deepEqual(await raw(page),changed,'stale confirmation leaves the entire newer envelope untouched');
      assert.equal((await inspect(page)).status,'archived');
      await page.getByRole('button',{name:'Refresh inspection',exact:true}).click();
      await page.getByRole('button',{name:'Review archive removal',exact:true}).click();
      await page.getByRole('button',{name:'Confirm archive removal',exact:true}).click();
      await page.locator('#record-recovery-status').filter({hasText:'No repair is needed'}).waitFor();
      const fresh=await inspect(page);assert.equal(fresh.status,'healthy');assert.equal(fresh.archiveJSON,null);assert.equal(fresh.records.best['endless-first-meadow'].seed,998877);
      await second.close();return {concurrentTabs:2,staleRemovalRejected:true,explicitFreshRemovalPreservesBest:true};
    });

    await scenario('best-seed replay respects pending result protection and accepts one rapid launch',async page=>{
      const fixture=await seed(page,{terminal:true,corrupt:false,abortRecord:true});
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='failed');
      const epoch=(await stats(page)).runEpoch;
      await page.getByRole('button',{name:'Expeditions',exact:true}).click();await page.getByRole('button',{name:'Personal bests',exact:true}).click();
      await page.locator(`[data-expedition-id="${fixture.best.id}"]`).getByRole('button',{name:/Replay best seed/}).click();
      await page.getByRole('heading',{name:'Expedition result',exact:true}).waitFor();assert.equal((await stats(page)).runEpoch,epoch);
      await page.getByRole('button',{name:'Retry saving result',exact:true}).click();
      await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='saved');
      await page.getByRole('button',{name:'Expeditions',exact:true}).click();await page.getByRole('button',{name:'Personal bests',exact:true}).click();
      const card=page.locator(`[data-expedition-id="${fixture.best.id}"]`);await card.getByText(/Best seed: 11223344/).waitFor();
      await card.getByRole('button',{name:/Replay best seed/}).evaluate(button=>{for(let i=0;i<100;i++)button.click();});
      await idle(page);const current=await readResult(page);
      assert.equal((await stats(page)).runEpoch,epoch+1);assert.equal(current.auto.seed,11223344);assert.equal(current.auto.phase,'build');
      return {pendingReplayBlocked:true,seed:11223344,replayActivations:100,acceptedLaunches:1};
    });

    await scenario('unknown future records remain inspectable and read-only',async page=>{
      const fixture=await seed(page,{future:true});await recovery(page);
      assert.equal((await inspect(page)).status,'unsupported');
      assert.equal(await page.getByRole('button',{name:'Review repair',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Review archive removal',exact:true}).count(),0);
      assert.deepEqual(await raw(page),fixture.records);
      assert.deepEqual(JSON.parse(await page.locator('#record-original').inputValue()),fixture.records);
      return {futureVersion:99,mutations:0,rawPreserved:true};
    });

    await scenario('bundled recovery and archived bests remain usable offline',async(page,context)=>{
      const fixture=await seed(page,{offline:true});
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();return urls.some(url=>url.endsWith('/src/main.js'))&&urls.some(url=>url.endsWith('/src/storage.js'));});
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Options',exact:true}).waitFor();await recovery(page);await repair(page);
      assert.deepEqual(JSON.parse((await inspect(page)).archiveJSON),fixture.records);
      await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Options',exact:true}).waitFor();await recovery(page);
      assert.equal((await inspect(page)).status,'archived');await page.locator('#record-archive').waitFor();
      await page.screenshot({path:path.join(output,'offline-recovery-390x844.png'),fullPage:true});
      return {offline:true,repairSurvivesReload:true,originalPreserved:true};
    },{offline:true,viewport:{width:390,height:844}});

    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),results},null,2)+'\n');
  } finally { await browser?.close();await new Promise(resolve=>server.close(resolve)); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
