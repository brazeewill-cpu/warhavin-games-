/** Demand-driven Canvas acceptance in real Chromium, using real IndexedDB.
 * Test-only source instrumentation counts completed renderer draws, frame
 * pumps and HUD coverage scans. It never exposes or modifies mutable game state.
 * RENDER_BASELINE=1 measures the same 180 delivered frames against any checkout
 * selected by SLIMEWAR_ROOT; it does not apply the new idle expectations.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(process.env.SLIMEWAR_ROOT || path.join(__dirname, '..'));
const output = path.resolve(process.env.IDLE_BROWSER_OUTPUT || path.join(__dirname, '..', 'release', 'idle-browser'));
const baseline = process.env.RENDER_BASELINE === '1';
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
const first = {x:20,y:20}, terraform = {x:21,y:20}, empty = {x:24,y:20};
const autosaveWrapper = `
export async function openSaveStore(options) {
  const target=await openIdleSaveStore(options);
  return new Proxy(target,{get(store,key){
    const io=window.__idleAutosave;
    if(key==='hasAutoReceipt'&&io.armed)return async receipt=>{
      try{return await store.hasAutoReceipt(receipt);}finally{io.checks++;}
    };
    if(key!=='saveAuto'||!io.armed)return Reflect.get(store,key);
    return async snapshot=>{
      const hold=io.holdNext;io.holdNext=false;
      const attempt={checkpointAt:snapshot.checkpointAt,speed:snapshot.session.speed,paused:snapshot.session.paused};
      io.attempted.push(attempt);io.active++;io.peak=Math.max(io.peak,io.active);
      try{
        if(io.failuresRemaining>0){io.failuresRemaining--;throw Error('Injected idle autosave failure');}
        const result=await store.saveAuto(snapshot);
        io.committed.push(attempt);
        if(hold)await new Promise(resolve=>{io.release=resolve;});
        return result;
      }finally{io.active--;}
    };
  }});
}
`;

function boardCoverage(state) {
  const grass=state.tiles.filter(tile=>tile.terrain==='grass');
  return grass.length?grass.filter(tile=>tile.slime>0).length/grass.length*100:0;
}

async function run() {
  const server = http.createServer(async(request,response)=>{
    try {
      const pathname = decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      if(pathname === '/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Idle rendering fixture setup</title>');
      const filename = path.resolve(root,'.'+(pathname === '/' ? '/index.html' : pathname));
      if(!filename.startsWith(root+path.sep))return response.writeHead(403).end();
      response.setHeader('Content-Type',mime[path.extname(filename)]||'application/octet-stream');
      response.setHeader('Cache-Control','no-store');response.end(await fs.readFile(filename));
    }catch{response.writeHead(404).end();}
  });
  let browser;const results=[];
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const origin=`http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output,{recursive:true});

    async function instrument(context,{controlledCadence=false,watchAutosave=false,watchCoverage=false}={}) {
      await context.addInitScript(controlledCadence=>{
        window.__draws=0;window.__pumps=0;window.__renderFault=false;window.__capturePaints=false;window.__paintTrace=[];window.__lastRaster=null;
        window.__idleCadence={enabled:controlledCadence,stamp:null,pending:0,delivered:0};
        window.__idleAutosave={armed:false,failuresRemaining:0,holdNext:false,release:null,attempted:[],committed:[],active:0,peak:0,checks:0};
        window.__idleUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__idleUnhandled.push(String(event.reason)));
        window.__canvasDigest=()=>{
          const canvas=document.querySelector('#battlefield'),bytes=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
          let hash=2166136261;for(let index=0;index<bytes.length;index++)hash=Math.imul(hash^bytes[index],16777619);
          return `${canvas.width}x${canvas.height}:${hash>>>0}`;
        };
      },controlledCadence);
      await context.route('**/src/main.js',async route=>{
        const source=await fs.readFile(path.join(root,'src/main.js'),'utf8'),frameStart='function frame(now){';
        assert.equal(source.split(frameStart).length,2,'frame instrumentation matches exactly once');
        const instrumentedFrame=frameStart+`window.__pumps++;
          const idleCadence=window.__idleCadence;
          if(idleCadence.enabled){
            idleCadence.stamp??=now;
            if(idleCadence.pending){idleCadence.pending--;idleCadence.delivered++;idleCadence.stamp+=100;}
            now=idleCadence.stamp;
          }`;
        let body=source.replace(frameStart,instrumentedFrame);
        if(watchCoverage){
          const scan='game.getCoverage(state)';
          assert.equal(body.split(scan).length,2,'coverage instrumentation matches only the HUD fallback');
          body='window.__hudScans=0;\n'+body.replace(scan,`(window.__hudScans++,${scan})`);
        }
        await route.fulfill({status:200,contentType:'text/javascript',body});
      });
      if(watchAutosave)await context.route('**/src/storage.js',async route=>{
        const source=await fs.readFile(path.join(root,'src/storage.js'),'utf8'),entry='export async function openSaveStore(';
        assert.equal(source.split(entry).length,2,'storage instrumentation wraps exactly one store factory');
        await route.fulfill({status:200,contentType:'text/javascript',body:source.replace(entry,'async function openIdleSaveStore(')+autosaveWrapper});
      });
      await context.route('**/src/view.js',async route=>{
        const source=await fs.readFile(path.join(root,'src/view.js'),'utf8'),factory='return { draw, resize, getStats:';
        assert.equal(source.split(factory).length,2,'renderer instrumentation matches exactly once');
        const wrapped=`return { draw: (...args) => {
          if(window.__renderFault)throw new Error('Injected idle acceptance renderer failure');
          const result=draw(...args);window.__draws++;
          const count=stats.rasterBuilds;
          if(Number.isFinite(count)&&window.__lastRaster?.builds!==count)window.__lastRaster={builds:count,elapsed:args[0].elapsed,revision:args[1].worldRevision};
          if(window.__capturePaints){window.__paintTrace.push({draw:window.__draws,effects:args[1].effects?.length||0,elapsed:args[0].elapsed,simulating:args[1].simulating,digest:window.__canvasDigest()});if(window.__paintTrace.length>256)window.__paintTrace.shift();}
          return result;
        }, resize, getStats:`;
        await route.fulfill({status:200,contentType:'text/javascript',body:source.replace(factory,wrapped)});
      });
    }
    const stats=page=>page.evaluate(async()=>(await import('/src/main.js')).getRuntimeStats());
    const viewStats=page=>page.evaluate(async()=>(await import('/src/main.js')).getViewStats());
    const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const idle=page=>waitForAsync(page,async()=>{
      const r=(await import('/src/main.js')).getRuntimeStats();
      return ['autosave','preferences','slotLoads'].every(key=>!r[key]?.pending&&!r[key]?.inFlight&&!r[key]?.queuedResets);
    });
    const saved=(page,slot=null)=>page.evaluate(async slot=>{
      const store=await(await import('/src/storage.js')).openSaveStore();
      try{return slot===null?await store.loadAuto():await store.loadSlot(slot);}finally{await store.close();}
    },slot);
    const canvasDigest=page=>page.evaluate(()=>window.__canvasDigest());
    const rawAuto=page=>page.evaluate(()=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('slimewar-rebuild-v1',1);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const database=request.result,transaction=database.transaction('records','readonly');
        const read=transaction.objectStore('records').get('auto');
        transaction.onabort=transaction.onerror=()=>{database.close();reject(transaction.error||Error('Reading the autosave record failed'));};
        transaction.oncomplete=()=>{
          database.close();const value=read.result?.value;
          if(!value?.snapshot?.state){reject(Error('Expected a persisted autosave record'));return;}
          const {checkpointAt,session,elapsed,coins}=value.snapshot.state;
          resolve({version:value.version,savedAt:value.savedAt,receipt:value.receipt,encoding:value.snapshot.encoding,checkpointAt,session,elapsed,coins,level:value.metadata.level});
        };
      };
    }));
    const coverage=page=>page.locator('#coverage-progress').evaluate(progress=>progress.value);
    const hudScans=page=>page.evaluate(()=>window.__hudScans);
    const overviewPixel=(page,point)=>page.evaluate(async point=>{
      const {camera}=(await import('/src/main.js')).getRuntimeStats();
      const canvas=document.querySelector('#battlefield'),{width,height}=canvas.getBoundingClientRect();
      const x=Math.floor(((point.x+.5-camera.x)*camera.zoom+width/2)*canvas.width/width);
      const y=Math.floor(((point.y+.5-camera.y)*camera.zoom+height/2)*canvas.height/height);
      if(x<0||x>=canvas.width||y<0||y>=canvas.height)throw Error('Overview sample lies outside the backing Canvas');
      return Array.from(canvas.getContext('2d').getImageData(x,y,1,1).data);
    },point);
    const battleDigest=page=>page.evaluate(async()=>{
      const store=await(await import('/src/storage.js')).openSaveStore();
      try{const state=await store.loadAuto();const {checkpointAt,session,events,...battle}=state;const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');}
      finally{await store.close();}
    });
    // Measure delivered callbacks, rather than assuming a particular refresh
    // rate or treating elapsed wall time as a hardware performance result.
    const sample=(page,frames=180)=>page.evaluate(async frames=>{
      const main=await import('/src/main.js'),before=main.getRuntimeStats(),draws=window.__draws,pumps=window.__pumps,start=performance.now();
      await new Promise(resolve=>{let delivered=0;const next=()=>++delivered===frames?resolve():requestAnimationFrame(next);requestAnimationFrame(next);});
      const after=main.getRuntimeStats();return{delivered:frames,pumps:window.__pumps-pumps,draws:window.__draws-draws,uiRenders:after.ui.renders-before.ui.renders,milliseconds:performance.now()-start,before,after};
    },frames);
    const settle=async page=>{await page.waitForTimeout(250);await frame(page);await idle(page);};
    async function advanceCadence(page,frames=60) {
      const target=await page.evaluate(frames=>{
        const clock=window.__idleCadence;
        if(!clock.enabled||clock.pending)throw Error('Expected an idle controlled cadence');
        clock.pending=frames;return clock.delivered+frames;
      },frames);
      await waitForAsync(page,()=>window.__idleCadence.pending===0);
      assert.equal(await page.evaluate(()=>window.__idleCadence.delivered),target);
    }
    async function unchangedCadence(page,before,rounds=1) {
      const initial=(await stats(page)).autosave;
      const checks=await page.evaluate(()=>window.__idleAutosave.checks);
      for(let index=0;index<rounds;index++){
        await advanceCadence(page);
        await page.waitForFunction(target=>window.__idleAutosave.checks===target,checks+index+1);
        await idle(page);
      }
      const after=(await stats(page)).autosave;
      for(const counter of ['requests','captures','writes','completed'])assert.equal(after[counter],initial[counter],`unchanged periodic ${counter}`);
      assert.deepEqual(await rawAuto(page),before);
    }
    async function seed(page,config={}) {
      // The old application's pagehide finishes before replacing its records.
      await page.goto(origin+'/fixture-seed.html');
      const fixture=await page.evaluate(async config=>{
        const game=await import('/src/engine.js'),state=game.createLevel(2,'campaign',24681357);
        state.coins=10000;
        for(let y=17;y<=24;y++)for(let x=17;x<=27;x++)Object.assign(state.tiles[y*state.width+x],{terrain:'grass',elevation:0,slime:0,slow:0});
        if(config.rich)for(const [type,x,y]of [['bolt',20,20],['terraform',21,20],['barrier',22,20]]){const placed=game.placeTower(state,type,x,y);if(!placed.ok)throw Error(placed.reason);}
        state.coins=config.coins??1000;state.events=[];
        if(config.wave){const result=game.startWave(state);if(!result.ok)throw Error(result.reason);}
        if(config.nearDefeat){
          const {setFloodDepth}=await import('/src/flood.js');
          Object.assign(state.cheats,{enabled:true,freezeFlood:true});
          state.flood.depths={};
          for(const [i,tile] of state.tiles.entries()){
            tile.terrain=i<10000?'grass':'rock';
            tile.slime=i<7999?tile.maxSlime:0;
            if(tile.slime)setFloodDepth(state,tile,100);
          }
        }
        if(!game.validateState(state))throw Error('Invalid idle rendering fixture');
        const store=await(await import('/src/storage.js')).openSaveStore();
        try{await store.writeSettings({quality:360,audio:false,announcements:false,largeText:!!config.nearDefeat});await store.saveSlot(0,game.createLevel(7));await store.saveAuto(state);}finally{await store.close();}
        localStorage.removeItem('slimewar-emergency');
        return{coins:state.coins,core:{...state.core},flood:{x:state.flood.x,y:state.flood.y},towers:state.towers.map(({id,type,x,y})=>({id,type,x,y}))};
      },config);
      await page.goto(origin,{waitUntil:'networkidle'});await frame(page);await idle(page);return fixture;
    }
    async function jump(page,point) {
      await page.locator('#view-settings').evaluate(details=>{details.open=true;});
      await page.locator('#jump-column').fill(String(point.x+1));await page.locator('#jump-row').fill(String(point.y+1));await page.locator('#jump-button').click();
      await page.locator('#view-settings').evaluate(details=>{details.open=false;});await page.locator('#battlefield').scrollIntoViewIfNeeded();await frame(page);
    }
    const enter=async page=>{await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);};
    async function panRight(page){await page.locator('#view-settings').evaluate(details=>{details.open=true;});await page.locator('[data-pan="right"]').click();await page.locator('#view-settings').evaluate(details=>{details.open=false;});}
    async function followHome(page){await page.locator('#view-settings').evaluate(details=>{details.open=true;});await page.locator('#follow-target').selectOption('home');await page.locator('#view-settings').evaluate(details=>{details.open=false;});}
    async function pause(page,value=true){if((await stats(page)).paused!==value)await page.locator('#pause-button').click();await frame(page);await idle(page);}
    async function menu(page,name){if(!await page.locator('#menu').evaluate(element=>element.open))await page.locator('#menu-button').click();await page.locator('#menu-content').getByRole('button',{name,exact:true}).click();await frame(page);}
    async function cheats(page){await menu(page,'Cheat codes');await page.getByLabel('Enable cheats',{exact:true}).check();await frame(page);await idle(page);}
    async function scenario(name,action,options={}) {
      const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});let page;const errors=[];
      try {
        await instrument(context,options);page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin,{waitUntil:'networkidle'});await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page);assert.deepEqual(errors,[],'no uncaught browser exceptions');assert.deepEqual(await page.evaluate(()=>window.__idleUnhandled),[],'no rejected browser operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
      }catch(error){console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({stats:(await import('/src/main.js')).getRuntimeStats(),view:(await import('/src/main.js')).getViewStats(),draws:window.__draws,pumps:window.__pumps,trace:window.__paintTrace,menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent})).catch(()=>null),null,2));throw error;}
      finally{await context.close();}
    }

    if(baseline) {
      for(const mode of ['menu','paused','hidden'])await scenario(`baseline ${mode}: 180 delivered animation callbacks`,async page=>{
        if(mode!=='menu')await seed(page,{wave:true});
        if(mode==='hidden')await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
        await settle(page);const measured=await sample(page,180);
        assert.ok(measured.pumps>=179,'the host delivers main frame callbacks');
        return{...measured,controlledHiddenFlag:mode==='hidden',measurementOnly:true};
      });
    } else {
      await scenario('the last safe grass tile stays distinct from defeat on a narrow display',async page=>{
        await page.setViewportSize({width:320,height:700});
        await seed(page,{wave:true,nearDefeat:true});
        await pause(page,false);await advanceCadence(page,4);
        assert.equal((await stats(page)).phase,'wave');
        const summary=page.locator('#coverage-summary');
        const label=await summary.textContent();
        assert.equal(label,'Flood coverage 79.99% · Defeat at 80%');
        assert.ok(await summary.evaluate(el=>el.getBoundingClientRect().right<=innerWidth && el.scrollWidth<=el.clientWidth+1));
        assert.equal(await coverage(page),7999/10000*100);
        const session=await page.context().newCDPSession(page);
        const {nodes}=await session.send('Accessibility.getFullAXTree');
        const bar=nodes.find(n=>n.role.value==='progressbar' && n.name?.value==='Flood coverage');
        assert.equal(bar?.description?.value,label);
        return {label,accessibleDescription:bar.description.value,width:320};
      },{controlledCadence:true});

      await scenario('live Flood coverage reuses the final step at both speeds and refreshes on pulse and reload',async page=>{
        const fixture=await seed(page,{wave:true}),speeds=[];
        let previous=boardCoverage(await saved(page));
        assert.equal(await coverage(page),previous);
        // Integral timestamps keep the 200 ms HUD refresh aligned with each
        // expansion, including the second simulation step of the final 2× frame.
        await page.evaluate(()=>{window.__idleCadence.stamp=Math.floor(window.__idleCadence.stamp);});
        for(const speed of [1,2]){
          if(speed===2)await page.locator('#speed-button').click();
          await pause(page,false);
          const before=await stats(page),scans=await hudScans(page);
          await advanceCadence(page,20/speed);
          const live=await stats(page),progress=await coverage(page),label=await page.locator('#coverage-value').textContent();
          const renders=live.ui.renders-before.ui.renders;
          assert.ok(renders>0,'the HUD refreshed during play');
          assert.ok(Math.abs(live.elapsed-before.elapsed-2)<1e-8,'two active seconds elapsed');
          await pause(page);
          const checkpoint=await saved(page),expected=boardCoverage(checkpoint);
          assert.equal(checkpoint.elapsed,live.elapsed);
          assert.deepEqual(checkpoint.session,{speed,paused:true});
          assert.ok(expected>previous,'the Flood expanded in this interval');
          assert.equal(progress,expected,'live progress reflects the last step before pause');
          assert.equal(label,`Flood coverage ${expected.toFixed(2)}%`);
          const bar=page.locator('#coverage-progress');
          assert.equal(await bar.getAttribute('aria-valuetext'),`${expected.toFixed(2)}% of the meadow covered. Defeat at 80%.`);
          assert.equal(await bar.getAttribute('aria-describedby'),'coverage-summary');
          assert.equal(await page.locator('#coverage-summary').textContent(),`${label} · Defeat at 80%`);
          assert.equal(await coverage(page),expected);
          speeds.push({speed,renders,coverage:expected,scans:await hudScans(page)-scans});
          previous=expected;
        }
        assert.deepEqual(speeds.map(result=>result.scans),[0,0],'live HUD updates and pause require no extra board scans');

        await pause(page,false);await jump(page,fixture.flood);await page.locator('#pulse-button').click();
        const beforePulse=await hudScans(page);
        await enter(page);await idle(page);
        const purged=boardCoverage(await saved(page));
        assert.ok(purged<previous,'pulse cleared occupied grass without a simulation step');
        assert.equal(await coverage(page),purged);
        assert.equal(await hudScans(page),beforePulse+1,'pulse invalidates coverage immediately');
        await pause(page);await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
        assert.equal((await stats(page)).paused,true);
        assert.equal(await coverage(page),purged,'a paused reload recomputes coverage from the saved map');
        assert.equal(await hudScans(page),1,'the restored HUD scans the board once');
        return {speeds,coverageAfterPulse:purged,pausedReloadScans:await hudScans(page)};
      },{controlledCadence:true,watchCoverage:true});

      await scenario('static menu, paused wave and unstarted build stop painting and automatic HUD refreshes',async page=>{
        const measurements={};await settle(page);measurements.menu=await sample(page);
        await seed(page,{wave:true});await settle(page);measurements.paused=await sample(page);
        await seed(page);await pause(page,false);await settle(page);measurements.build=await sample(page);
        for(const [mode,result]of Object.entries(measurements)){
          assert.ok(result.pumps>=179,`${mode} retains its input pump`);assert.equal(result.draws,0,`${mode} has no unchanged Canvas paints`);assert.equal(result.uiRenders,0,`${mode} has no automatic HUD renders`);
          assert.equal(result.after.resources,result.before.resources);assert.equal(result.after.elapsed,result.before.elapsed);
        }
        assert.equal((await stats(page)).render.maxPending,1,'render invalidations use one bounded dirty flag');
        return measurements;
      });

      await scenario('active waves retain continuous paints, HUD updates, resource clocks and durable checkpoints',async page=>{
        await seed(page,{wave:true});await pause(page,false);await settle(page);const before=await saved(page),measured=await sample(page,360);await pause(page);await idle(page);const after=await saved(page);
        assert.ok(measured.draws>=measured.pumps-2,'every active delivered frame paints');assert.ok(measured.draws<=measured.pumps+1);assert.ok(measured.uiRenders>0,'active HUD still refreshes');
        assert.ok(measured.after.elapsed>measured.before.elapsed);assert.ok(measured.after.resources>measured.before.resources);assert.ok(after.elapsed>before.elapsed);assert.ok(after.coins>before.coins);
        assert.ok(measured.after.autosave.requests>measured.before.autosave.requests,'the independent five-second checkpoint cadence remains active');
        return{...measured,persistedElapsed:after.elapsed,persistedResources:after.coins};
      });

      await scenario('settled preparation and paused waves skip unchanged periodic checkpoints',async page=>{
        const checkpoints=[];
        for(const wave of [false,true]){
          await seed(page,{wave});if(!wave)await pause(page,false);
          await page.evaluate(()=>{window.__idleAutosave.armed=true;});
          const before=await rawAuto(page),digest=await battleDigest(page);
          assert.equal(typeof before.receipt,'string');
          assert.equal(before.session.paused,wave);
          await unchangedCadence(page,before,2);
          assert.equal(await battleDigest(page),digest);
          assert.equal((await saved(page,0)).level,7);
          checkpoints.push({phase:wave?'wave':'build',paused:wave,receiptChecks:2,writes:0});
        }
        return {checkpoints};
      },{controlledCadence:true,watchAutosave:true});

      await scenario('failed paused checkpoints retry and preserve changed session settings',async page=>{
        await seed(page,{wave:true});
        const before=await rawAuto(page),failures=(await stats(page)).autosave.failed;
        await page.evaluate(()=>Object.assign(window.__idleAutosave,{armed:true,failuresRemaining:2}));
        await page.locator('#speed-button').click();await idle(page);
        assert.equal((await stats(page)).autosave.failed,failures+1);
        assert.deepEqual(await rawAuto(page),before);
        await advanceCadence(page);await idle(page);
        assert.equal((await stats(page)).autosave.failed,failures+2);
        assert.deepEqual(await rawAuto(page),before);
        await advanceCadence(page);await idle(page);
        const recovered=await rawAuto(page);
        assert.deepEqual(recovered.session,{speed:2,paused:true});
        assert.notEqual(recovered.receipt,before.receipt);
        assert.ok(recovered.checkpointAt>before.checkpointAt);
        await unchangedCadence(page,recovered);
        return {failedWrites:2,retryRestored:true,session:recovered.session};
      },{controlledCadence:true,watchAutosave:true});

      await scenario('a delayed autosave acknowledgment preserves a newer paused checkpoint',async page=>{
        await seed(page,{wave:true});
        const before=await rawAuto(page);
        await page.evaluate(()=>Object.assign(window.__idleAutosave,{armed:true,holdNext:true}));
        await page.locator('#speed-button').click();
        await waitForAsync(page,()=>!!window.__idleAutosave.release);
        const old=await rawAuto(page);
        assert.deepEqual(old.session,{speed:2,paused:true});
        await page.locator('#speed-button').click();
        await advanceCadence(page);
        assert.deepEqual(await rawAuto(page),old);
        await page.evaluate(()=>window.__idleAutosave.release());
        await idle(page);
        const latest=await rawAuto(page);
        assert.deepEqual(latest.session,{speed:1,paused:true});
        assert.ok(latest.checkpointAt>old.checkpointAt&&old.checkpointAt>before.checkpointAt);
        assert.notEqual(latest.receipt,old.receipt);
        const sequence=await page.evaluate(()=>({peak:window.__idleAutosave.peak,speeds:window.__idleAutosave.committed.map(write=>write.speed)}));
        assert.deepEqual(sequence,{peak:1,speeds:[2,1]});
        await unchangedCadence(page,latest);
        return {orderedSpeeds:sequence.speeds,peakConcurrentWrites:sequence.peak,latestSession:latest.session};
      },{controlledCadence:true,watchAutosave:true});

      await scenario('periodic autosaves recover a checkpoint replaced or deleted by another store',async page=>{
        await seed(page,{wave:true});
        const original=await rawAuto(page),digest=await battleDigest(page);
        async function externalChange(clear) {
          await page.evaluate(async clear=>{
            const {openSaveStore}=await import('/src/storage.js'),other=await openSaveStore();
            try{
              if(clear)await other.clearAuto();
              else {const {createLevel}=await import('/src/engine.js');await other.saveAuto(createLevel(8));}
            }finally{await other.close();}
          },clear);
        }
        for(const clear of [false,true]){
          await externalChange(clear);
          const replaced=await saved(page);
          assert.equal(replaced?.level??null,clear?null:8);
          await page.evaluate(()=>{window.__idleAutosave.armed=true;});
          const committed=await page.evaluate(()=>window.__idleAutosave.committed.length);
          await advanceCadence(page);
          await page.waitForFunction(target=>window.__idleAutosave.committed.length===target,committed+1);
          await idle(page);
          assert.equal(await battleDigest(page),digest);
          await page.evaluate(()=>{window.__idleAutosave.armed=false;});
        }
        await page.evaluate(()=>{window.__idleAutosave.armed=true;});
        const restored=await rawAuto(page);
        assert.notEqual(restored.receipt,original.receipt);
        await unchangedCadence(page,restored);
        assert.equal((await saved(page,0)).level,7);
        return {replacementRepaired:true,deletionRepaired:true,unchangedBattle:true,manualSlotPreserved:true};
      },{controlledCadence:true,watchAutosave:true});

      await scenario('paused pointer, keyboard, pan and zoom inputs repaint the actual Canvas',async page=>{
        await seed(page);await jump(page,first);await settle(page);const bank=(await stats(page)).resources,battle=await battleDigest(page),images=[await canvasDigest(page)],counts=[];
        const change=async action=>{const before=await page.evaluate(()=>window.__draws);await action();await frame(page);counts.push(await page.evaluate(()=>window.__draws)-before);images.push(await canvasDigest(page));assert.ok(counts.at(-1)>0);assert.notEqual(images.at(-1),images.at(-2),'visible input changes Canvas pixels');};
        await change(()=>page.locator('#battlefield').evaluate(canvas=>{const b=canvas.getBoundingClientRect();canvas.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:77,pointerType:'mouse',isPrimary:true,clientX:b.left+b.width/2+56,clientY:b.top+b.height/2+28}));}));
        await change(async()=>{await page.locator('#battlefield').focus();await page.keyboard.press('ArrowRight');});
        await change(()=>page.locator('#zoom-in').click());
        await change(()=>panRight(page));
        assert.equal((await stats(page)).paused,true);assert.equal((await stats(page)).resources,bank);assert.equal(await battleDigest(page),battle);await settle(page);assert.equal((await sample(page,60)).draws,0);
        return{inputKinds:4,paintDeltas:counts,distinctCanvasDigests:new Set(images).size,battleUnchanged:true};
      });

      await scenario('selection, build previews, terrain deltas, resolution and palette invalidate static snapshots',async page=>{
        const fixture=await seed(page,{rich:true});await jump(page,first);await settle(page);let previous=await canvasDigest(page);
        await menu(page,'Defense roster');const tower=fixture.towers.find(item=>item.type==='terraform');
        await page.locator(`[data-defense-id="${tower.id}"]`).getByRole('button',{name:/Inspect/}).click();await frame(page);assert.equal((await stats(page)).selectedTower.id,tower.id);assert.notEqual(await canvasDigest(page),previous,'paused roster inspection paints selection');
        await page.locator('#build-planning').check();await page.locator('.tower-card[data-type="bolt"]').click();await jump(page,empty);previous=await canvasDigest(page);await enter(page);assert.equal((await viewStats(page)).buildPlanVisible,1);assert.notEqual(await canvasDigest(page),previous,'paused preview paints its quote');
        await page.locator('#build-plan-cancel').click();await page.locator('#build-planning').uncheck();await pause(page,false);await jump(page,terraform);await enter(page);await page.locator('#terrain-select').click();await jump(page,{x:23,y:20});await enter(page);await pause(page);assert.equal((await stats(page)).selectionCount,1);
        previous=await canvasDigest(page);await page.locator('#terrain-delta').fill('20');await frame(page);assert.notEqual(await canvasDigest(page),previous,'paused terrain delta changes the selected preview pixels');
        await menu(page,'Options');const backingBefore=(await viewStats(page)).backingPixels;await page.getByLabel('Battlefield resolution',{exact:true}).selectOption('540');await frame(page);assert.ok((await viewStats(page)).backingPixels>backingBefore,'quality resize repaints its new backing store');
        await page.getByRole('button',{name:'Accessibility accommodations',exact:true}).click();await page.locator('#menu-close').click();await jump(page,fixture.flood);await menu(page,'Options');await page.getByRole('button',{name:'Accessibility accommodations',exact:true}).click();previous=await canvasDigest(page);
        await page.getByLabel('Color vision palette',{exact:true}).selectOption('tritanopia');await frame(page);assert.notEqual(await canvasDigest(page),previous,'palette changes repaint the Flood behind the menu');
        await settle(page);const measured=await sample(page,60);assert.equal(measured.draws,0);assert.equal(measured.uiRenders,0);
        return{pausedInspection:true,pausedBuildPreview:true,terrainSelection:1,pausedTerrainDelta:20,quality:540,palette:'tritanopia',settled:measured};
      });

      await scenario('overview reuses static terrain, updates discrete edits immediately and caps dynamic rasters at ten per second',async page=>{
        const fixture=await seed(page,{rich:true}),cursor=fixture.core,edited={x:23,y:20};
        await page.locator('#overview-button').click();await settle(page);assert.equal((await viewStats(page)).mode,'overview');
        const initial=await viewStats(page);await page.locator('#zoom-in').click();await panRight(page);await frame(page);assert.equal((await viewStats(page)).mode,'overview');assert.equal((await viewStats(page)).rasterBuilds,initial.rasterBuilds,'paused camera movement reuses raster data');
        await pause(page,false);await jump(page,cursor);await page.locator('#overview-button').click();await frame(page);
        const beforeBuild=(await viewStats(page)).rasterBuilds,emptyPixel=await overviewPixel(page,empty);
        const originalCoverage=boardCoverage(await saved(page));
        assert.equal(await coverage(page),originalCoverage);
        await page.evaluate(({point,cursor})=>{
          const jump=point=>{
            document.querySelector('#jump-column').value=String(point.x+1);
            document.querySelector('#jump-row').value=String(point.y+1);
            document.querySelector('#jump-button').click();
          };
          document.querySelector('.tower-card[data-type="bolt"]').click();jump(point);
          document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
          // Keep the cursor label away from the marker and use the original viewport.
          jump(cursor);document.querySelector('#overview-button').click();
        },{point:empty,cursor});
        await frame(page);
        assert.equal((await viewStats(page)).rasterBuilds,beforeBuild,'one discrete build reuses overview terrain');
        assert.notDeepEqual(await overviewPixel(page,empty),emptyPixel,'the new tower marker changes its actual Canvas pixel');
        assert.equal(await coverage(page),originalCoverage);

        await jump(page,terraform);await enter(page);await page.locator('#terrain-select').click();
        await jump(page,edited);await enter(page);await page.locator('#terrain-review').click();
        await jump(page,cursor);await page.locator('#overview-button').click();await frame(page);
        assert.equal(await page.locator('#heights-button').getAttribute('aria-pressed'),'true','terrain editing enabled the height layer');
        const beforeEdit=(await viewStats(page)).rasterBuilds,flatPixel=await overviewPixel(page,edited),editScans=await hudScans(page);
        await page.locator('#terrain-confirm').click();await frame(page);await idle(page);
        assert.equal(await hudScans(page),editScans+1,'confirmed terrain edits invalidate coverage once');
        assert.equal((await viewStats(page)).rasterBuilds,beforeEdit+1,'confirming an elevation edit rebuilds terrain immediately');
        assert.notDeepEqual(await overviewPixel(page,edited),flatPixel,'height mode paints the edit');
        const raised=await saved(page);
        assert.equal(raised.tiles[edited.y*raised.width+edited.x].elevation,10);
        assert.equal(await coverage(page),originalCoverage);

        await cheats(page);const beforeLow=(await viewStats(page)).rasterBuilds,image=await canvasDigest(page),lowScans=await hudScans(page);
        await page.getByRole('button',{name:/LOWTIDE/}).click();await frame(page);await idle(page);
        assert.equal(await hudScans(page),lowScans+1,'LOWTIDE invalidates coverage once');
        assert.equal((await viewStats(page)).rasterBuilds,beforeLow+1);
        assert.notEqual(await canvasDigest(page),image,'cleared Flood is visible immediately');
        const lowCoverage=boardCoverage(await saved(page));
        assert.ok(lowCoverage<originalCoverage);
        assert.equal(await coverage(page),lowCoverage,'the HUD reflects the actual post-LOWTIDE grass occupancy');
        await page.locator('#menu-close').click();await pause(page,false);await page.locator('#start-button').click();await settle(page);const start=(await viewStats(page)).rasterBuilds,measured=await sample(page,180),end=(await viewStats(page)).rasterBuilds;
        assert.ok(measured.draws>=measured.pumps-2);assert.ok(end-start>0);assert.ok(end-start<=Math.ceil(measured.milliseconds/100)+2,'only overview raster generation is capped at 10 Hz');
        await pause(page);await settle(page);const current=await stats(page),raster=await page.evaluate(()=>window.__lastRaster);assert.equal(raster.elapsed,current.elapsed,'pause paints the final simulation terrain snapshot');
        assert.equal(await coverage(page),boardCoverage(await saved(page)),'the final HUD matches the saved simulation board');
        const final=await viewStats(page);assert.equal((await sample(page,60)).draws,0);assert.equal((await viewStats(page)).rasterBuilds,final.rasterBuilds);
        return{staticRasterBuilds:initial.rasterBuilds,placementRasterBuilds:0,placementMarkerChanged:true,discreteBuilds:2,elevationPixelChanged:true,coverageBeforeLowtide:originalCoverage,coverageAfterLowtide:lowCoverage,dynamicRasterBuilds:end-start,measuredMilliseconds:measured.milliseconds,finalSnapshotElapsed:raster.elapsed};
      },{watchCoverage:true});

      await scenario('effects paint one clearing frame and camera follow settles at edges and with reduced motion',async page=>{
        await seed(page);await pause(page,false);await jump(page,empty);await settle(page);
        await page.evaluate(()=>{window.__capturePaints=true;window.__paintTrace=[];document.querySelector('.tower-card[data-type="bolt"]').click();document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));document.querySelector('#pause-button').click();});
        await page.waitForFunction(()=>window.__paintTrace.some(item=>item.effects>0));await settle(page);const trace=await page.evaluate(()=>{window.__capturePaints=false;return window.__paintTrace;});const lastEffect=trace.findLastIndex(item=>item.effects>0),clearing=trace.slice(lastEffect+1);
        assert.ok(lastEffect>=0,'a real build produces a visible transient effect');assert.equal(clearing.length,1,'exactly one final paint clears the expired effect');assert.equal(clearing[0].effects,0);assert.notEqual(clearing[0].digest,trace[lastEffect].digest,'the clearing paint changes actual Canvas pixels');assert.equal((await sample(page,60)).draws,0);
        await jump(page,{x:0,y:0});await followHome(page);await page.waitForTimeout(5000);const follow=await sample(page,60);assert.equal(follow.draws,0,'clamped smooth follow reaches a stable camera');
        await menu(page,'Options');await page.getByRole('button',{name:'Accessibility accommodations',exact:true}).click();await page.getByLabel('Reduce motion',{exact:true}).check();await page.locator('#menu-close').click();await jump(page,{x:199,y:99});await followHome(page);await settle(page);const reduced=await sample(page,60);assert.equal(reduced.draws,0,'reduced-motion follow snaps and settles');
        return{effectFrames:lastEffect+1,clearingFrames:clearing.length,smoothFollowIdleDraws:follow.draws,reducedMotionIdleDraws:reduced.draws};
      });

      await scenario('hidden hosts may deliver frames without painting, while lifecycle saves and visible repaint remain correct',async page=>{
        await seed(page,{wave:true});await pause(page,false);await frame(page);
        const hidden=await page.evaluate(async()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));return(await import('/src/main.js')).getRuntimeStats();});await settle(page);const checkpoint=await saved(page),measured=await sample(page,180);
        assert.ok(measured.pumps>=179,'controlled hidden host continues delivering callbacks');assert.equal(measured.draws,0,'hidden callbacks never paint');assert.equal(measured.uiRenders,0);assert.equal(measured.after.elapsed,hidden.elapsed);assert.equal(checkpoint.elapsed,hidden.elapsed);assert.equal(checkpoint.session.paused,true);
        const emergency=await page.evaluate(()=>!!localStorage.getItem('slimewar-emergency'));assert.ok(emergency,'lifecycle writes synchronous recovery too');
        const draws=await page.evaluate(()=>window.__draws);await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));});await frame(page);assert.ok(await page.evaluate(()=>window.__draws)>draws,'becoming visible forces a fresh Canvas snapshot');assert.equal((await stats(page)).elapsed,hidden.elapsed,'hidden wall time does not advance the simulation');assert.equal((await stats(page)).paused,true);await settle(page);assert.equal((await sample(page,60)).draws,0);
        return{controlledHiddenFlag:true,hiddenDeliveredCallbacks:measured.pumps,hiddenPaints:measured.draws,lifecycleElapsed:checkpoint.elapsed,emergencySaved:true,visibleRepaint:true};
      });

      await scenario('a thousand commands, asynchronous records and portable saves survive idle gating and renderer faults',async page=>{
        const fixture=await seed(page);await cheats(page);await idle(page);
        const burst=await page.evaluate(async()=>{
          const main=await import('/src/main.js'),before=main.getRuntimeStats(),button=[...document.querySelectorAll('#menu-content button')].find(item=>item.textContent.startsWith('SEEDBANK'));
          for(let index=0;index<1000;index++)button.click();const after=main.getRuntimeStats();return{requests:after.autosave.requests-before.autosave.requests,coalesced:after.autosave.coalesced-before.autosave.coalesced,captures:after.autosave.captures-before.autosave.captures,uiRenders:after.ui.renders-before.ui.renders,maxPending:after.autosave.maxPending,maxInFlight:after.autosave.maxInFlight};
        });await idle(page);assert.equal((await saved(page)).coins,fixture.coins+1_000_000);assert.equal(burst.requests,1000);assert.ok(burst.coalesced>=998);assert.ok(burst.captures<=1);assert.ok(burst.uiRenders<=1);assert.equal(burst.maxPending,1);assert.equal(burst.maxInFlight,1);
        await page.locator('#menu-back').click();await page.getByRole('button',{name:'Save & load · 10 slots',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.save-list article').length===10);assert.equal(await page.locator('.save-list article').count(),10);assert.equal((await saved(page,0)).level,7);
        await page.locator('#menu-back').click();await page.getByRole('button',{name:'Options',exact:true}).click();await page.getByRole('button',{name:'Record recovery',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('#record-recovery-status').textContent.includes('Inspecting'));assert.match(await page.locator('#record-recovery-status').textContent(),/No repair is needed/);
        await page.locator('#menu-back').click();await page.getByRole('button',{name:'Backup & restore',exact:true}).click();await page.getByRole('button',{name:'Create save code',exact:true}).click();await page.waitForFunction(()=>!!document.querySelector('#portable-code').value);
        const exported=await page.locator('#portable-code').inputValue();const decoded=await page.evaluate(async code=>(await import('/src/portable.js')).decodePortableSave(code).state.coins,exported);assert.equal(decoded,fixture.coins+1_000_000);
        await page.locator('#menu-close').click();await pause(page,false);await jump(page,empty);await settle(page);await idle(page);const before=await battleDigest(page),bank=(await saved(page)).coins;
        await page.evaluate(()=>{window.__renderFault=true;document.querySelector('.tower-card[data-type="bolt"]').click();document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));});
        await page.locator('#recovery-overlay').waitFor({state:'visible'});await idle(page);assert.equal((await stats(page)).faulted,true);assert.equal(await battleDigest(page),before,'failed paint preserves the last durable battle');assert.equal((await saved(page)).coins,bank);
        await Promise.all([page.waitForNavigation({waitUntil:'networkidle'}),page.locator('#recover-button').click()]);await waitForAsync(page,async()=>{const r=(await import('/src/main.js')).getRuntimeStats();return r.paused&&!r.faulted;});assert.equal((await saved(page)).coins,bank);
        return{...burst,persistedCoins:bank,manualSlots:10,recordRecovery:true,portableExport:true,renderFaultPreservedCheckpoint:true};
      });
    }
    assert.equal(results.length,baseline?3:14);
    await fs.writeFile(path.join(output,baseline?'baseline.json':'results.json'),JSON.stringify({browser:await browser.version(),root,baseline,deliveredFrameMeasurement:true,hardwareFrameRateClaim:false,results},null,2)+'\n');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
