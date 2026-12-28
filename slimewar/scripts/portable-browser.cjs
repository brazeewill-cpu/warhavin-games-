/** Portable checkpoints: real IndexedDB, isolated browser contexts and native UI.
 * No mutable production-state hook or native file bridge is installed. */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'portable-browser');
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
const workerPath = '/src/portable-preview-worker.js';
const workerRoute = '**' + workerPath;
const exportWorkerPath = '/src/portable-export-worker.js';
const workerThreshold = 96 * 1024;
const rawSlotNote = 'Flood checkpoint — 守望 🌊';

async function holdFirstWorkerScript(context, scriptPath = workerPath) {
  let seen, release, handled;
  const requested = new Promise(resolve => { seen = resolve; });
  const barrier = new Promise(resolve => { release = resolve; });
  const finished = new Promise(resolve => { handled = resolve; });
  let requests = 0;
  await context.route('**' + scriptPath, async route => {
    if (++requests !== 1) return route.continue();
    seen();
    await barrier;
    try { await route.continue(); }
    catch { /* Termination can detach the parked request. */ }
    finally { handled(); }
  });
  return {
    get requests() { return requests; }, release, finished,
    async waitForRequest() {
      let timer;
      try {
        await Promise.race([requested, new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('The worker did not request ' + scriptPath)), 15000);
        })]);
      } finally { clearTimeout(timer); }
    },
  };
}

