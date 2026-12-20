/** Manual-slot integrity through real Chromium, IndexedDB and production UI.
 * IDB faults and held acknowledgments are test-only; slot summaries are never
 * substituted and the game exposes no mutable testing API.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(process.env.SLIMEWAR_ROOT || path.join(__dirname, '..'));
const output = path.resolve(process.env.SLOTS_BROWSER_OUTPUT || path.join(root, 'release', 'slots-browser'));
const mime = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.json':'application/json', '.webmanifest':'application/manifest+json'};
const storageWrapper = [
  'export { actualOpenSaveStore as __testOpenSaveStore };',
  'export async function openSaveStore(options) {',
  ' const store = await actualOpenSaveStore(options);',
  ' return new Proxy(store, {get(target, key) {',
  '  const io = globalThis.__slotsIo;',
  '  if (!io) return Reflect.get(target, key);',
  '  const counters = {saveSlotIfEmpty:"emptyCalls", saveSlot:"replaceCalls", deleteSlot:"deleteCalls", recoverSlot:"recoverCalls"};',
  '  if (counters[key]) return (...args) => { io[counters[key]]++;return target[key](...args); };',
  '  if (key === "writeProgress" || key === "completeCampaignLevel") return async value => {',
  '   io.progressCalls++;const result = await target[key](value);',
  '   if (io.holdProgress) await new Promise(resolve => { io.releaseProgress = () => { io.holdProgress=false;resolve(); }; });',
  '   return result;',
  '  };',
  '  return Reflect.get(target, key);',
  ' }});',
  '}',
].join('\n');

async function run() {
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (pathname === '/fixture-seed.html') return response.writeHead(200, {'Content-Type':'text/html'}).end('<!doctype html><title>Manual slot fixture setup</title>');
      const bundled = pathname.startsWith('/bundled/');
      const base = bundled ? path.join(root, 'release', 'site') : root;
      const relative = bundled ? pathname.slice('/bundled'.length) : pathname;
      const filename = path.resolve(base, '.' + (relative === '/' ? '/index.html' : relative));
      if (!filename.startsWith(base + path.sep)) return response.writeHead(403).end();
      response.setHeader('Content-Type', mime[path.extname(filename)] || 'application/octet-stream');
      response.setHeader('Cache-Control', 'no-store');response.end(await fs.readFile(filename));
    } catch { response.writeHead(404).end(); }
  });
  let browser;
  const results = [];
  try {
    await new Promise((resolve, reject) => { server.once('error', reject);server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox']});
    const origin = 'http://127.0.0.1:' + server.address().port;
    await fs.mkdir(output, {recursive:true});
    const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const stats = page => page.evaluate(async () => (await import('./src/main.js')).getRuntimeStats());
    const idle = page => waitForAsync(page, async () => {
      const r = (await import('./src/main.js')).getRuntimeStats();
      return ['autosave', 'preferences', 'slotLoads'].every(key => !r[key]?.pending && !r[key]?.inFlight && !r[key]?.queuedResets);
    });
    const row = (page, index) => page.locator('.save-list article[data-slot-index="' + index + '"]');
    const rowStatus = (page, index, status) => page.locator('.save-list article[data-slot-index="' + index + '"][data-slot-status="' + status + '"]').waitFor();
    async function mainMenu(page) {
      if (!await page.locator('#menu').evaluate(element => element.open)) await page.locator('#menu-button').click();
      else if (!await page.locator('#menu-content').getByRole('button', {name:'Main campaign', exact:true}).count()) {
        const main = page.locator('#menu-content').getByRole('button', {name:'Main menu', exact:true});
        if (await main.count()) await main.click();else await page.locator('#menu-back').click();
      }
      await page.locator('#menu-content').getByRole('button', {name:'Main campaign', exact:true}).waitFor();
    }
    async function openSlots(page) {
      await mainMenu(page);await page.locator('#menu-content').getByRole('button', {name:'Save & load · 10 slots', exact:true}).click();
      await page.locator('.save-list article[data-slot-index="9"]').waitFor();
      assert.equal(await page.locator('.save-list article').count(), 10);
    }
    async function refresh(page) {
      await page.getByRole('button', {name:'Refresh save slots', exact:true}).click();
      await page.locator('.save-list article[data-slot-index="9"]').waitFor();
    }
    async function expectNotice(page, expected) {
      // Slot-list I/O can finish before the next frame flushes queued feedback.
      await page.locator('#notification').filter({hasText:expected}).waitFor({state:'attached'});
      assert.match(await page.locator('#notification').textContent(), expected);
    }
    async function rawSlot(page, index) {
      return page.evaluate(async index => {
        const db = await new Promise((resolve, reject) => { const request=indexedDB.open('slimewar-rebuild-v1');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error); });
        try { return await new Promise((resolve, reject) => {
          const tx=db.transaction('records','readonly'), request=tx.objectStore('records').get('slot:' + index);let value;
          request.onsuccess=()=>{ value=request.result?.value ?? null; };tx.oncomplete=()=>resolve(JSON.stringify(value));tx.onerror=()=>reject(tx.error);
        }); } finally { db.close(); }
      }, index);
    }
    async function mutateSlot(page, {index = 0, kind}) {
      return page.evaluate(async ({index, kind}) => {
        const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('slimewar-rebuild-v1');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
        try { await new Promise((resolve,reject)=>{
          const tx=db.transaction('records','readwrite'), store=tx.objectStore('records'), request=store.get('slot:' + index);
          request.onsuccess=()=>{
            const entry=request.result;if(!entry)throw Error('Expected an existing raw slot fixture');
            if(kind==='damaged')entry.value.metadata.phase='future-phase';
            else if(kind==='future')entry.value.version=2;
            else if(kind==='transport'){entry.value.metadata=null;entry.value.snapshot.runs[0][0]=20001;}
            else if(kind==='semantic'){entry.value.metadata=null;entry.value.snapshot.state.kills=-1;}
            else throw Error('Unknown slot mutation');
            store.put(entry);
          };tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
        }); } finally {db.close();}
      }, {index,kind});
    }
    const profile = page => page.evaluate(async () => {
      const module=await import('./src/storage.js'), store=await(module.__testOpenSaveStore || module.openSaveStore)();
      try {return {progress:await store.readProgress(),settings:await store.readSettings(),other:await store.loadSlot(9),records:await store.readExpeditionRecords()};}
      finally {await store.close();}
    });
    const battle = page => page.evaluate(async () => {
      const module=await import('./src/storage.js'),store=await(module.__testOpenSaveStore || module.openSaveStore)();
      try {const value=await store.loadAuto();if(value){delete value.checkpointAt;delete value.session;delete value.events;}return value;}finally{await store.close();}
    });
    async function seed(page, {damaged=false, offline=false}={}) {
      await idle(page);await page.goto(origin + '/fixture-seed.html');
      const fixture=await page.evaluate(async () => {
        const game=await import('/src/engine.js'), water=await import('/src/flood.js'), module=await import('/src/storage.js');
        const current=game.createLevel(1,'campaign',42),saved=game.createLevel(7,'campaign',0);
        saved.coins=10000;
        for(let y=19;y<=22;y++)for(let x=19;x<=24;x++){
          const tile=saved.tiles[y*saved.width+x];Object.assign(tile,{terrain:'grass',elevation:0,slime:0,slow:0});water.clearFloodDepth(saved,tile);
        }
        for(const [type,x]of[['barracks',20],['foundry',21],['terraform',22]]){
          const placed=game.placeTower(saved,type,x,20);if(!placed.ok)throw Error(placed.reason);
        }
        saved.towers.find(t=>t.type==='foundry').charges=7;saved.soldiers[0].hp=73;
        saved.tiles[19999].elevation=-130;saved.core.hp=742;saved.coins=888.75;saved.events=[];
        current.session={speed:1,paused:true};saved.session={speed:2,paused:true};
        if(!game.validateState(current)||!game.validateState(saved))throw Error('Invalid manual slot fixture');
        const store=await(module.__testOpenSaveStore||module.openSaveStore)();
        try {
          for(let index=0;index<10;index++)await store.deleteSlot(index);
          await store.writeSettings({quality:360,audio:false,volume:27,announcements:false,highContrast:true,planBuild:true});
          await store.writeProgress({completed:[2,4]});await store.saveSlot(0,saved);await store.saveSlot(9,game.createLevel(9,'campaign',123));await store.saveAuto(current);
        }finally{await store.close();}
        localStorage.removeItem('slimewar-emergency');
        delete saved.events;delete saved.session;return saved;
      });
      if(damaged)await mutateSlot(page,{kind:'damaged'});
      await page.goto(origin+(offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.locator('#menu-button').waitFor();await frame(page);await idle(page);
      assert.equal((await stats(page)).level,1);return fixture;
    }
    async function recover(page,index=0) {
      await row(page,index).getByRole('button',{name:'Recover checkpoint',exact:true}).click();
      await page.getByRole('heading',{name:'Recover slot '+(index+1)+'?',exact:true}).waitFor();
      await page.getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);await idle(page);
    }
    async function confirmRow(page,index,label,title) {
      await row(page,index).getByRole('button',{name:label,exact:true}).click();
      await page.getByRole('heading',{name:title,exact:true}).waitFor();
      await page.getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);
    }
    async function scenario(name, action, options={}) {
      const viewport=options.viewport||{width:1280,height:900};
      const context=await browser.newContext({viewport,hasTouch:viewport.width<500,serviceWorkers:options.offline?'allow':'block'});
      const errors=[];let page;
      try {
        await context.addInitScript(()=>{
          window.__slotsUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__slotsUnhandled.push(String(event.reason)));
          window.__slotsIo={emptyCalls:0,replaceCalls:0,deleteCalls:0,recoverCalls:0,progressCalls:0,holdProgress:false};
          window.__slotFault={read:null,write:null,readsFailed:0,writesFailed:0};
          const get=IDBObjectStore.prototype.get,put=IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.get=function(key){if(this.name==='records'&&window.__slotFault.read===key){window.__slotFault.readsFailed++;throw new DOMException('Injected slot read failure','UnknownError');}return get.call(this,key);};
          IDBObjectStore.prototype.put=function(value,...args){if(this.name==='records'&&window.__slotFault.write===value?.key){window.__slotFault.writesFailed++;throw new DOMException('Injected storage quota failure','QuotaExceededError');}return put.call(this,value,...args);};
        });
        if(options.io)await context.route('**/src/storage.js',async route=>{
          const source=await fs.readFile(path.join(root,'src/storage.js'),'utf8');
          assert.ok(source.includes('export async function openSaveStore('));
          await route.fulfill({status:200,contentType:'text/javascript',body:source.replace('export async function openSaveStore(','async function actualOpenSaveStore(')+storageWrapper});
        });
        page=await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});
        await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page,context);
        assert.deepEqual(errors,[],'no uncaught browser errors');assert.deepEqual(await page.evaluate(()=>window.__slotsUnhandled),[],'no unhandled browser operations');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log('PASS '+name);
      }catch(error){
        console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({runtime:(await import('./src/main.js')).getRuntimeStats(),menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent,io:window.__slotsIo,fault:window.__slotFault})).catch(()=>null),null,2));throw error;
      }finally{await context.close();}
    }

    await scenario('a failed real IndexedDB slot read is unavailable and refresh restores safe occupied actions',async page=>{
      await seed(page);const original=await rawSlot(page,0),before=await battle(page),protectedBefore=await profile(page);
      await page.evaluate(()=>{window.__slotFault.read='slot:0';});await openSlots(page);await rowStatus(page,0,'unavailable');
      assert.match(await row(page,0).textContent(),/Unavailable/);assert.equal(await row(page,0).getByRole('button').count(),0);
      assert.ok(await page.evaluate(()=>window.__slotFault.readsFailed>=1),'the actual IDB adapter experienced a read failure');
      await page.evaluate(()=>{window.__slotFault.read=null;});assert.equal(await rawSlot(page,0),original);await refresh(page);await rowStatus(page,0,'saved');
      assert.equal(await row(page,0).getByRole('button',{name:'Overwrite',exact:true}).count(),1);assert.equal(await row(page,0).getByRole('button',{name:'Save',exact:true}).count(),0);
      assert.deepEqual(await battle(page),before);assert.deepEqual(await profile(page),protectedBefore);return{actualIdbReadFault:true,destructiveActionsWhileUnavailable:0,refreshRetainsOriginal:true};
    });

    await scenario('mobile recovery validates the saved battle and leaves damaged metadata and the local profile untouched',async page=>{
      const expected=await seed(page,{damaged:true}),original=await rawSlot(page,0),protectedBefore=await profile(page),epoch=(await stats(page)).runEpoch;
      await openSlots(page);await rowStatus(page,0,'damaged');assert.equal(await row(page,0).getByRole('button',{name:'Save',exact:true}).count(),0);
      const contrasts=await row(page,0).locator('strong').evaluate(label=>{
        const original=document.body.classList.contains('high-contrast'),results=[];
        const color=value=>{const channels=value.match(/[\d.]+/g).map(Number);return{rgb:channels.slice(0,3),alpha:channels[3]??1};};
        const blend=(front,back)=>front.rgb.map((value,index)=>value*front.alpha+back[index]*(1-front.alpha));
        const luminance=rgb=>rgb.map(value=>{const channel=value/255;return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;}).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
        try{
          // Probe both actual CSS themes synchronously, restoring the preference's
          // class before yielding; the stored settings and controls are untouched.
          for(const highContrast of[false,true]){
            document.body.classList.toggle('high-contrast',highContrast);
            const ancestors=[];for(let element=label;element;element=element.parentElement)ancestors.unshift(element);
            let background=[255,255,255];for(const element of ancestors)background=blend(color(getComputedStyle(element).backgroundColor),background);
            const foreground=blend(color(getComputedStyle(label).color),background),a=luminance(foreground),b=luminance(background);
            results.push({mode:highContrast?'high-contrast':'normal',ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)});
          }
        }finally{document.body.classList.toggle('high-contrast',original);}
        return results;
      });
      for(const measurement of contrasts)assert.ok(measurement.ratio>=4.5,measurement.mode+' slot label contrast is at least 4.5:1');
      await row(page,0).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'mobile-damaged-slot-recovery-390x844.png'),fullPage:true});
      await recover(page);const r=await stats(page);assert.equal(r.level,7);assert.equal(r.paused,true);assert.equal(r.runEpoch,epoch+1);assert.equal(r.elapsed,0);assert.equal(r.resources,888.75);
      assert.deepEqual(await battle(page),expected);assert.equal(await rawSlot(page,0),original);assert.deepEqual(await profile(page),protectedBefore);
      return{seed:0,paused:true,completeBattleRestored:true,originalRawRecordPreserved:true,profileAndOtherSlotPreserved:true,labelContrast:contrasts};
    },{viewport:{width:390,height:844}});

    await scenario('future records and invalid recovery snapshots never replace the current run or their original bytes',async page=>{
      const checks=[];
      for(const kind of['future','transport','semantic']){
        await seed(page);await mutateSlot(page,{kind});const original=await rawSlot(page,0),before=await battle(page),epoch=(await stats(page)).runEpoch;
        await openSlots(page);await rowStatus(page,0,kind==='future'?'unsupported':'damaged');
        if(kind==='future')assert.equal(await row(page,0).getByRole('button',{name:'Recover checkpoint',exact:true}).count(),0);
        else{await recover(page);await page.getByRole('heading',{name:'Ten places to return.',exact:true}).waitFor();await rowStatus(page,0,'damaged');await expectNotice(page,/incomplete|unchanged/i);}
        assert.equal((await stats(page)).runEpoch,epoch);assert.deepEqual(await battle(page),before);assert.equal(await rawSlot(page,0),original);checks.push(kind);
      }
      return{checks,adoptions:0,rawRecordsPreserved:true};
    });

    await scenario('a stale empty slot view cannot overwrite a checkpoint another real store has inserted',async page=>{
      await seed(page);await openSlots(page);await rowStatus(page,1,'empty');const before=await battle(page),epoch=(await stats(page)).runEpoch;
      const inserted=await page.evaluate(async()=>{const module=await import('./src/storage.js'),store=await(module.__testOpenSaveStore||module.openSaveStore)();try{await store.saveSlot(1,(await import('./src/engine.js')).createLevel(11,'campaign',0));return await store.loadSlot(1);}finally{await store.close();}});
      const original=await rawSlot(page,1);await row(page,1).getByRole('button',{name:'Save',exact:true}).click();await rowStatus(page,1,'saved');
      await expectNotice(page,/no longer empty|refresh/i);assert.equal(await rawSlot(page,1),original);
      assert.equal(inserted.level,11);assert.equal(inserted.seed,0);assert.equal((await stats(page)).runEpoch,epoch);assert.deepEqual(await battle(page),before);
      return{staleListingRejected:true,insertedLevel:11,originalRawRecordPreserved:true,runUnchanged:true};
    });

    await scenario('concurrent actual IndexedDB empty-slot writers commit one complete activation-time snapshot',async page=>{
      await seed(page);
      const result=await page.evaluate(async()=>{
        const module=await import('./src/storage.js'),game=await import('./src/engine.js'),open=module.__testOpenSaveStore||module.openSaveStore;
        const first=await open(),second=await open(),a=game.createLevel(12,'campaign',0),b=game.createLevel(13,'campaign',42);
        const expectedA=structuredClone(a),expectedB=structuredClone(b);
        try{
          const pendingA=first.saveSlotIfEmpty(2,a),pendingB=second.saveSlotIfEmpty(2,b);a.coins=900;b.coins=901;
          const outcomes=await Promise.allSettled([pendingA,pendingB]),saved=await first.loadSlot(2),winner=outcomes.findIndex(item=>item.status==='fulfilled');
          return{backend:first.backend,fulfilled:outcomes.filter(item=>item.status==='fulfilled').length,rejected:outcomes.filter(item=>item.status==='rejected').length,winner,actual:saved,expected:winner===0?expectedA:expectedB,bank:saved.coins,level:saved.level};
        }finally{await first.close();await second.close();}
      });
      assert.equal(result.backend,'indexedDB');assert.equal(result.fulfilled,1);assert.equal(result.rejected,1);assert.deepEqual(result.actual,result.expected,'the complete stored state matches the winning activation snapshot');assert.equal(result.bank,100);
      const{actual,expected,...summary}=result;return{...summary,matches:true};
    });

    await scenario('rapid slot actions and obsolete native button intents accept only their deliberate current operation',async page=>{
      await seed(page,{damaged:true});await openSlots(page);await rowStatus(page,1,'empty');const protectedBefore=await profile(page);
      await row(page,1).getByRole('button',{name:'Save',exact:true}).evaluate(button=>{window.__oldSlotSave=button;for(let i=0;i<100;i++)button.click();});await rowStatus(page,1,'saved');
      assert.equal(await page.evaluate(()=>window.__slotsIo.emptyCalls),1);
      await row(page,0).getByRole('button',{name:'Replace save',exact:true}).click();await page.getByRole('heading',{name:'Replace save in slot 1?',exact:true}).waitFor();
      assert.match(await page.locator('#menu-content').textContent(),/original.*replaced/i);
      await page.getByRole('button',{name:'Confirm',exact:true}).evaluate(button=>{window.__oldSlotConfirm=button;for(let i=0;i<100;i++)button.click();});await rowStatus(page,0,'saved');
      assert.equal(await page.evaluate(()=>window.__slotsIo.replaceCalls),1);
      await page.evaluate(()=>{for(let i=0;i<100;i++){window.__oldSlotSave.click();window.__oldSlotConfirm.click();}});await frame(page);
      assert.deepEqual(await page.evaluate(()=>({empty:window.__slotsIo.emptyCalls,replace:window.__slotsIo.replaceCalls})),{empty:1,replace:1});
      await row(page,0).getByRole('button',{name:'Delete',exact:true}).focus();await page.keyboard.down('Space');
      await page.getByRole('button',{name:'Refresh save slots',exact:true}).evaluate(button=>button.click());await page.keyboard.up('Space');await rowStatus(page,0,'saved');
      assert.equal(await page.evaluate(()=>window.__slotsIo.deleteCalls),0,'held Space cannot transfer into a fresh slot view');
      await row(page,0).getByRole('button',{name:'Delete',exact:true}).click();await page.getByRole('heading',{name:'Delete slot 1?',exact:true}).waitFor();
      await page.getByRole('button',{name:'Confirm',exact:true}).evaluate(button=>{for(let i=0;i<100;i++)button.click();});await rowStatus(page,0,'empty');
      assert.equal(await page.evaluate(()=>window.__slotsIo.deleteCalls),1);assert.deepEqual(await profile(page),protectedBefore);
      return{activationsPerAction:100,emptySaves:1,replacements:1,deletions:1,detachedActivationsIgnored:200,heldSpaceCanceled:true};
    },{io:true});

    await scenario('quota failure preserves the previous checkpoint and pending victory still fences recovery adoption',async page=>{
      await seed(page);await openSlots(page);const original=await rawSlot(page,0),before=await battle(page),epoch=(await stats(page)).runEpoch;
      await page.evaluate(()=>{window.__slotFault.write='slot:0';});await confirmRow(page,0,'Overwrite','Overwrite slot 1?');await rowStatus(page,0,'saved');
      assert.equal(await rawSlot(page,0),original);assert.deepEqual(await battle(page),before);assert.equal((await stats(page)).runEpoch,epoch);assert.equal(await page.evaluate(()=>window.__slotFault.writesFailed),1);
      await page.evaluate(()=>{window.__slotFault.write=null;});await confirmRow(page,0,'Overwrite','Overwrite slot 1?');await rowStatus(page,0,'saved');assert.notEqual(await rawSlot(page,0),original);
      await seed(page,{damaged:true});const damagedOriginal=await rawSlot(page,0);await page.evaluate(()=>{window.__slotsIo.holdProgress=true;});
      await mainMenu(page);await page.getByRole('button',{name:'Cheat codes',exact:true}).click();await page.getByRole('checkbox',{name:'Enable cheats',exact:true}).check();
      await page.getByRole('button',{name:'OPENROAD · Complete this objective',exact:true}).click();
      await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.completion.status==='saving'&&typeof window.__slotsIo.releaseProgress==='function';});
      const pending=await stats(page),journal=await battle(page),protectedBefore=await profile(page);assert.equal(journal.phase,'won');
      await openSlots(page);await rowStatus(page,0,'damaged');await recover(page);
      assert.equal((await stats(page)).runEpoch,pending.runEpoch);assert.equal((await stats(page)).level,1);assert.equal((await stats(page)).phase,'won');assert.equal((await stats(page)).completion.status,'saving');
      assert.equal(await rawSlot(page,0),damagedOriginal);assert.deepEqual(await battle(page),journal);assert.deepEqual(await profile(page),protectedBefore);
      await page.evaluate(()=>window.__slotsIo.releaseProgress());await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='saved');await idle(page);
      assert.equal((await stats(page)).runEpoch,pending.runEpoch);assert.equal(await page.evaluate(()=>window.__slotsIo.recoverCalls),1);
      return{actualQuotaFailure:true,priorRecordRetained:true,explicitRetrySucceeded:true,pendingVictoryJournalRetained:true,recoveryAdoptionsWhilePending:0};
    },{io:true});

    await scenario('bundled offline recovery preserves the original and normal fresh slots still save and load complete battles',async(page,context)=>{
      const expected=await seed(page,{damaged:true,offline:true}),original=await rawSlot(page,0),protectedBefore=await profile(page);
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();return !!navigator.serviceWorker.controller&&urls.some(url=>url.endsWith('/src/storage.js'));});
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await page.locator('#menu-button').waitFor();await frame(page);await idle(page);
      await openSlots(page);await rowStatus(page,0,'damaged');await recover(page);assert.equal((await stats(page)).level,7);assert.equal((await stats(page)).paused,true);assert.deepEqual(await battle(page),expected);
      await openSlots(page);await rowStatus(page,1,'empty');await row(page,1).getByRole('button',{name:'Save',exact:true}).focus();await page.keyboard.press('Space');await rowStatus(page,1,'saved');
      await confirmRow(page,1,'Load','Load slot 2?');await idle(page);assert.equal((await stats(page)).level,7);assert.equal((await stats(page)).paused,true);assert.deepEqual(await battle(page),expected);
      assert.equal(await rawSlot(page,0),original);assert.deepEqual(await profile(page),protectedBefore);return{offline:true,damagedOriginalPreserved:true,completeRecovery:true,nativeSpaceSave:true,freshSlot:2,normalLoadPaused:true,profileAndOtherSlotPreserved:true};
    },{offline:true,viewport:{width:390,height:844}});

    assert.equal(results.length,8);await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),root,results},null,2)+'\n');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
