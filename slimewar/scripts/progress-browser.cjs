/** Campaign-history integrity through actual Chromium/IndexedDB and game UI.
 * Test-only IDB faults and transport acknowledgment gates do not substitute
 * progress descriptors or expose a mutable production game API.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(process.env.SLIMEWAR_ROOT || path.join(__dirname, '..'));
const output = path.resolve(process.env.PROGRESS_BROWSER_OUTPUT || path.join(root, 'release', 'progress-browser'));
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
const wrapper = [
  'export { actualOpenSaveStore as __testOpenSaveStore };',
  'export async function openSaveStore(options) {',
  ' const target = await actualOpenSaveStore(options);',
  ' return new Proxy(target, {get(store,key) {',
  '  const io = globalThis.__progressIo;',
  '  if (!io) return Reflect.get(store,key);',
  '  if (key === "readCampaignProgress") return async () => {',
  '   io.readCalls++;io.readActive++;io.readPeak=Math.max(io.readPeak,io.readActive);',
  '   try {const result=await store.readCampaignProgress();',
  '    if(io.holdReadAck)await new Promise(resolve=>{io.releaseRead=()=>{io.holdReadAck=false;resolve();};});',
  '    return result;',
  '   } finally {io.readActive--;}',
  '  };',
  '  if (key === "completeCampaignLevel") return async level => {',
  '   io.mergeCalls++;io.mergeActive++;io.mergePeak=Math.max(io.mergePeak,io.mergeActive);',
  '   try {',
  '    if(io.holdMergeBefore)await new Promise(resolve=>{io.releaseMergeBefore=()=>{io.holdMergeBefore=false;resolve();};});',
  '    const result=await store.completeCampaignLevel(level);',
  '    if(io.holdMergeAck)await new Promise(resolve=>{io.releaseMergeAck=()=>{io.holdMergeAck=false;resolve();};});',
  '    return result;',
  '   } finally {io.mergeActive--;}',
  '  };',
  '  if (key === "clearAuto") return async () => {',
  '   io.clearCalls++;io.clearActive++;',
  '   try {const result=await store.clearAuto();',
  '    if(io.holdClearAck)await new Promise(resolve=>{io.releaseClear=()=>{io.holdClearAck=false;resolve();};});',
  '    return result;',
  '   } finally {io.clearActive--;}',
  '  };',
  '  return Reflect.get(store,key);',
  ' }});',
  '}',
].join('\n');

async function run() {
  const server=http.createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      if(pathname==='/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Campaign progress fixture</title>');
      const bundled=pathname.startsWith('/bundled/'),base=bundled?path.join(root,'release','site'):root;
      const relative=bundled?pathname.slice('/bundled'.length):pathname;
      const filename=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
      if(!filename.startsWith(base+path.sep))return response.writeHead(403).end();
      response.setHeader('Content-Type',mime[path.extname(filename)]||'application/octet-stream');response.setHeader('Cache-Control','no-store');response.end(await fs.readFile(filename));
    }catch{response.writeHead(404).end();}
  });
  let browser;const results=[];
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const origin='http://127.0.0.1:'+server.address().port;await fs.mkdir(output,{recursive:true});
    const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const stats=page=>page.evaluate(async()=>(await import('./src/main.js')).getRuntimeStats());
    const idle=page=>waitForAsync(page,async()=>{
      const r=(await import('./src/main.js')).getRuntimeStats();
      return ['autosave','preferences','slotLoads'].every(key=>!r[key]?.pending&&!r[key]?.inFlight&&!r[key]?.queuedResets)
        && !r.campaignHistory?.reads?.pending&&!r.campaignHistory?.reads?.inFlight;
    });
    async function mainMenu(page) {
      if(!await page.locator('#menu').evaluate(element=>element.open))await page.locator('#menu-button').click();
      else if(!await page.getByRole('button',{name:'Main campaign',exact:true}).count()){
        const main=page.locator('#menu-content').getByRole('button',{name:'Main menu',exact:true});
        if(await main.count())await main.click();else await page.locator('#menu-back').click();
      }
      await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();await frame(page);
    }
    async function menu(page,name){await mainMenu(page);await page.locator('#menu-content').getByRole('button',{name,exact:true}).click();await frame(page);}
    async function refresh(page){await page.locator('#campaign-history-refresh').click();await frame(page);await idle(page);}
    async function known(page,completed){
      await page.evaluate(value=>{document.documentElement.dataset.expectedCampaignHistory=JSON.stringify(value);},completed);
      await waitForAsync(page,async()=>{
        const h=(await import('./src/main.js')).getRuntimeStats().campaignHistory;
        return h?.available&&JSON.stringify(h.completed)===document.documentElement.dataset.expectedCampaignHistory;
      });
      const h=(await stats(page)).campaignHistory;assert.deepEqual(h.completed,completed);assert.equal(h.available,true);return h;
    }
    const rawRecord=(page,key)=>page.evaluate(async key=>{
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('slimewar-rebuild-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      try{return await new Promise((resolve,reject)=>{
        const tx=db.transaction('records','readonly'),store=tx.objectStore('records');
        const request=window.__progressNativeGet?window.__progressNativeGet.call(store,key):store.get(key);let value;
        request.onsuccess=()=>{value=request.result?.value??null;};tx.oncomplete=()=>resolve(JSON.stringify(value));tx.onerror=()=>reject(tx.error);
      });}finally{db.close();}
    },key);
    const profile=page=>page.evaluate(async()=>{
      const m=await import('./src/storage.js'),s=await(m.__testOpenSaveStore||m.openSaveStore)();
      try{return{settings:await s.readSettings(),other:await s.loadSlot(9),records:await s.readExpeditionRecords()};}finally{await s.close();}
    });
    const automatic=page=>page.evaluate(async()=>{
      const m=await import('./src/storage.js'),s=await(m.__testOpenSaveStore||m.openSaveStore)();
      try{return await s.loadAuto();}finally{await s.close();}
    });
    async function seed(page,config={}) {
      await idle(page);await page.goto(origin+'/fixture-seed.html');
      await page.evaluate(async config=>{
        const game=await import('/src/engine.js'),water=await import('/src/flood.js'),m=await import('/src/storage.js');
        const current=game.createLevel(4,'campaign',0),victory=game.createLevel(4,'campaign',0);
        current.session={speed:1,paused:true};victory.phase='won';victory.winReason='source';victory.flood.hp=0;
        const source=victory.tiles[victory.flood.y*victory.width+victory.flood.x];source.slime=0;water.clearFloodDepth(victory,source);
        victory.elapsed=12.5;victory.wave=1;victory.coins=777.25;victory.core.hp=800;victory.session={speed:1,paused:true};victory.events=[];
        if(!game.validateState(current)||!game.validateState(victory))throw Error('Invalid campaign-progress fixture');
        const store=await(m.__testOpenSaveStore||m.openSaveStore)();
        try{
          for(let index=0;index<10;index++)await store.deleteSlot(index);
          await store.writeSettings({quality:360,audio:false,volume:27,announcements:false,highContrast:true,planBuild:true});
          await store.writeProgress({completed:config.completed||[1,2,3],memo:{source:'retained campaign metadata'}});
          await store.saveSlot(0,victory);await store.saveSlot(9,game.createLevel(9,'campaign',123));await store.saveAuto(current);
        }finally{await store.close();}
        if(Object.hasOwn(config,'rawProgress')){
          const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('slimewar-rebuild-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
          try{await new Promise((resolve,reject)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put({key:'progress',value:config.rawProgress});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}finally{db.close();}
        }
        localStorage.removeItem('slimewar-emergency');
        localStorage.setItem('progress-browser-config',JSON.stringify({readRemaining:config.failStartupRead?1:0}));
      },config);
      await page.goto(origin+(config.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.locator('#menu-button').waitFor();await frame(page);await idle(page);
      assert.equal((await stats(page)).level,4);assert.equal((await stats(page)).paused,true);
    }
    async function completion(page,status){
      await page.evaluate(value=>{document.documentElement.dataset.expectedCampaignCompletion=value;},status);
      await waitForAsync(page,async()=>{
        const r=(await import('./src/main.js')).getRuntimeStats();
        return r.phase==='won'&&r.completion.status===document.documentElement.dataset.expectedCampaignCompletion&&!!document.querySelector('#battle-debrief');
      });
      assert.equal((await stats(page)).completion.status,status);
    }
    async function loadSlot(page,index=0){
      await menu(page,'Save & load · 10 slots');
      const row=page.locator('.save-list article[data-slot-index="'+index+'"]');await row.getByRole('button',{name:'Load',exact:true}).click();
      await page.getByRole('heading',{name:'Load slot '+(index+1)+'?',exact:true}).waitFor();await page.getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);
    }
    async function win(page,status='saved'){await loadSlot(page,0);await completion(page,status);}
    async function scenario(name,action,options={}){
      const viewport=options.viewport||{width:1280,height:900};
      const context=await browser.newContext({viewport,hasTouch:viewport.width<500,serviceWorkers:options.offline?'allow':'block'});
      const errors=[];let page;
      try{
        await context.addInitScript(()=>{
          window.__progressUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__progressUnhandled.push(String(event.reason)));
          const config=JSON.parse(localStorage.getItem('progress-browser-config')||'{}');
          window.__progressFault={readRemaining:config.readRemaining||0,writeRemaining:0,readsFailed:0,writesFailed:0,progressPuts:0};
          window.__progressIo={readCalls:0,readActive:0,readPeak:0,mergeCalls:0,mergeActive:0,mergePeak:0,clearCalls:0,clearActive:0,holdReadAck:false,holdMergeBefore:false,holdMergeAck:false,holdClearAck:false};
          const get=IDBObjectStore.prototype.get,put=IDBObjectStore.prototype.put;window.__progressNativeGet=get;
          IDBObjectStore.prototype.get=function(key){const f=window.__progressFault;if(this.name==='records'&&key==='progress'&&f.readRemaining>0){f.readRemaining--;f.readsFailed++;throw new DOMException('Injected campaign history read failure','UnknownError');}return get.call(this,key);};
          IDBObjectStore.prototype.put=function(value,...args){const f=window.__progressFault;if(this.name==='records'&&value?.key==='progress'){f.progressPuts++;if(f.writeRemaining>0){f.writeRemaining--;f.writesFailed++;throw new DOMException('Injected campaign history quota failure','QuotaExceededError');}}return put.call(this,value,...args);};
        });
        if(options.io)await context.route('**/src/storage.js',async route=>{
          const source=await fs.readFile(path.join(root,'src/storage.js'),'utf8');assert.ok(source.includes('export async function openSaveStore('));
          await route.fulfill({status:200,contentType:'text/javascript',body:source.replace('export async function openSaveStore(','async function actualOpenSaveStore(')+wrapper});
        });
        page=await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page,context);
        assert.deepEqual(errors,[],'no uncaught browser errors');assert.deepEqual(await page.evaluate(()=>window.__progressUnhandled),[],'no unhandled browser operations');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log('PASS '+name);
      }catch(error){console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({runtime:(await import('./src/main.js')).getRuntimeStats(),menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent,io:window.__progressIo,fault:window.__progressFault})).catch(()=>null),null,2));throw error;}
      finally{await context.close();}
    }

    await scenario('a real failed startup history read stays unknown and retry restores legitimate campaign availability',async page=>{
      await seed(page,{failStartupRead:true});const before=await rawRecord(page,'progress'),protectedBefore=await profile(page),epoch=(await stats(page)).runEpoch;
      await mainMenu(page);const history=(await stats(page)).campaignHistory;
      assert.equal(history.available,false);assert.equal(history.status,'unavailable');assert.equal(history.completed,null);
      assert.equal(await page.locator('#main-campaign').isDisabled(),true);
      assert.match(await page.locator('#campaign-history-status').textContent(),/unavailable|could not|unknown|read/i);
      assert.doesNotMatch(await page.locator('#menu-content').textContent(),/\b0\s*\/\s*100/);
      assert.equal(await page.getByRole('button',{name:'Continue current level',exact:true}).isDisabled(),false);
      for(const label of['Tutorial','Expeditions','Save & load · 10 slots'])assert.equal(await page.getByRole('button',{name:label,exact:true}).isDisabled(),false);
      await page.locator('#campaign-history-status').scrollIntoViewIfNeeded();await frame(page);
      await page.screenshot({path:path.join(output,'mobile-campaign-history-unavailable-390x844.png'),fullPage:true});
      await menu(page,'Replay completed levels');assert.equal(await page.locator('#menu-content').getByRole('button',{name:/^Level \d{3}$/}).count(),100);
      assert.equal(await page.locator('#menu-content').getByRole('button',{name:/^Level \d{3}$/}).evaluateAll(buttons=>buttons.every(button=>button.disabled)),true);
      await menu(page,'Campaign atlas');await page.getByRole('button',{name:'Briefing for level 4',exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'Start level 4',exact:true}).isDisabled(),true);
      await mainMenu(page);await refresh(page);await known(page,[1,2,3]);assert.equal(await page.locator('#main-campaign').isDisabled(),false);
      assert.equal(await rawRecord(page,'progress'),before);assert.deepEqual(await profile(page),protectedBefore);assert.equal((await stats(page)).runEpoch,epoch);
      assert.equal(await page.evaluate(()=>window.__progressFault.readsFailed),1);
      // A later failed refresh retains a cache internally. That cache must not
      // authorize replay continuation when a lost replay is loaded explicitly.
      await page.evaluate(()=>{window.__progressFault.readRemaining=1;});await refresh(page);assert.equal((await stats(page)).campaignHistory.available,false);
      await page.evaluate(async()=>{const m=await import('./src/storage.js'),game=await import('./src/engine.js'),s=await(m.__testOpenSaveStore||m.openSaveStore)();try{const lost=game.createLevel(1,'replay',0);lost.phase='lost';lost.core.hp=0;lost.lossReason='The home base fell.';if(!game.validateState(lost))throw Error('Invalid lost-replay fixture');await s.saveSlot(1,lost);}finally{await s.close();}});
      await loadSlot(page,1);await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.phase==='lost'&&r.mode==='replay'&&!!document.querySelector('#battle-debrief');});
      assert.equal((await stats(page)).campaignHistory.available,false);assert.equal(await page.locator('#result-replay-next').count(),0);assert.equal(await page.locator('#result-continue-campaign').count(),0);assert.equal(await rawRecord(page,'progress'),before);
      return{realStartupReadFailure:true,unknownCount:true,historyLaunchesBlocked:true,currentRunAndIndependentModesAvailable:true,previewsAvailable:true,retryRestores:[1,2,3],originalRecordPreserved:true,cachedHistoryCannotAuthorizeLostReplay:true};
    },{viewport:{width:390,height:844}});

    await scenario('a victory after the failed startup read merges stored earlier levels and adopts authoritative progress',async page=>{
      await seed(page,{failStartupRead:true});const originalManual=await rawRecord(page,'slot:0'),protectedBefore=await profile(page);
      assert.equal((await stats(page)).campaignHistory.available,false);await win(page);await known(page,[1,2,3,4]);
      const stored=JSON.parse(await rawRecord(page,'progress'));assert.deepEqual(stored,{completed:[1,2,3,4],memo:{source:'retained campaign metadata'}});
      assert.match(await page.locator('#result-next-level').textContent(),/005/);assert.equal(await page.locator('#result-continue-campaign').count(),1);
      assert.equal(await rawRecord(page,'slot:0'),originalManual);assert.deepEqual(await profile(page),protectedBefore);
      return{readFailureDidNotErase:[1,2,3],newCompletion:4,nextCampaignLevel:5,metadataRetained:true,manualAndProfilePreserved:true};
    });

    await scenario('independent real IndexedDB completion merges retain both winners and duplicate acknowledgments are copied',async page=>{
      await seed(page);const protectedBefore=await profile(page);
      const result=await page.evaluate(async()=>{
        const m=await import('./src/storage.js'),open=m.__testOpenSaveStore||m.openSaveStore,a=await open(),b=await open();
        try{
          const results=await Promise.all([a.completeCampaignLevel(4),b.completeCampaignLevel(5)]),before=await a.readProgress();
          const original=JSON.stringify(before),putsBefore=window.__progressFault.progressPuts,duplicate=await b.completeCampaignLevel(5),putsAfter=window.__progressFault.progressPuts;
          results[0].progress.completed.push(99);duplicate.progress.completed.push(98);
          const after=await a.readProgress();return{backend:a.backend,acks:results.map((r,index)=>({ok:r.ok,durable:r.durable,atomic:r.atomic,ownLevel:index+4,completed:r.progress.completed.filter(n=>n!==99)})),stored:after,duplicateChanged:duplicate.changed,duplicateWrites:putsAfter-putsBefore,originalEqualsAfter:original===JSON.stringify(after)};
        }finally{await a.close();await b.close();}
      });
      assert.equal(result.backend,'indexedDB');assert.deepEqual(result.stored,{completed:[1,2,3,4,5],memo:{source:'retained campaign metadata'}});
      for(const ack of result.acks){assert.equal(ack.ok,true);assert.equal(ack.durable,true);assert.equal(ack.atomic,true);assert.ok(ack.completed.includes(ack.ownLevel));for(const n of[1,2,3])assert.ok(ack.completed.includes(n));}
      assert.equal(result.duplicateChanged,false);assert.equal(result.duplicateWrites,0);assert.equal(result.originalEqualsAfter,true);assert.deepEqual(await profile(page),protectedBefore);
      return{concurrentLevels:[4,5],retained:[1,2,3,4,5],atomic:true,duplicateWrites:0,copiedAcknowledgments:true,unknownMetadataRetained:true};
    });

    await scenario('corrupt and future history records stay untouched with a retained victory until explicit repair and retry',async page=>{
      const tested=[];
      for(const rawProgress of[{completed:[1,0,3],memo:'damaged'},{version:2,completed:[1,2,3],memo:'future'}]){
        await seed(page,{rawProgress});const original=await rawRecord(page,'progress'),originalManual=await rawRecord(page,'slot:0'),protectedBefore=await profile(page);
        await win(page,'failed');assert.equal(await rawRecord(page,'progress'),original);assert.equal((await automatic(page)).phase,'won');assert.equal((await stats(page)).campaignHistory.available,false);
        assert.equal(await page.locator('#result-continue-campaign').count(),0);assert.equal(await page.getByRole('button',{name:'Retry saving progress',exact:true}).count(),1);
        await page.evaluate(async()=>{const m=await import('./src/storage.js'),s=await(m.__testOpenSaveStore||m.openSaveStore)();try{await s.writeProgress({completed:[1,2,3],memo:{source:'explicit fixture repair'}});}finally{await s.close();}});
        await page.getByRole('button',{name:'Retry saving progress',exact:true}).click();await completion(page,'saved');await known(page,[1,2,3,4]);
        assert.deepEqual(JSON.parse(await rawRecord(page,'progress')),{completed:[1,2,3,4],memo:{source:'explicit fixture repair'}});
        assert.equal(await rawRecord(page,'slot:0'),originalManual);assert.deepEqual(await profile(page),protectedBefore);tested.push(rawProgress.version?'future':'corrupt');
      }
      return{tested,originalBytesPreservedBeforeExplicitRepair:true,wonJournalRetained:true,explicitRepairThenRetry:true,noAutomaticSalvage:true};
    },{io:true});

    await scenario('actual read and quota failures during completion preserve history and one deliberate retry commits the journal',async page=>{
      const tested=[];
      for(const kind of['read','quota']){
        await seed(page);const original=await rawRecord(page,'progress'),manual=await rawRecord(page,'slot:0'),protectedBefore=await profile(page);
        await page.evaluate(kind=>{if(kind==='read')window.__progressFault.readRemaining=1;else window.__progressFault.writeRemaining=1;},kind);
        await win(page,'failed');assert.equal(await rawRecord(page,'progress'),original);assert.equal((await automatic(page)).phase,'won');
        const fault=await page.evaluate(()=>({...window.__progressFault}));assert.equal(kind==='read'?fault.readsFailed:fault.writesFailed,1);
        await page.evaluate(()=>{window.__progressIo.holdMergeAck=true;});
        await page.getByRole('button',{name:'Retry saving progress',exact:true}).evaluate(button=>{for(let i=0;i<100;i++)button.click();});
        await waitForAsync(page,()=>typeof window.__progressIo.releaseMergeAck==='function');
        assert.equal((await stats(page)).completion.status,'saving');assert.equal((await automatic(page)).phase,'won');
        assert.deepEqual(await page.evaluate(()=>({calls:window.__progressIo.mergeCalls,peak:window.__progressIo.mergePeak})),{calls:2,peak:1});
        await page.evaluate(()=>window.__progressIo.releaseMergeAck());await completion(page,'saved');await known(page,[1,2,3,4]);await idle(page);
        assert.equal(await rawRecord(page,'slot:0'),manual);assert.deepEqual(await profile(page),protectedBefore);tested.push(kind);
      }
      return{tested,actualIdbFailures:true,priorHistoryAndJournalPreserved:true,retryActivations:100,mergeCallsPerFailureAndRetry:2,maxConcurrentMerges:1};
    },{io:true});

    await scenario('held history responses and rapid view changes cannot replace a newer authoritative completion',async page=>{
      await seed(page);await page.evaluate(()=>{window.__progressIo.holdMergeBefore=true;});await win(page,'saving');
      await waitForAsync(page,()=>typeof window.__progressIo.releaseMergeBefore==='function');await mainMenu(page);
      await page.evaluate(()=>{window.__progressIo.holdReadAck=true;});await page.locator('#campaign-history-refresh').click();
      await waitForAsync(page,()=>typeof window.__progressIo.releaseRead==='function');
      await page.evaluate(()=>{
        for(let i=0;i<100;i++){
          [...document.querySelectorAll('#menu-content button')].find(b=>b.textContent==='Campaign atlas').click();
          document.querySelector('#campaign-history-refresh').click();document.querySelector('#menu-back').click();
        }
        document.querySelector('#campaign-history-refresh').click();
      });
      const pending=(await stats(page)).campaignHistory.reads;assert.equal(pending.maxInFlight,1);assert.equal(pending.maxPending,1);assert.ok(pending.requests>=102);
      await page.evaluate(()=>window.__progressIo.releaseMergeBefore());await completion(page,'saved');await known(page,[1,2,3,4]);const revision=(await stats(page)).campaignHistory.revision;
      await page.evaluate(()=>window.__progressIo.releaseRead());await idle(page);assert.deepEqual((await stats(page)).campaignHistory.completed,[1,2,3,4]);assert.equal((await stats(page)).campaignHistory.revision,revision);
      assert.match(await page.locator('#result-next-level').textContent(),/005/);
      assert.equal(await page.evaluate(()=>window.__progressIo.readPeak),1);
      return{staleResponseIgnored:true,authoritativeHistory:[1,2,3,4],nextLevel:5,viewRefreshBursts:100,maxReadInFlight:1,maxReadPending:1};
    },{io:true});

    await scenario('visible refreshed history cannot release an unacknowledged victory or let old cleanup erase a new run',async page=>{
      await seed(page);const manual=await rawRecord(page,'slot:0'),protectedBefore=await profile(page);
      await page.evaluate(()=>{window.__progressIo.holdMergeAck=true;window.__progressIo.holdClearAck=true;});await win(page,'saving');
      await waitForAsync(page,()=>typeof window.__progressIo.releaseMergeAck==='function');const epoch=(await stats(page)).runEpoch;
      await mainMenu(page);await refresh(page);await known(page,[1,2,3,4]);assert.equal((await stats(page)).completion.status,'saving');assert.equal((await stats(page)).completion.pending,true);
      await page.locator('#main-campaign').click();await completion(page,'saving');assert.equal((await stats(page)).runEpoch,epoch);assert.equal(await page.locator('#result-continue-campaign').count(),0);
      await loadSlot(page,9);await completion(page,'saving');assert.equal((await stats(page)).runEpoch,epoch);assert.equal((await stats(page)).level,4);assert.equal((await automatic(page)).phase,'won');
      await page.evaluate(()=>window.__progressIo.releaseMergeAck());await completion(page,'saved');
      await waitForAsync(page,()=>typeof window.__progressIo.releaseClear==='function');
      await page.locator('#result-retry').evaluate(button=>{window.__oldProgressRetry=button;});await page.locator('#result-continue-campaign').click();
      await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.level===5&&r.phase==='build';});
      await page.evaluate(()=>{for(let i=0;i<100;i++)window.__oldProgressRetry.click();window.dispatchEvent(new Event('slimewar:native-pause'));});
      const emergencyBefore=await page.evaluate(async()=>{const record=JSON.parse(localStorage.getItem('slimewar-emergency'));return record?(await import('./src/storage.js')).decodeState(record.snapshot):null;});assert.equal(emergencyBefore.level,5);
      await page.evaluate(()=>window.__progressIo.releaseClear());await idle(page);const after=await stats(page),saved=await automatic(page);
      assert.equal(after.level,5);assert.equal(after.runEpoch,epoch+1);assert.equal(saved.level,5);assert.equal(saved.coins,100);assert.equal(saved.elapsed,0);
      assert.equal(await page.evaluate(async()=>{const r=JSON.parse(localStorage.getItem('slimewar-emergency'));return r?(await import('./src/storage.js')).decodeState(r.snapshot).level:null;}),5);
      assert.equal(await rawRecord(page,'slot:0'),manual);assert.deepEqual(await profile(page),protectedBefore);
      return{acknowledgmentGuard:true,refreshDoesNotPrematurelyComplete:true,manualLoadBlockedWhilePending:true,oldRetryActivationsIgnored:100,newLevel:5,oldCleanupFenced:true,newEmergencyRetained:true};
    },{io:true});

    await scenario('bundled offline history refresh and completion preserve profile and automatic resume',async(page,context)=>{
      await seed(page,{offline:true});const manual=await rawRecord(page,'slot:0'),protectedBefore=await profile(page);
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(r=>r.url)))).flat();return !!navigator.serviceWorker.controller&&urls.some(url=>url.endsWith('/src/storage.js'));});
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await page.locator('#menu-button').waitFor();await frame(page);await idle(page);
      assert.equal((await stats(page)).level,4);assert.equal((await stats(page)).paused,true);await known(page,[1,2,3]);await win(page);await known(page,[1,2,3,4]);
      await mainMenu(page);await refresh(page);await known(page,[1,2,3,4]);await page.locator('#main-campaign').click();
      await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.level===5&&r.phase==='build';});
      await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-pause')));await idle(page);await page.reload({waitUntil:'domcontentloaded'});await page.locator('#menu-button').waitFor();await frame(page);await idle(page);
      assert.equal((await stats(page)).level,5);assert.equal((await stats(page)).paused,true);await known(page,[1,2,3,4]);assert.equal((await automatic(page)).level,5);
      assert.equal(await rawRecord(page,'slot:0'),manual);assert.deepEqual(await profile(page),protectedBefore);
      return{offline:true,history:[1,2,3,4],nextCampaignLevel:5,automaticResumePaused:true,manualAndProfilePreserved:true};
    },{offline:true,viewport:{width:390,height:844}});

    assert.equal(results.length,8);await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),root,results},null,2)+'\n');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