async function run() {
  const server = http.createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      if(pathname==='/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Portable checkpoint fixture setup</title>');
      const bundled=pathname.startsWith('/bundled/'),base=bundled?path.join(root,'release','site'):root;
      const relative=bundled?pathname.slice('/bundled'.length):pathname;
      const file=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
      if(!file.startsWith(base+path.sep))return response.writeHead(403).end();
      response.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');response.setHeader('Cache-Control','no-store');response.end(await fs.readFile(file));
    } catch {response.writeHead(404).end();}
  });
  let browser;const results=[];
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const origin=`http://127.0.0.1:${server.address().port}`;await fs.mkdir(output,{recursive:true});
    const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const stats=page=>page.evaluate(async()=>(await import('./src/main.js')).getRuntimeStats());
    const idle=page=>waitForAsync(page,async()=>{
      const r=(await import('./src/main.js')).getRuntimeStats();
      return ['autosave','preferences','slotLoads'].every(key=>!r[key].pending&&!r[key].inFlight&&!r[key].queuedResets);
    });
    const saved=(page,slot=null)=>page.evaluate(async slot=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{return slot===null?await store.loadAuto():await store.loadSlot(slot);}finally{await store.close();}
    },slot);
    const protectedRecords=page=>page.evaluate(()=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('slimewar-rebuild-v1',1);request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const database=request.result,transaction=database.transaction('records','readonly');let records=[];
        const read=transaction.objectStore('records').getAll();read.onsuccess=()=>{records=read.result.filter(item=>item.key!=='auto').sort((a,b)=>a.key.localeCompare(b.key));};
        transaction.oncomplete=()=>{database.close();resolve(records);};transaction.onabort=transaction.onerror=()=>{database.close();reject(transaction.error||Error('Fixture read failed'));};
      };
    }));
    const digest=page=>page.evaluate(async()=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{const state=await store.loadAuto();if(!state)return null;const {checkpointAt,session,events,...battle}=state;const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');}
      finally{await store.close();}
    });
    const codeDigest=(page,code)=>page.evaluate(async code=>{
      const {state,summary}=(await import('./src/portable.js')).decodePortableSave(code),{checkpointAt,session,events,...battle}=state;
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));
      return {summary,digest:Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join(''),events:state.events.length};
    },code);
    const manualExportParity=page=>page.evaluate(async()=>{
      const {encodePortableSave}=await import('./src/portable.js');
      const {restoreState}=await import('./src/validate.js');
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{
        const state=restoreState(await store.loadSlot(0)),field=document.querySelector('#portable-code');
        return{exact:field.value===encodePortableSave(state),readOnly:field.readOnly,level:state.level,note:state.tiles.at(-1).portableNote};
      }finally{await store.close();}
    });
    const expectedRawSlot={exact:true,readOnly:true,level:42,note:rawSlotNote};
    const noOverflow=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
    async function trackedContext(options,errors) {
      const viewport=options.viewport||{width:1280,height:900};
      const context=await browser.newContext({viewport,hasTouch:viewport.width<500,serviceWorkers:options.offline?'allow':'block'});
      await context.addInitScript(({noClipboard,watchWorker,workerPath,exportWorkerPath})=>{
        window.__portableUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__portableUnhandled.push(String(event.reason)));
        if(noClipboard)Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Fixture clipboard refusal');}}});
        if(watchWorker){
          const NativeWorker=window.Worker,workers=new WeakMap();
          window.__portableWorkerLifecycle=[];
          window.__portableExportWorkerLifecycle=[];
          window.Worker=class extends NativeWorker {
            constructor(url,options){
              super(url,options);
              const pathname=new URL(url,location.href).pathname;
              const lifecycle=pathname.endsWith(workerPath)?window.__portableWorkerLifecycle:
                pathname.endsWith(exportWorkerPath)?window.__portableExportWorkerLifecycle:null;
              if(!lifecycle)return;
              const entry={responses:0,terminations:0};
              workers.set(this,entry);lifecycle.push(entry);
              this.addEventListener('message',()=>entry.responses++);
            }
            terminate(){
              const entry=workers.get(this);
              if(entry)entry.terminations++;
              return super.terminate();
            }
          };
        }
      },{noClipboard:!!options.noClipboard,watchWorker:!!options.watchWorker,workerPath,exportWorkerPath});
      context.on('page',page=>{page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));});
      return context;
    }
    async function seed(page,config={}) {
      await page.goto(origin+'/fixture-seed.html');
      const fixture=await page.evaluate(async({config,rawSlotNote})=>{
        const g=await import('/src/engine.js'),p=await import('/src/portable.js');
        function makeLargePortable(state) {
          // Alternate supported elevations to produce many tile runs.
          for(let index=0;index<10000;index++){
            const tile=state.tiles[index];
            if(tile.terrain==='grass'&&tile.elevation===0)tile.elevation=index%2?-10:10;
          }
        }
        const state=config.terminal?g.createExpedition('endless-first-meadow',555):config.expedition?g.createExpedition(config.expedition,24681357):g.createLevel(config.level||2,'campaign',24681357);
        state.coins=10000;
        for(let y=19;y<=24;y++)for(let x=19;x<=25;x++)Object.assign(state.tiles[y*state.width+x],{terrain:'grass',elevation:0,slime:0,slow:0});
        if(config.rich!==false&&!config.terminal){
          const allowed=state.mode==='expedition'?state.expedition.allowedTowers:null;
          const candidates=[['barracks',20,20],['foundry',21,20],['terraform',22,20],['arc',20,21],['medic',21,21]];
          for(const [type,x,y]of candidates)if(!allowed||allowed.includes(type)){const placed=g.placeTower(state,type,x,y);if(!placed.ok)throw Error(placed.reason);}
          const barracks=state.towers.find(t=>t.type==='barracks');if(barracks){const result=g.setBarracksRally(state,barracks.id,{x:20,y:22});if(!result.ok)throw Error(result.reason);}
          const foundry=state.towers.find(t=>t.type==='foundry');if(foundry){const result=g.craftBarrierCharge(state,foundry.id,3);if(!result.ok)throw Error(result.reason);}
          const terraform=state.towers.find(t=>t.type==='terraform');if(terraform){const quote=g.quoteTerrainEdit(state,terraform.id,[{x:23,y:20}],10);if(!quote.ok)throw Error(quote.reason);const changed=g.applyTerrainEdit(state,terraform.id,[{x:23,y:20}],10,quote.transactionId);if(!changed.ok)throw Error(changed.reason);}
          const arc=state.towers.find(t=>t.type==='arc');if(arc)g.setTargetPriority(state,arc.id,'source');
        }
        if(config.largeCurrent)makeLargePortable(state);
        state.coins=config.coins??4321;
        if(config.terminal){g.startWave(state);state.elapsed=121;state.kills=state.cleared=state.resourceDefeats=3;g.endExpedition(state);}
        state.events=[];if(!g.validateState(state))throw Error('Invalid portable browser fixture');
        const manual=g.createLevel(42,'campaign',98765);manual.coins=6543;manual.tiles[20*200+23].elevation=20;
        if(config.rawManual)manual.tiles.at(-1).portableNote=rawSlotNote;
        const other=g.createLevel(9,'campaign',888);other.coins=999;
        if(config.largeDestination)makeLargePortable(other);
        const store=await(await import('/src/storage.js')).openSaveStore();
        try{
          await store.writeSettings({quality:360,audio:false,volume:27,planBuild:true,announcements:false});await store.writeProgress({completed:[1,2]});
          await store.saveSlot(0,manual);await store.saveAuto(state);
          if(config.corruptManual)await store.saveSlot(1,manual);
          await store.recordExpeditionResult({id:'endless-first-meadow',kind:'endless',score:1234,medal:'bronze',elapsed:121,kills:2,homeHp:900,completed:false,eligible:true,seed:17});
        }finally{await store.close();}
        if(config.terminal)await new Promise((resolve,reject)=>{
          const request=indexedDB.open('slimewar-rebuild-v1',1);request.onerror=()=>reject(request.error);request.onsuccess=()=>{
            const database=request.result,transaction=database.transaction('records','readwrite');transaction.objectStore('records').put({key:'expedition-records-v1',value:{version:1,best:{damaged:{broken:true}}}});
            transaction.oncomplete=()=>{database.close();resolve();};transaction.onabort=transaction.onerror=()=>{database.close();reject(transaction.error);};
          };
        });
        if(config.corruptManual)await new Promise((resolve,reject)=>{
          const request=indexedDB.open('slimewar-rebuild-v1',1);request.onerror=()=>reject(request.error);request.onsuccess=()=>{
            const database=request.result,transaction=database.transaction('records','readwrite'),records=transaction.objectStore('records');
            const read=records.get('slot:1');read.onsuccess=()=>{
              const record=read.result;
              record.value.snapshot.state.tiles[0].x=1;
              records.put(record);
            };
            transaction.oncomplete=()=>{database.close();resolve();};transaction.onabort=transaction.onerror=()=>{database.close();reject(transaction.error||Error('Fixture write aborted'));};
          };
        });
        localStorage.removeItem('slimewar-emergency');
        return{level:state.level,coins:state.coins,towerCount:state.towers.length,soldierCount:state.soldiers.length,seed:state.seed,otherCode:p.encodePortableSave(other),expedition:state.expedition?structuredClone(state.expedition):null,objective:structuredClone(state.objective)};
      },{config,rawSlotNote});
      await page.goto(origin+(config.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await frame(page);await idle(page);return fixture;
    }
    async function openPortable(page) {
      if(await page.getByRole('heading',{name:'Portable checkpoints',exact:true}).count())return;
      const menu=page.locator('#menu');
      if(!await menu.evaluate(element=>element.open))await page.locator('#menu-button').click();
      if(!await menu.getByRole('button',{name:'Backup & restore',exact:true}).count())await page.locator('#menu-back').click();
      await menu.getByRole('button',{name:'Backup & restore',exact:true}).click();await page.getByRole('heading',{name:'Portable checkpoints',exact:true}).waitFor();
    }
    async function createSaveCode(page,source='current') {
      await page.locator('#portable-source').selectOption(source);await page.getByRole('button',{name:'Create save code',exact:true}).click();
      await waitForAsync(page,()=>!!document.querySelector('#portable-code').value);
    }
    async function exportCode(page,source='current') {
      await createSaveCode(page,source);return page.locator('#portable-code').inputValue();
    }
    async function previewCode(page,code) {
      await page.locator('#portable-input').fill(code);await page.getByRole('button',{name:'Preview save code',exact:true}).click();await page.getByRole('button',{name:'Load this checkpoint',exact:true}).waitFor();
    }
    async function scenario(name,action,options={}) {
      const errors=[],context=await trackedContext(options,errors);let page;
      try{
        page=await context.newPage();await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page,context,errors);await noOverflow(page);assert.deepEqual(errors,[],'no unhandled browser exceptions');assert.deepEqual(await page.evaluate(()=>window.__portableUnhandled),[],'no rejected browser operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
      }catch(error){console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({stats:(await import('./src/main.js')).getRuntimeStats(),status:document.querySelector('#portable-status')?.textContent,menu:document.querySelector('#menu-content')?.textContent?.slice(0,6000)})).catch(()=>null),null,2));throw error;}
      finally{await context.close();}
    }

    await scenario('mobile save codes move a complete campaign between isolated installations',async(page,context,errors)=>{
      const fixture=await seed(page);await openPortable(page);const original=await digest(page),epoch=(await stats(page)).runEpoch;
      const code=await exportCode(page),decoded=await codeDigest(page,code);assert.equal(decoded.events,0);assert.equal(decoded.digest,original);assert.equal(decoded.summary.towerCount,fixture.towerCount);assert.equal(decoded.summary.soldierCount,25);assert.equal(await digest(page),original);assert.equal((await stats(page)).runEpoch,epoch);
      assert.ok(code.length<=workerThreshold,'ordinary exported saves use the compact preview path');
      const targetContext=await trackedContext({viewport:{width:390,height:844},watchWorker:true},errors);
      try{
        const target=await targetContext.newPage();await seed(target,{level:9,rich:false,coins:999});await openPortable(target);const protectedBefore=await protectedRecords(target),targetBefore=await digest(target),targetEpoch=(await stats(target)).runEpoch;
        await previewCode(target,code);assert.deepEqual(await target.evaluate(()=>window.__portableWorkerLifecycle),[],'compact preview starts no worker');assert.equal(await digest(target),targetBefore);assert.equal((await stats(target)).runEpoch,targetEpoch);assert.equal((await stats(target)).level,9);assert.match(await target.locator('#portable-preview').textContent(),/25 soldiers/);await noOverflow(target);await target.locator('#portable-preview').scrollIntoViewIfNeeded();await target.screenshot({path:path.join(output,'portable-preview-390x844.png'),fullPage:true});
        await target.getByRole('button',{name:'Load this checkpoint',exact:true}).click();await frame(target);await idle(target);assert.equal((await stats(target)).runEpoch,targetEpoch+1);assert.equal((await stats(target)).paused,true);assert.equal(await digest(target),original);assert.deepEqual(await protectedRecords(target),protectedBefore);
        const restored=await saved(target);assert.equal(restored.soldiers.length,25);assert.ok(restored.soldiers.every(soldier=>soldier.maxHp===100));assert.equal(restored.tiles[20*200+23].elevation,10);assert.equal(restored.towers.find(t=>t.type==='foundry').charges,3);
        await target.locator('#pause-button').click();await frame(target);await target.locator('#start-button').click();await waitForAsync(target,async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{const state=await s.loadAuto();return state?.phase==='wave'&&state.elapsed>0;}finally{await s.close();}});await target.locator('#pause-button').click();await idle(target);
        assert.equal((await stats(target)).paused,true);assert.deepEqual(await protectedRecords(target),protectedBefore);assert.deepEqual(await target.evaluate(()=>window.__portableUnhandled),[]);
      }finally{await targetContext.close();}
      return{isolatedInstallations:2,wholeBattleDigestMatched:true,soldiers:25,previewIsReadOnly:true,compactPreviewWithoutWorker:true,loadStartsPaused:true,explicitResume:true};
    },{viewport:{width:390,height:844}});

    await scenario('manual slot export is read-only and ignores a stale asynchronous source',async page=>{
      await seed(page);await openPortable(page);const before=await digest(page),protectedBefore=await protectedRecords(page),epoch=(await stats(page)).runEpoch;
      await page.locator('#portable-source').selectOption('0');await page.getByRole('button',{name:'Create save code',exact:true}).evaluate(button=>{
        button.click();const select=document.querySelector('#portable-source');select.value='current';select.dispatchEvent(new Event('change',{bubbles:true}));
      });await idle(page);await waitForAsync(page,async()=>!document.querySelector('#portable-source').disabled&&!Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='Create save code').disabled);assert.equal(await page.locator('#portable-code').inputValue(),'','stale slot read does not repopulate the output');
      const code=await exportCode(page,'0'),decoded=await codeDigest(page,code);assert.equal(decoded.summary.level,42);assert.equal(await digest(page),before);assert.equal((await stats(page)).runEpoch,epoch);assert.deepEqual(await protectedRecords(page),protectedBefore);
      await previewCode(page,code);assert.match(await page.locator('#portable-preview').textContent(),/Level 42/);await page.getByRole('button',{name:'Keep current run',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Load this checkpoint',exact:true}).count(),0);assert.equal(await digest(page),before);
      return{sourceSlot:1,previewLevel:42,sourceChangeCancelsOutput:true,currentRunUntouched:true,slotUnchanged:true};
    });

    await scenario('repeated raw-slot export stays single and switching back to the same slot discards stale work',async(page,context)=>{
      await seed(page,{rawManual:true});await openPortable(page);
      const original=await digest(page),protectedBefore=await protectedRecords(page),epoch=(await stats(page)).runEpoch;
      const script=await holdFirstWorkerScript(context,exportWorkerPath);
      const source=page.locator('#portable-source'),output=page.locator('#portable-code');
      const button=page.getByRole('button',{name:'Create save code',exact:true});
      const workers=()=>page.evaluate(()=>window.__portableExportWorkerLifecycle);
      try{
        await source.selectOption('0');
        await button.evaluate(control=>{for(let index=0;index<100;index++)control.click();});
        await script.waitForRequest();
        assert.equal(await page.locator('#portable-status').textContent(),'Creating save code…');
        assert.equal(await button.isDisabled(),true);
        assert.equal(await output.inputValue(),'');
        assert.equal(script.requests,1);
        assert.deepEqual(await workers(),[{responses:0,terminations:0}]);

        await source.selectOption('current');
        await source.selectOption('0');
        await waitForAsync(page,()=>window.__portableExportWorkerLifecycle[0]?.terminations===1);
        script.release();await script.finished;await frame(page);
        assert.equal(await output.inputValue(),'');
        assert.match(await page.locator('#portable-status').textContent(),/choose create save code/i);
        assert.deepEqual(await workers(),[{responses:0,terminations:1}]);

        const priorExports=(await stats(page)).portable.exports;
        await createSaveCode(page,'0');
        assert.deepEqual(await manualExportParity(page),expectedRawSlot);
        assert.equal(script.requests,2);
        assert.equal((await workers())[1].responses,1);
        assert.equal((await stats(page)).portable.exports,priorExports+1);
        assert.equal((await stats(page)).runEpoch,epoch);
        assert.equal(await digest(page),original);
        assert.deepEqual(await protectedRecords(page),protectedBefore);
      }finally{script.release();}
      return{activations:100,repeatedExportSuppressed:true,selectedSameSlotAgain:true,staleExportWorkerTerminated:true,rawSlotCodeExact:true};
    },{watchWorker:true});

    await scenario('closing the menu cancels a raw-slot export independently of preview',async(page,context)=>{
      const fixture=await seed(page,{rawManual:true,largeDestination:true});await openPortable(page);
      const original=await digest(page),protectedBefore=await protectedRecords(page),epoch=(await stats(page)).runEpoch;
      const script=await holdFirstWorkerScript(context,exportWorkerPath);
      try{
        await page.locator('#portable-source').selectOption('0');
        await page.getByRole('button',{name:'Create save code',exact:true}).click();
        await script.waitForRequest();
        await previewCode(page,fixture.otherCode);
        assert.equal(await page.evaluate(()=>window.__portableWorkerLifecycle[0]?.responses),1);
        assert.deepEqual(await page.evaluate(()=>window.__portableExportWorkerLifecycle),[{responses:0,terminations:0}]);
        assert.equal(await page.locator('#portable-code').inputValue(),'');

        await page.keyboard.press('Escape');
        await waitForAsync(page,()=>!document.querySelector('#menu').open&&window.__portableExportWorkerLifecycle[0]?.terminations===1);
        await page.locator('#menu-button').click();
        await openPortable(page);
        const status=await page.locator('#portable-status').textContent();
        script.release();await script.finished;await frame(page);
        assert.equal(await page.locator('#portable-status').textContent(),status);
        assert.equal(await page.locator('#portable-code').inputValue(),'');
        assert.equal(await page.locator('#portable-preview').textContent(),'');
        assert.deepEqual(await page.evaluate(()=>window.__portableExportWorkerLifecycle),[{responses:0,terminations:1}]);

        await createSaveCode(page,'0');
        assert.deepEqual(await manualExportParity(page),expectedRawSlot);
        assert.equal(script.requests,2);
        assert.equal((await stats(page)).runEpoch,epoch);
        assert.equal(await digest(page),original);
        assert.deepEqual(await protectedRecords(page),protectedBefore);
      }finally{script.release();}
      return{previewCompletedDuringExport:true,menuCloseTerminatedExport:true,reopenedExportUntouched:true,retriedExportCodeExact:true};
    },{watchWorker:true});

    await scenario('raw-slot export falls back with the exact code and still rejects damaged saves',async(page,context)=>{
      await seed(page,{rawManual:true,corruptManual:true});await openPortable(page);
      const original=await digest(page),protectedBefore=await protectedRecords(page),epoch=(await stats(page)).runEpoch;
      let failures=0;
      await context.route('**'+exportWorkerPath,route=>{failures++;return route.abort('failed');});
      await createSaveCode(page,'0');
      assert.ok(failures>0,'the real export worker must fail before fallback');
      assert.deepEqual(await manualExportParity(page),expectedRawSlot);

      const priorFailures=failures;
      await page.locator('#portable-source').selectOption('1');
      await page.getByRole('button',{name:'Create save code',exact:true}).click();
      const status=page.locator('#portable-status.error');
      await status.waitFor();
      assert.equal(await status.textContent(),'This slot is empty or cannot be restored. Your original saves are unchanged.');
      assert.equal(await page.locator('#portable-code').inputValue(),'');
      assert.ok(failures>priorFailures,'the damaged raw transport is rejected during fallback');
      assert.equal((await stats(page)).runEpoch,epoch);
      assert.equal(await digest(page),original);
      assert.deepEqual(await protectedRecords(page),protectedBefore);
      return{exportWorkerScriptFailures:failures,fallbackRawCodeExact:true,damagedSlotErrorPreserved:true,damagedSlotUntouched:true};
    });

    await scenario('damaged future oversized and unsafe codes preserve every existing checkpoint',async page=>{
      await seed(page);await openPortable(page);const code=await exportCode(page),before=await digest(page),protectedBefore=await protectedRecords(page),epoch=(await stats(page)).runEpoch;
      const envelope=JSON.parse(code),badChecksum=JSON.stringify({...envelope,checksum:envelope.checksum==='00000000'?'11111111':'00000000'}),future=JSON.stringify({...envelope,version:99});
      const malformed=[badChecksum,future,'['.repeat(66)+'0'+']'.repeat(66),'{"format":"slimewar-checkpoint","version":1,"payload":"{}","checksum":"00000000","__proto__":{}}'];
      for(const invalid of malformed){await page.locator('#portable-input').fill(invalid);await page.getByRole('button',{name:'Preview save code',exact:true}).click();await page.locator('#portable-status.error').waitFor();assert.equal(await page.getByRole('button',{name:'Load this checkpoint',exact:true}).count(),0);}
      await page.evaluate(async()=>{const limit=(await import('./src/portable.js')).MAX_PORTABLE_SAVE_BYTES,input=document.querySelector('#portable-input');input.value=' '.repeat(limit+1);input.dispatchEvent(new Event('input',{bubbles:true}));});await page.getByRole('button',{name:'Preview save code',exact:true}).click();await page.locator('#portable-status.error').waitFor();assert.match(await page.locator('#portable-status').textContent(),/8 MiB|limit/i);assert.equal(await page.getByRole('button',{name:'Load this checkpoint',exact:true}).count(),0);
      await page.getByRole('button',{name:'Clear pasted code',exact:true}).click();assert.equal(await page.locator('#portable-input').inputValue(),'');assert.equal(await digest(page),before);assert.equal((await stats(page)).runEpoch,epoch);assert.deepEqual(await protectedRecords(page),protectedBefore);
      return{refusedInputs:5,checksum:true,futureVersion:99,complexity:true,unsafeKey:true,oversize:true,mutations:0};
    });

    await scenario('edited and detached preview confirmations cannot replace a newer run',async page=>{
      const fixture=await seed(page);await openPortable(page);const code=await exportCode(page),before=await digest(page),epoch=(await stats(page)).runEpoch;
      await previewCode(page,code);await page.locator('#portable-input').evaluate((input,value)=>{input.value=value;},fixture.otherCode);await page.getByRole('button',{name:'Load this checkpoint',exact:true}).click();assert.match(await page.locator('#portable-status').textContent(),/changed.*preview|preview.*again/i);assert.equal(await digest(page),before);assert.equal((await stats(page)).runEpoch,epoch);
      await previewCode(page,code);await page.evaluate(()=>{window.__detachedPortableLoad=document.querySelector('#portable-preview button');});await page.locator('#menu-back').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();await idle(page);const newer=await stats(page);assert.equal(newer.level,3);assert.equal(newer.runEpoch,epoch+1);
      await page.evaluate(()=>window.__detachedPortableLoad.click());await frame(page);await idle(page);assert.equal((await stats(page)).runEpoch,newer.runEpoch);assert.equal((await stats(page)).level,3);assert.equal((await saved(page)).level,3);
      return{programmaticEditRevalidated:true,detachedLoadIgnored:true,newerLevel:3};
    });

    await scenario('rapid export preview and load activations each accept one operation',async page=>{
      await seed(page);await openPortable(page);const before=await stats(page),protectedBefore=await protectedRecords(page);
      await page.getByRole('button',{name:'Create save code',exact:true}).evaluate(button=>{for(let index=0;index<100;index++)button.click();});await waitForAsync(page,async()=>!!document.querySelector('#portable-code').value);const code=await page.locator('#portable-code').inputValue();assert.equal((await stats(page)).portable.exports,before.portable.exports+1);
      await page.locator('#portable-input').fill(code);await page.getByRole('button',{name:'Preview save code',exact:true}).evaluate(button=>{for(let index=0;index<100;index++)button.click();});await page.getByRole('button',{name:'Load this checkpoint',exact:true}).waitFor();assert.equal((await stats(page)).portable.inspections,before.portable.inspections+1);
      await page.getByRole('button',{name:'Load this checkpoint',exact:true}).evaluate(button=>{for(let index=0;index<100;index++)button.click();});await frame(page);await idle(page);const after=await stats(page);assert.equal(after.portable.loads,before.portable.loads+1);assert.equal(after.runEpoch,before.runEpoch+1);assert.equal(after.paused,true);assert.deepEqual(await protectedRecords(page),protectedBefore);
      return{activationsPerAction:100,exports:1,inspections:1,loads:1,adoptions:1};
    });

    await scenario('one delayed preview survives repeated activation and cancels on edits back to the same code',async(page,context)=>{
      const fixture=await seed(page,{largeDestination:true});await openPortable(page);
      assert.ok(fixture.otherCode.length>workerThreshold,'fixture must use the preview worker');
      const before=await stats(page),protectedBefore=await protectedRecords(page),original=await digest(page);
      const script=await holdFirstWorkerScript(context);
      const input=page.locator('#portable-input');
      const button=page.getByRole('button',{name:'Preview save code',exact:true});
      const load=page.getByRole('button',{name:'Load this checkpoint',exact:true});
      const workers=()=>page.evaluate(()=>window.__portableWorkerLifecycle);
      try{
        await input.fill(fixture.otherCode);
        await button.evaluate(control=>{for(let index=0;index<100;index++)control.click();});
        await script.waitForRequest();
        assert.equal(await page.locator('#portable-status').textContent(),'Validating save code…');
        assert.equal(await button.isDisabled(),true);
        assert.equal(await load.count(),0);
        assert.equal(script.requests,1);
        assert.equal((await stats(page)).portable.inspections,before.portable.inspections+1);
        assert.deepEqual(await workers(),[{responses:0,terminations:0}]);

        await input.fill('edited code');
        await input.fill(fixture.otherCode);
        await waitForAsync(page,()=>window.__portableWorkerLifecycle[0]?.terminations===1);
        script.release();await script.finished;await frame(page);
        assert.deepEqual(await workers(),[{responses:0,terminations:1}]);
        assert.equal(await load.count(),0);
        assert.match(await page.locator('#portable-status').textContent(),/changed.*preview/i);

        await previewCode(page,fixture.otherCode);
        assert.match(await page.locator('#portable-preview').textContent(),/Level 9/);
        assert.equal(script.requests,2);
        assert.equal((await workers())[1].responses,1);
        assert.equal((await stats(page)).portable.inspections,before.portable.inspections+2);
        assert.equal((await stats(page)).runEpoch,before.runEpoch);
        assert.equal(await digest(page),original);
        assert.deepEqual(await protectedRecords(page),protectedBefore);
      }finally{script.release();}
      return{activations:100,repeatedPreviewSuppressed:true,editedBackToSameCode:true,staleWorkerTerminated:true,freshWorkerReturned:true,previewIsReadOnly:true};
    },{watchWorker:true});

    await scenario('leaving the menu cancels a pending preview before a new visit',async(page,context)=>{
      const fixture=await seed(page,{largeDestination:true});await openPortable(page);
      assert.ok(fixture.otherCode.length>workerThreshold,'fixture must use the preview worker');
      const before=await stats(page),protectedBefore=await protectedRecords(page),original=await digest(page);
      const script=await holdFirstWorkerScript(context);
      try{
        await page.locator('#portable-input').fill(fixture.otherCode);
        await page.getByRole('button',{name:'Preview save code',exact:true}).click();
        await script.waitForRequest();
        assert.equal(await page.locator('#portable-status').textContent(),'Validating save code…');
        await page.locator('#menu-back').click();
        await waitForAsync(page,()=>window.__portableWorkerLifecycle[0]?.terminations===1);

        await openPortable(page);
        assert.equal(await page.locator('#portable-input').inputValue(),'');
        const status=await page.locator('#portable-status').textContent();
        script.release();await script.finished;await frame(page);
        assert.equal(await page.locator('#portable-status').textContent(),status);
        assert.equal(await page.locator('#portable-preview').textContent(),'');
        assert.deepEqual(await page.evaluate(()=>window.__portableWorkerLifecycle),[{responses:0,terminations:1}]);

        await previewCode(page,fixture.otherCode);
        assert.match(await page.locator('#portable-preview').textContent(),/Level 9/);
        assert.equal(script.requests,2);
        assert.equal((await stats(page)).runEpoch,before.runEpoch);
        assert.equal(await digest(page),original);
        assert.deepEqual(await protectedRecords(page),protectedBefore);
      }finally{script.release();}
      return{menuDepartureTerminatedWorker:true,reopenedViewUntouched:true,newVisitPreviewed:true,runUnchanged:true};
    },{watchWorker:true});

    await scenario('a worker load failure falls back to the same read-only preview and checksum error',async(page,context)=>{
      const fixture=await seed(page,{largeDestination:true});await openPortable(page);
      assert.ok(fixture.otherCode.length>workerThreshold,'fixture must use the preview worker');
      const before=await stats(page),protectedBefore=await protectedRecords(page),original=await digest(page);
      let failures=0;
      await context.route(workerRoute,route=>{failures++;return route.abort('failed');});
      await previewCode(page,fixture.otherCode);
      assert.ok(failures>0,'a real worker script request must fail before fallback');
      assert.match(await page.locator('#portable-preview').textContent(),/Level 9/);

      const damaged=JSON.parse(fixture.otherCode);
      damaged.checksum=damaged.checksum==='00000000'?'11111111':'00000000';
      await page.locator('#portable-input').fill(JSON.stringify(damaged));
      await page.getByRole('button',{name:'Preview save code',exact:true}).click();
      await page.locator('#portable-status.error').waitFor();
      assert.match(await page.locator('#portable-status').textContent(),/checksum does not match/i);
      assert.equal(await page.getByRole('button',{name:'Load this checkpoint',exact:true}).count(),0);
      assert.equal((await stats(page)).portable.inspections,before.portable.inspections+2);
      assert.equal((await stats(page)).runEpoch,before.runEpoch);
      assert.equal(await digest(page),original);
      assert.deepEqual(await protectedRecords(page),protectedBefore);
      return{workerScriptFailures:failures,fallbackPreviewReadOnly:true,originalChecksumError:true,runUnchanged:true};
    });

    await scenario('clipboard refusal falls back to keyboard-selectable read-only save text',async page=>{
      await seed(page);await openPortable(page);const before=await digest(page),code=await exportCode(page),paused=(await stats(page)).paused;
      assert.equal(await page.locator('#portable-status').getAttribute('aria-live'),'off','stored announcement preference applies to portable status');await page.getByRole('button',{name:'Copy save code',exact:true}).focus();await page.keyboard.press('Space');await frame(page);
      assert.match(await page.locator('#portable-status').textContent(),/selected.*Copy command/i);assert.ok(await page.locator('#portable-code').evaluate(field=>field.readOnly&&field.selectionStart===0&&field.selectionEnd===field.value.length),'the full code remains keyboard-selectable');assert.equal(await page.locator('#portable-code').inputValue(),code);assert.equal((await stats(page)).paused,paused);assert.equal(await digest(page),before);
      return{clipboardFailureHandled:true,entireReadOnlyCodeSelected:true,nativeSpaceDoesNotTogglePause:true,announcementsOptOut:true};
    },{noClipboard:true,viewport:{width:390,height:844}});

    await scenario('portable loading cannot discard an eligible result awaiting durable saving',async page=>{
      const fixture=await seed(page,{terminal:true,rich:false});await waitForAsync(page,async()=>(await import('./src/main.js')).getRuntimeStats().completion.status==='failed');const before=await digest(page),protectedBefore=await protectedRecords(page),epoch=(await stats(page)).runEpoch;
      await openPortable(page);const terminalCode=await exportCode(page),summary=(await codeDigest(page,terminalCode)).summary;assert.equal(summary.phase,'lost');assert.equal(summary.mode,'expedition');await previewCode(page,fixture.otherCode);await page.getByRole('button',{name:'Load this checkpoint',exact:true}).click();await page.getByRole('heading',{name:'Expedition result',exact:true}).waitFor();await idle(page);
      const current=await stats(page);assert.equal(current.runEpoch,epoch);assert.equal(current.mode,'expedition');assert.equal(current.completion.status,'failed');assert.equal(current.portable.loads,0);assert.equal(await digest(page),before);assert.deepEqual(await protectedRecords(page),protectedBefore);assert.equal((await saved(page)).phase,'lost');
      return{pendingEligibleResultRetained:true,terminalCodeExportable:true,importedLoads:0,originalJournalPreserved:true};
    });

    await scenario('bundled portable expeditions restore offline with slots settings and rules intact',async(page,context)=>{
      const fixture=await seed(page,{offline:true,expedition:'hold-first-meadow',largeCurrent:true,rawManual:true});await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();return ['/src/portable.js','/src/portable-preview-worker.js','/src/portable-export-worker.js'].every(path=>urls.some(url=>url.endsWith(path)));});
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);await openPortable(page);const protectedBefore=await protectedRecords(page),original=await digest(page);
      await createSaveCode(page,'0');
      assert.equal(await page.evaluate(()=>window.__portableExportWorkerLifecycle[0]?.responses),1,'cached worker builds the offline export');
      assert.deepEqual(await manualExportParity(page),expectedRawSlot);
      const code=await exportCode(page);
      assert.ok(code.length>workerThreshold,'offline code must use the cached preview worker');
      await page.locator('#menu-back').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();await idle(page);assert.equal((await stats(page)).mode,'campaign');await openPortable(page);await previewCode(page,code);
      assert.equal(await page.evaluate(()=>window.__portableWorkerLifecycle[0]?.responses),1,'cached worker validates the offline preview');
      await page.locator('#portable-preview').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'offline-portable-preview-390x844.png'),fullPage:true});await page.getByRole('button',{name:'Load this checkpoint',exact:true}).click();await idle(page);assert.equal((await stats(page)).paused,true);assert.equal(await digest(page),original);
      await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);const restored=await saved(page);assert.equal(restored.mode,'expedition');assert.equal(restored.seed,fixture.seed);assert.deepEqual(restored.expedition,fixture.expedition);assert.deepEqual(restored.objective,fixture.objective);assert.equal((await stats(page)).paused,true);assert.deepEqual(await protectedRecords(page),protectedBefore);assert.equal((await saved(page,0)).level,42);
      return{offline:true,cachedPreviewWorker:true,cachedExportWorker:true,expedition:'hold-first-meadow',loadoutPreserved:true,objectivePreserved:true,manualSlot:1,reloadPaused:true};
    },{offline:true,watchWorker:true,viewport:{width:390,height:844}});

    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),results},null,2)+'\n');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
