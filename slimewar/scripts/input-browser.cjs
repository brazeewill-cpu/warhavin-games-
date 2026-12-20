const {waitForAsync}=require('./await-browser.cjs');
/** Real-browser acceptance for burst input, bounded work and asynchronous UI safety.
 * The storage transport below adds delays to real IndexedDB operations. It is
 * test-only; no mutable game state API or fake persistence is added to the app.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'input-browser');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json' };
const wrapper = `
export { actualOpenSaveStore as __testOpenSaveStore };
export async function openSaveStore(options) {
  const target = await actualOpenSaveStore(options);
  const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds || 0));
  return new Proxy(target, { get(store, key) {
    const io = globalThis.__testIo;
    if (!io) return Reflect.get(store, key);
    if (key === 'saveAuto') return state => {
      io.writerBackend=store.backend;io.writerError=store.lastError;io.metrics.autoCalls++; (io.metrics.autoCoins??=[]).push(state.coins); io.metrics.autoActive++;
      io.metrics.autoPeak = Math.max(io.metrics.autoPeak, io.metrics.autoActive);
      let operation;
      try {
        if(io.failNextAuto){io.failNextAuto=false;io.metrics.autoInjectedFailures=(io.metrics.autoInjectedFailures||0)+1;throw new Error('Injected one-time checkpoint failure');}
        operation = store.saveAuto(state);
      } catch(error) { io.metrics.autoActive--; throw error; }
      return Promise.resolve(operation).then(async value => { await wait(io.saveAck); while(io.holdAuto)await wait(10); io.metrics.lastAutoRead=(await store.loadAuto())?.coins; return value; }).finally(() => io.metrics.autoActive--);
    };
    if (key === 'writeSettings') return value => {
      io.metrics.settingsCalls++;io.metrics.settingsActive++;io.metrics.settingsPeak=Math.max(io.metrics.settingsPeak,io.metrics.settingsActive);
      let operation;
      try{operation=store.writeSettings(value);}catch(error){io.metrics.settingsActive--;throw error;}
      return Promise.resolve(operation).then(async result=>{await wait(io.settingsAck);return result;}).finally(()=>io.metrics.settingsActive--);
    };
    if (key === 'writeProgress' || key === 'completeCampaignLevel') return value => {
      io.metrics.progressCalls++;io.metrics.progressActive++;
      io.metrics.progressPeak=Math.max(io.metrics.progressPeak,io.metrics.progressActive);
      let operation;
      try {
        if(io.failNextProgress){io.failNextProgress=false;io.metrics.progressInjectedFailures++;throw new Error('Injected one-time campaign progress failure');}
        operation=store[key](value);
      } catch(error) {io.metrics.progressActive--;throw error;}
      return Promise.resolve(operation).finally(()=>io.metrics.progressActive--);
    };
    if (key === 'listSlots') return async () => {
      io.metrics.listCalls++; io.metrics.listActive++;
      io.metrics.listPeak = Math.max(io.metrics.listPeak, io.metrics.listActive);
      try { await wait(io.listDelay); return await store.listSlots(); } finally { io.metrics.listActive--; }
    };
    if (key === 'loadSlot') return async index => {
      io.metrics.loadCalls++; io.metrics.loadActive++;
      try { const value = await store.loadSlot(index); await wait(io.loadDelay); while(io.holdLoad)await wait(10); return value; } finally { io.metrics.loadActive--; }
    };
    if (key === 'clearAuto') return () => {
      io.metrics.clearCalls++; io.metrics.clearActive++;
      let operation;
      try { operation = store.clearAuto(); } catch(error) { io.metrics.clearActive--; throw error; }
      return Promise.resolve(operation).then(async value => { await wait(io.clearAck); return value; }).finally(() => io.metrics.clearActive--);
    };
    return Reflect.get(store, key);
  }});
}
`;

async function run() {
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const filename = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!filename.startsWith(root + path.sep)) return response.writeHead(403).end();
      response.setHeader('Content-Type', types[path.extname(filename)] || 'application/octet-stream');
      response.end(await fs.readFile(filename));
    } catch { response.writeHead(404).end(); }
  });
  let browser;
  const results = [];
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
    const origin = `http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output, { recursive: true });
    async function scenario(name, action, options={}) {
      const context = await browser.newContext({ viewport: options.viewport||{ width:1280, height:900 }, hasTouch:!!options.touch, serviceWorkers:'block' });
      const errors = [];
      let page;
      try {
        await context.addInitScript(() => {
          window.__testIo = { saveAck:0, settingsAck:0, listDelay:0, loadDelay:0, clearAck:0, failNextAuto:false, failNextProgress:false, holdAuto:false, holdLoad:false,
            metrics:{ autoCalls:0, autoActive:0, autoPeak:0, settingsCalls:0, settingsActive:0, settingsPeak:0, progressCalls:0, progressActive:0, progressPeak:0, progressInjectedFailures:0, listCalls:0, listActive:0, listPeak:0, loadCalls:0, loadActive:0, clearCalls:0, clearActive:0 } };
          window.__inputUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__inputUnhandled.push(String(event.reason)));
        });
        if(options.controlledClock)await context.addInitScript(()=>{
          // Drive real game frames without charging time spent on browser interactions.
          const callbacks=new Map();let nextId=0,clock=100;
          window.__inputFrameTime=()=>clock;
          window.requestAnimationFrame=callback=>{const id=++nextId;callbacks.set(id,callback);return id;};
          window.cancelAnimationFrame=id=>callbacks.delete(id);
          window.__advanceInputFrames=(steps,render=true)=>{
            for(const step of steps){
              clock+=step;
              if(!render)continue;
              for(const id of [...callbacks.keys()]){
                const callback=callbacks.get(id);callbacks.delete(id);if(callback)callback(clock);
              }
            }
          };
        });
        await context.route('**/src/storage.js', async route => {
          const source = await fs.readFile(path.join(root, 'src/storage.js'), 'utf8');
          assert.ok(source.includes('export async function openSaveStore('), 'test storage wrapper must match the actual exported function');
          await route.fulfill({ status:200, contentType:'text/javascript', body: source.replace('export async function openSaveStore(', 'async function actualOpenSaveStore(') + wrapper });
        });
        page = await context.newPage();
        page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin, { waitUntil:'networkidle' });
        await page.getByRole('button', { name:'Main campaign', exact:true }).waitFor();
        const detail = await action(page);
        assert.deepEqual(errors, [], 'browser must not report unhandled exceptions');
        assert.deepEqual(await page.evaluate(()=>window.__inputUnhandled),[],'background failures must have rejection handlers');
        results.push({ name, status:'PASS', detail, deviceExecution:false });
        console.log(`PASS ${name}`);
      } catch(error) {
        console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({stats:(await import('./src/main.js')).getRuntimeStats(),notice:document.querySelector('#notification')?.textContent,io:window.__testIo,reader:window.__lastReader,menu:document.querySelector('#menu-content')?.textContent})).catch(()=>null),null,2));
        throw error;
      } finally { await context.close(); }
    }
    const frame = page => page.evaluate(() => {
      if(window.__advanceInputFrames){window.__advanceInputFrames([0,0]);return;}
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const stats = page => page.evaluate(async () => (await import('./src/main.js')).getRuntimeStats());
    const saved = page => page.evaluate(async () => {const before=(await import('./src/main.js')).getRuntimeStats();const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{const value=await store.loadAuto();window.__lastReader={backend:store.backend,error:store.lastError,coins:value?.coins,before,after:(await import('./src/main.js')).getRuntimeStats()};return value;}finally{store.close();}});
    const savedProgress = page => page.evaluate(async () => {const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{return await store.readProgress();}finally{store.close();}});
    const idle = page => waitForAsync(page,async () => { const s=(await import('./src/main.js')).getRuntimeStats().autosave; return s.pending===0 && s.inFlight===0 && !s.queuedResets; });
    async function campaign(page) { await page.getByRole('button',{name:'Main campaign',exact:true}).click(); await page.waitForFunction(()=>!document.querySelector('#menu').open); await frame(page); await idle(page); }
    async function jump(page, column, row) {
      await page.locator('#view-settings').evaluate(element => { element.open=true; });
      await page.locator('#jump-column').fill(String(column)); await page.locator('#jump-row').fill(String(row)); await page.locator('#jump-button').click();
      await page.locator('#view-settings').evaluate(element => { element.open=false; }); await page.locator('#battlefield').scrollIntoViewIfNeeded(); await frame(page);
    }
    async function cheats(page) {
      await page.locator('#menu-button').click(); await page.getByRole('button',{name:'Cheat codes',exact:true}).click();
      await page.getByLabel('Enable cheats',{exact:true}).check(); await page.getByRole('button',{name:/SEEDBANK/}).waitFor();
    }

    await scenario('bounded autosaves retain all rapid player commands', async page => {
      await campaign(page); await cheats(page); await idle(page);
      await page.evaluate(()=>{window.__testIo.saveAck=250;});
      // Observe the synchronous command task, not unrelated periodic saves and
      // UI frames that may occur while CDP/storage acknowledgement is delayed.
      const burst=await page.evaluate(async()=>{
        const runtime=await import('./src/main.js'),before=runtime.getRuntimeStats();
        const button=[...document.querySelectorAll('#menu-content button')].find(b=>b.textContent.startsWith('SEEDBANK'));
        for(let i=0;i<1000;i++)button.click();
        const after=runtime.getRuntimeStats();
        return{requests:after.autosave.requests-before.autosave.requests,coalesced:after.autosave.coalesced-before.autosave.coalesced,captures:after.autosave.captures-before.autosave.captures,uiRenders:after.ui.renders-before.ui.renders,maxPending:after.autosave.maxPending,maxInFlight:after.autosave.maxInFlight};
      });
      await idle(page);const state=await saved(page);
      assert.equal(state.coins,1000100,'all one thousand intentional resource commands execute');
      assert.equal(burst.requests,1000);assert.ok(burst.coalesced>=998);assert.ok(burst.captures<=1,'only one capture can start inside a synchronous task');
      assert.equal(burst.maxPending,1);assert.equal(burst.maxInFlight,1);assert.ok(burst.uiRenders<=1,'UI work is coalesced independently of command count');
      assert.equal(await page.evaluate(()=>__testIo.metrics.autoPeak),1);
      return{...burst,persistedCoins:state.coins};
    });

    await scenario('one failed autosave preserves its checkpoint and the next intent recovers',async page=>{
      await campaign(page);await cheats(page);await idle(page);
      const previous=await saved(page),before=await stats(page);
      await page.evaluate(()=>{window.__testIo.failNextAuto=true;});
      await page.getByRole('button',{name:/SEEDBANK/}).click();
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats().autosave;return s.failed>0&&s.pending===0&&s.inFlight===0;});
      await page.waitForFunction(()=>document.querySelector('#save-status').textContent.includes('could not be saved'));
      assert.equal((await saved(page)).coins,previous.coins,'a failed writer cannot replace the previous durable record');
      assert.equal((await stats(page)).resources,previous.coins+1000,'the accepted player action remains in memory');
      await page.getByRole('button',{name:/SEEDBANK/}).click();await idle(page);
      assert.equal((await saved(page)).coins,previous.coins+2000,'the next request persists the latest complete state');
      assert.match(await page.locator('#save-status').textContent(),/saved on this device/);
      const after=await stats(page);assert.equal(after.autosave.failed-before.autosave.failed,1);assert.equal(await page.evaluate(()=>__testIo.metrics.autoInjectedFailures),1);
      return { injectedFailures:1,previousCoins:previous.coins,recoveredCoins:previous.coins+2000 };
    });

    await scenario('volume input bursts preserve preferences without reallocating the canvas',async page=>{
      await page.getByRole('button',{name:'Options',exact:true}).click();await frame(page);
      const volume=page.getByLabel('Master volume',{exact:true});await volume.waitFor();
      await page.evaluate(()=>{
        window.__testIo.settingsAck=250;window.__settingsCanvasMutations=0;
        window.__settingsCanvasObserver=new MutationObserver(records=>{window.__settingsCanvasMutations+=records.length;});
        window.__settingsCanvasObserver.observe(document.querySelector('#battlefield'),{attributes:true,attributeFilter:['width','height']});
      });
      const before=await stats(page);
      await volume.evaluate(input=>{for(let i=0;i<1000;i++){input.value=String(i===999?77:i%101);input.dispatchEvent(new Event('input',{bubbles:true}));}});
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats().preferences;return s.pending===0&&s.inFlight===0;});await frame(page);
      const persisted=await page.evaluate(async()=>{const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{return await store.readSettings();}finally{store.close();}});
      const after=await stats(page);assert.equal(persisted.volume,77);assert.equal(persisted.quality,720);
      assert.equal(after.preferences.requests-before.preferences.requests,1000);assert.ok(after.preferences.captures-before.preferences.captures<=2);
      assert.equal(await page.evaluate(()=>__testIo.metrics.settingsPeak),1);
      assert.equal(await page.evaluate(()=>{window.__settingsCanvasObserver.disconnect();return window.__settingsCanvasMutations;}),0,'volume changes cannot resize/reallocate the render backing store');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'mobile preference controls do not overflow');
      return { inputEvents:1000,captures:after.preferences.captures-before.preferences.captures,persistedVolume:77,canvasDimensionMutations:0,viewport:{width:390,height:844} };
    },{viewport:{width:390,height:844}});

    await scenario('manual saves capture current speed while an older autosave is blocked',async page=>{
      await campaign(page);await page.evaluate(()=>{window.__testIo.holdAuto=true;});
      await page.locator('#pause-button').click();await page.waitForFunction(()=>__testIo.metrics.autoActive===1);
      await page.locator('#speed-button').click();await frame(page);await page.locator('#save-button').click();
      await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{return!!(await store.loadSlot(0));}finally{store.close();}});
      const manual=await page.evaluate(async()=>{const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{return await store.loadSlot(0);}finally{store.close();}});
      assert.equal(manual.session.speed,2);assert.equal(manual.session.paused,true);
      assert.equal(await page.evaluate(()=>__testIo.metrics.autoActive),1,'the manual checkpoint must not depend on a later autosave capture');
      await page.evaluate(()=>{window.__testIo.holdAuto=false;});await idle(page);
      return { manualSpeed:manual.session.speed,paused:manual.session.paused,independentOfPendingAuto:true };
    });

    await scenario('rapid taps, pan accumulation and stable native controls', async page => {
      await campaign(page); await jump(page,7,9);
      const before=await stats(page);
      await page.evaluate(async()=>{
        const canvas=document.querySelector('#battlefield'),box=canvas.getBoundingClientRect();
        const camera=(await import('./src/main.js')).getRuntimeStats().camera;
        const x=box.left+(6.5-camera.x)*camera.zoom+box.width/2,y=box.top+(8.5-camera.y)*camera.zoom+box.height/2;
        for(let i=0;i<1000;i++){
          canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons:1,clientX:x,clientY:y}));
          canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons:0,clientX:x,clientY:y}));
        }
      });
      await frame(page); await idle(page);const built=await saved(page),tapped=await stats(page);
      assert.equal(tapped.pointer.taps-before.pointer.taps,1000,'rapid independent taps are not debounced away');
      assert.equal(built.towers.length,1);assert.equal(built.coins,30,'reselecting one occupied tile never builds or spends twice');
      await jump(page,100,50);await page.locator('#pan-button').click();await frame(page);const camera=(await stats(page)).camera;
      await page.evaluate(()=>{
        const canvas=document.querySelector('#battlefield'),b=canvas.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
        const send=(type,dx,buttons)=>canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:2,pointerType:'mouse',isPrimary:true,button:type==='pointermove'?-1:0,buttons,clientX:x+dx,clientY:y}));
        send('pointerdown',0,1);for(let i=1;i<=10000;i++)send('pointermove',i/100,1);send('pointerup',100,0);
      });
      await frame(page);const panned=await stats(page);assert.ok(Math.abs(panned.camera.x-(camera.x-100/camera.zoom))<1e-7,'all high-rate pan deltas, including release, are retained');
      assert.equal(panned.pointer.activePointers,0);assert.equal(panned.pointer.pendingPan,false);
      await page.locator('#pan-button').click();await page.locator('#start-button').click();
      await page.locator('.tower-card[data-type="frost"]').focus();
      await page.evaluate(()=>{window.__stableTower=document.querySelector('.tower-card[data-type="frost"]');});await page.waitForTimeout(900);
      assert.equal(await page.evaluate(()=>window.__stableTower===document.querySelector('.tower-card[data-type="frost"]')&&document.activeElement===window.__stableTower),true,'income and selection updates retain the actual focused button');
      await page.locator('#battlefield').focus();await page.keyboard.press('Space');await frame(page);assert.equal((await stats(page)).paused,true);
      await page.evaluate(()=>{for(let i=0;i<100;i++)document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:' ',repeat:true,bubbles:true,cancelable:true}));});
      await frame(page);assert.equal((await stats(page)).paused,true,'held pause keys do not oscillate game state');
      return { acceptedTaps:1000, panMoves:10000, panWorldDelta:camera.x-panned.camera.x, focusedButtonRetained:true };
    });

    await scenario('Home base map input preserves resources and rejects cross-panel gestures',async page=>{
      await campaign(page);
      const home=page.locator('#base-tab'),defenses=page.locator('#defenses-tab');
      const canvas=page.locator('#battlefield'),planning=page.locator('#build-planning');
      const initial=await saved(page),tile={x:6,y:8};
      async function aimAtTile(){
        await jump(page,tile.x+1,tile.y+1);
        const {camera,cursor}=await stats(page);
        assert.deepEqual(cursor,tile);
        assert.deepEqual({x:camera.x,y:camera.y},{x:tile.x+.5,y:tile.y+.5});
      }
      async function enterOnMap(){
        await canvas.focus();await page.keyboard.press('Enter');await frame(page);
      }
      async function assertHomeReadOnly(message){
        const runtime=await stats(page);
        assert.equal(runtime.resources,initial.coins,message);
        assert.equal(runtime.planning.proposal,null,message);
        assert.equal(await home.getAttribute('aria-selected'),'true');
      }
      assert.equal(await planning.isChecked(),false);
      await home.tap();await aimAtTile();
      await canvas.tap();await frame(page);
      await assertHomeReadOnly('Home map touch cannot spend resources in quick-build mode');
      await enterOnMap();
      await assertHomeReadOnly('Home map Enter cannot spend resources in quick-build mode');

      // Use two native input sources so switching tabs does not release the held map touch.
      const contact=await page.context().newCDPSession(page);
      try{
        const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
        await contact.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        assert.equal((await stats(page)).pointer.activePointers,1);
        await defenses.evaluate(tab=>tab.focus({preventScroll:true}));
        await page.keyboard.press('Enter');
        assert.equal(await defenses.getAttribute('aria-selected'),'true');
        assert.equal((await stats(page)).pointer.activePointers,0,'the tab switch cancels the canvas contact before release');
        await contact.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await contact.detach();}
      await frame(page);await idle(page);
      assert.deepEqual(await saved(page),initial,'a touch released in Defenses after starting in Home cannot build');

      await planning.check();await home.tap();await aimAtTile();
      await canvas.tap();await frame(page);
      await assertHomeReadOnly('Home map touch cannot stage a hidden build preview');
      await enterOnMap();
      await assertHomeReadOnly('Home map Enter cannot stage a hidden build preview');
      await idle(page);assert.deepEqual(await saved(page),initial);

      await defenses.tap();await aimAtTile();await enterOnMap();
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...tile});
      assert.equal((await stats(page)).resources,initial.coins);
      await page.locator('#build-plan-confirm').tap();await frame(page);await idle(page);
      const built=await saved(page);
      assert.equal(built.towers.length,1);
      const tower=built.towers[0];
      assert.deepEqual({type:tower.type,x:tower.x,y:tower.y},{type:'bolt',...tile});
      assert.equal(initial.coins-built.coins,70,'the fresh Defenses confirmation builds and pays once');
      await home.tap();await aimAtTile();await enterOnMap();
      assert.equal(await defenses.getAttribute('aria-selected'),'true');
      const selected=await stats(page);
      assert.equal(selected.selectedTower?.id,tower.id,'Home map Enter can still select an existing defender');
      assert.equal(selected.planning.proposal,null);
      assert.deepEqual(await saved(page),built);
      return {homeQuickBuildProtected:true,homePlanningProtected:true,crossPanelTouchCanceled:true,freshDefenseDraftAccepted:true,defensesPlacementSpent:initial.coins-built.coins,homeDefenderSelectionPreserved:true};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('camera and run changes cancel queued wheel input while fresh wheel remains usable',async page=>{
      await campaign(page);await jump(page,100,50);await page.locator('#pan-button').click();await frame(page);
      const reset=await page.evaluate(async()=>{
        const main=await import('./src/main.js'),canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
        const before=main.getRuntimeStats();
        canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-200,clientX:bounds.left+bounds.width/3,clientY:bounds.top+bounds.height/3}));
        document.querySelector('#overview-button').click();
        const after=main.getRuntimeStats();return{expected:after.camera,wheelEvents:after.ui.wheelEvents-before.ui.wheelEvents,flushes:before.ui.wheelFlushes};
      });
      assert.equal(reset.wheelEvents,1,'the wheel was accepted before the camera reset');await frame(page);
      assert.deepEqual((await stats(page)).camera,reset.expected,'an old wheel batch cannot zoom or shift Overview after its reset');
      assert.equal((await stats(page)).ui.wheelFlushes,reset.flushes,'a canceled wheel batch is never flushed');
      const freshBefore=(await stats(page)).camera;
      await page.evaluate(()=>{const c=document.querySelector('#battlefield'),b=c.getBoundingClientRect();c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-200,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));});await frame(page);
      assert.ok((await stats(page)).camera.zoom>freshBefore.zoom,'a fresh wheel still zooms after a camera reset');
      const adopted=await page.evaluate(async()=>{
        const main=await import('./src/main.js'),canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect(),before=main.getRuntimeStats();
        canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-300,clientX:bounds.left+bounds.width/3,clientY:bounds.top+bounds.height/3}));
        document.querySelector('#menu-button').click();
        [...document.querySelectorAll('#menu-content button')].find(b=>b.textContent==='Restart this level').click();
        [...document.querySelectorAll('#menu-content button')].find(b=>b.textContent==='Confirm restart').click();
        const after=main.getRuntimeStats();return{expected:after.camera,previousEpoch:before.runEpoch,runEpoch:after.runEpoch,wheelEvents:after.ui.wheelEvents-before.ui.wheelEvents,flushes:before.ui.wheelFlushes};
      });
      assert.equal(adopted.wheelEvents,1);assert.equal(adopted.runEpoch,adopted.previousEpoch+1);await frame(page);
      assert.deepEqual((await stats(page)).camera,adopted.expected,'a restarted run retains its own configured camera');
      assert.equal((await stats(page)).ui.wheelFlushes,adopted.flushes);
      const runBefore=(await stats(page)).camera;
      await page.evaluate(()=>{const c=document.querySelector('#battlefield'),b=c.getBoundingClientRect();c.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-100,clientX:b.left+b.width/2,clientY:b.top+b.height/2}));});await frame(page);
      assert.ok((await stats(page)).camera.zoom>runBefore.zoom,'a fresh wheel still zooms after restart');
      return{cameraResetCanceledOldWheel:true,runRestartCanceledOldWheel:true,freshWheelAccepted:true};
    });

    await scenario('a held costly action cannot target a newly selected tower',async page=>{
      await page.evaluate(async()=>{
        const game=await import('./src/engine.js'),state=game.createLevel(1);state.coins=10140;
        for(const[x,y]of[[5,5],[7,5]]){state.tiles[y*200+x].terrain='grass';assertFixture(game.placeTower(state,'bolt',x,y));}
        function assertFixture(result){if(!result.ok)throw new Error(result.reason);}
        const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{await store.saveAuto(state);}finally{store.close();}
      });
      await page.reload({waitUntil:'networkidle'});await page.locator('#resume-button').click();await jump(page,6,6);
      await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);
      await page.locator('#sell-button').scrollIntoViewIfNeeded();const box=await page.locator('#sell-button').boundingBox();
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
      await page.evaluate(()=>{document.querySelector('#jump-column').value='8';document.querySelector('#jump-row').value='6';document.querySelector('#jump-button').click();document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));});
      await frame(page);await page.mouse.up();await idle(page);
      const untouched=await saved(page);assert.equal(untouched.towers.length,2);assert.equal(untouched.coins,10000,'stale press neither recycles the new target nor refunds resources');
      await page.locator('#sell-button').click();await frame(page);await idle(page);
      const recycled=await saved(page);assert.deepEqual(recycled.towers.map(t=>t.id),[1]);assert.equal(recycled.coins,10042,'a fresh deliberate action still executes');
      return{staleTargetCanceled:true,freshActionAccepted:true};
    });
    await scenario('large terrain selection keeps bounded DOM and confirms once', async page => {
      await page.evaluate(async()=>{
        const engine=await import('./src/engine.js'),state=engine.createLevel(1);state.coins=1e9;engine.placeTower(state,'terraform',10,10);
        const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{await store.saveAuto(state);}finally{store.close();}
      });
      await page.reload({waitUntil:'networkidle'});await page.locator('#resume-button').click();await jump(page,11,11);
      await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await page.locator('#terrain-select').click();
      await page.evaluate(()=>{
        const canvas=document.querySelector('#battlefield');
        for(let y=10;y<25;y++)for(let x=0;x<20;x++){
          document.querySelector('#jump-column').value=String(x+1);document.querySelector('#jump-row').value=String(y+1);document.querySelector('#jump-button').click();
          canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        }
      });
      await frame(page);
      assert.ok(await page.locator('#terrain-selection button').count()<=64,'selection does not allocate a button for every selected tile');
      assert.match(await page.locator('#selection-page').textContent(),/300/);
      await page.locator('#selection-next').click();await frame(page);assert.ok(await page.locator('#terrain-selection button').count()<=64);
      await page.locator('#terrain-review').click();
      // UI work is coalesced to a frame. Confirm only after the player-visible
      // reviewed action is enabled, then measure the whole burst in one task.
      await page.waitForFunction(()=>!document.querySelector('#terrain-confirmation').hidden&&!document.querySelector('#terrain-confirm').disabled);
      await page.evaluate(()=>{for(let i=0;i<1000;i++)document.querySelector('#terrain-confirm').click();});await idle(page);
      const state=await saved(page),tower=state.towers.find(t=>t.type==='terraform');
      assert.equal(tower.terrainRevision,1);assert.equal(state.coins,1e9-180-300*30);
      for(let y=10;y<25;y++)for(let x=0;x<20;x++)assert.equal(state.tiles[y*200+x].elevation,10);
      return { selectedTiles:300, maximumVisibleSelectionButtons:64, confirmationsAttempted:1000, terrainRevision:tower.terrainRevision };
    });

    const terrainMobile={viewport:{width:390,height:844},touch:true,controlledClock:true};
    const terrainTower={x:5,y:3}, terrainTile={x:11,y:10};
    const advanceInputFrames=(page,steps,render=true)=>page.evaluate(({steps,render})=>window.__advanceInputFrames(steps,render),{steps,render});

    await scenario('touch Start and Resume exclude inactive frame gaps at both speeds',async page=>{
      await page.getByRole('button',{name:'Main campaign',exact:true}).tap();await frame(page);
      await page.evaluate(()=>{
        const buttons=new Set(['start-button','pause-button','resume-button','speed-button']);
        window.__clockControlTouches=[];
        document.addEventListener('click',event=>{
          const id=event.target.closest('button')?.id;
          if(buttons.has(id))window.__clockControlTouches.push({id,at:window.__inputFrameTime(),trusted:event.isTrusted,pointer:event.pointerType});
        },{capture:true});
      });
      await advanceInputFrames(page,[95],false);
      const beforeStart=await stats(page);
      assert.equal(beforeStart.phase,'build');assert.equal(beforeStart.elapsed,0);
      await page.locator('#start-button').tap();
      assert.equal((await stats(page)).phase,'wave');
      await advanceInputFrames(page,[5]);
      const firstStart=await stats(page),startMilliseconds=firstStart.elapsed*1_000;
      await advanceInputFrames(page,[16]);
      assert.ok(Math.abs(((await stats(page)).elapsed-firstStart.elapsed)*1_000-16)<1e-6);

      const resumeMilliseconds=[],steadyMilliseconds=[];
      for(const speed of [1,2]){
        if(speed===2){await page.locator('#speed-button').tap();await frame(page);}
        assert.equal(await page.locator('#speed-button').textContent(),`${speed}× speed`);
        await page.locator('#pause-button').tap();
        const paused=await stats(page);
        assert.equal(paused.paused,true);
        await advanceInputFrames(page,[84]);
        assert.equal((await stats(page)).elapsed,paused.elapsed,'a rendered paused frame never advances the battle');
        await advanceInputFrames(page,[95],false);
        await page.locator('#resume-button').tap();
        const resumed=await stats(page);
        assert.equal(resumed.paused,false);assert.equal(resumed.elapsed,paused.elapsed);
        await advanceInputFrames(page,[5]);
        const first=await stats(page),resumedMilliseconds=(first.elapsed-paused.elapsed)*1_000;
        assert.ok(resumedMilliseconds>=0&&resumedMilliseconds<=5*speed+1e-6,
          `the first frame at ${speed}× charges at most ${5*speed} ms after Resume, got ${resumedMilliseconds}`);
        await advanceInputFrames(page,[16]);
        const steady=await stats(page),activeMilliseconds=(steady.elapsed-first.elapsed)*1_000;
        assert.ok(Math.abs(activeMilliseconds-16*speed)<1e-6,'steady active frames keep advancing at the selected speed');
        assert.equal(steady.faulted,false);
        resumeMilliseconds.push(Number(resumedMilliseconds.toFixed(6)));
        steadyMilliseconds.push(Number(activeMilliseconds.toFixed(6)));
      }
      assert.ok(startMilliseconds>=0&&startMilliseconds<=5+1e-6,'the first frame charges at most 5 ms after Start');
      const touches=await page.evaluate(()=>window.__clockControlTouches);
      assert.deepEqual(touches.map(({id,at})=>[id,at]),[
        ['start-button',195],['pause-button',216],['resume-button',395],
        ['speed-button',416],['pause-button',416],['resume-button',595],
      ]);
      assert.ok(touches.every(touch=>touch.trusted&&touch.pointer==='touch'));
      return{startMilliseconds:Number(startMilliseconds.toFixed(6)),resumeMilliseconds,steadyMilliseconds,pausedFrameHeld:true,trustedTouch:true};
    },terrainMobile);

    async function tapTerrainTile(page,point){
      await jump(page,point.x+1,point.y+1);
      const position=await page.evaluate(async point=>{
        const tools=await import('./src/camera.js'),runtime=(await import('./src/main.js')).getRuntimeStats();
        const bounds=document.querySelector('#battlefield').getBoundingClientRect();
        const camera=tools.createCamera(200,100);
        tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
        return tools.worldToScreen(camera,{x:point.x+.5,y:point.y+.5});
      },point);
      await page.locator('#battlefield').tap({position});await frame(page);
    }
    async function selectTerrainEdit(page){
      await tapTerrainTile(page,terrainTower);
      await page.locator('#terrain-select').tap();await frame(page);
      await tapTerrainTile(page,terrainTile);
      assert.equal((await stats(page)).selectionCount,1);
      assert.match(await page.locator('#terrain-summary').textContent(),/1 tiles? · 30 resources/);
    }
    async function reviewTerrainEdit(page){
      await page.locator('#terrain-review').tap();await frame(page);
      assert.equal(await page.locator('#terrain-confirmation').isVisible(),true);
      assert.match(await page.locator('#terrain-preview').textContent(),/\(12,11\) 0 → 10\. Total 30 resources/);
    }
    function assertTerrainCheckpoint(state,revision,elevation){
      const tower=state.towers.find(t=>t.type==='terraform');
      assert.equal(tower.terrainRevision,revision);
      assert.equal(state.tiles[terrainTile.y*state.width+terrainTile.x].elevation,elevation);
      if(revision===0)assert.equal(tower.lastTerrainEdit,undefined);
      else {
        assert.equal(tower.lastTerrainEdit.id,`${tower.id}:${revision}`);
        assert.deepEqual(tower.lastTerrainEdit.result.changes,[{...terrainTile,before:0,after:elevation}]);
        assert.equal(tower.lastTerrainEdit.result.cost,30);
      }
    }
    async function confirmTerrainOnce(page,coins){
      await page.locator('#terrain-confirm').tap();
      // A duplicate delivered before DOM reconciliation cannot repeat the edit.
      await page.locator('#terrain-confirm').evaluate(button=>button.click());
      await frame(page);await idle(page);
      const state=await saved(page);
      assertTerrainCheckpoint(state,1,10);assert.equal(state.coins,coins);
      assert.equal(await page.locator('#terrain-confirmation').isVisible(),false);
      return state;
    }

    await scenario('touch terrain review spends a restored exact-price balance once', async page=>{
      await campaign(page);
      await page.locator('#start-button').tap();await frame(page);
      await advanceInputFrames(page,Array(8).fill(100));
      await page.locator('.tower-card[data-type="terraform"]').tap();await frame(page);
      await tapTerrainTile(page,terrainTower);await idle(page);
      const built=await saved(page);assert.equal(built.coins,0);assertTerrainCheckpoint(built,0,0);

      await advanceInputFrames(page,[61,61,61,61,54]);
      await selectTerrainEdit(page);
      const short=(await stats(page)).resources;
      assert.ok(Math.abs(short-29.8)<1e-10);
      assert.match(await page.locator('#terrain-summary').textContent(),/1 more resource needed/);
      await reviewTerrainEdit(page);
      assert.equal(await page.locator('#terrain-confirm').isDisabled(),true);
      assert.equal((await stats(page)).resources,short);

      await advanceInputFrames(page,[2]);
      const slot=page.locator('#menu [data-slot-index="0"]');
      await page.locator('#save-button').tap();await frame(page);
      await slot.getByRole('button',{name:'Save',exact:true}).tap();
      await slot.getByRole('button',{name:'Load',exact:true}).waitFor();
      const readSlot=()=>page.evaluate(async()=>{
        const store=await(await import('./src/storage.js')).__testOpenSaveStore();
        try{return {backend:store.backend,state:await store.loadSlot(0)};}finally{store.close();}
      });
      const manual=await readSlot();
      assert.equal(manual.backend,'indexedDB');assertTerrainCheckpoint(manual.state,0,0);
      assert.ok(manual.state.coins<30&&30-manual.state.coins<1e-10,'normal mixed frames produce the exact price within floating-point precision');
      await page.locator('#menu-close').tap();await frame(page);
      await page.locator('#resume-button').tap();await frame(page);
      await advanceInputFrames(page,[100]);
      assert.ok((await stats(page)).resources>30,'the live run diverges before restoring the slot');
      await page.locator('#save-button').tap();await frame(page);
      await slot.getByRole('button',{name:'Load',exact:true}).tap();
      await page.getByRole('heading',{name:'Load slot 1?',exact:true}).waitFor();
      await page.getByRole('button',{name:'Confirm',exact:true}).tap();
      await page.locator('#menu').waitFor({state:'hidden'});await frame(page);await idle(page);
      assert.equal((await stats(page)).resources,manual.state.coins);
      assert.equal(await page.locator('#resources-value').textContent(),'30');

      await page.locator('#resume-button').tap();await frame(page);
      await selectTerrainEdit(page);await reviewTerrainEdit(page);
      assert.equal(await page.locator('#terrain-confirm').isEnabled(),true);
      await confirmTerrainOnce(page,0);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      assert.equal(await page.locator('#pause-overlay').isVisible(),true);
      const restored=await saved(page);assertTerrainCheckpoint(restored,1,10);assert.equal(restored.coins,0);
      assert.deepEqual(await readSlot(),manual,'confirming and reloading do not overwrite the manual slot');
      return { backend:manual.backend, shortBank:short, exactBank:manual.state.coins, finalBank:restored.coins, terrainRevision:1 };
    },terrainMobile);

    await scenario('touch terrain confirmation survives a live upkeep shortfall', async page=>{
      await page.evaluate(async()=>{
        const engine=await import('./src/engine.js'),state=engine.createLevel(2,'campaign',4);
        engine.startWave(state);engine.tick(state,12.1);
        if(!engine.placeTower(state,'terraform',5,3).ok)throw Error('The Terrain works fixture could not be built.');
        const walls=[[3,2],[4,2],[5,2],[6,2],[7,2],[8,2],[9,2],[3,3],[4,3],[6,3],[7,3]];
        for(const [x,y] of walls)if(!engine.placeTower(state,'barrier',x,y).ok)throw Error('An upkeep fixture barrier could not be built.');
        if(state.coins!==30)throw Error(`The fixture requires a bank of 30, got ${state.coins}.`);
        const store=await(await import('./src/storage.js')).__testOpenSaveStore();
        try{if(store.backend!=='indexedDB')throw Error('The upkeep fixture requires IndexedDB.');await store.saveAuto(state);}finally{store.close();}
      });
      await page.reload({waitUntil:'networkidle'});await frame(page);
      await page.locator('#resume-button').tap();await frame(page);
      await selectTerrainEdit(page);await reviewTerrainEdit(page);
      const confirm=page.locator('#terrain-confirm');
      const reviewed=await page.locator('#terrain-preview').textContent();
      assert.equal(await confirm.isEnabled(),true);
      await advanceInputFrames(page,[100]);
      assert.equal((await stats(page)).resources,29,'eleven barriers consume one net resource per 100 ms');
      assert.equal(await confirm.isEnabled(),true,'100 ms is within the HUD refresh interval');
      await confirm.tap();
      await frame(page);
      assert.equal(await page.locator('#terrain-confirmation').isVisible(),true,'a shortfall cannot discard the current review');
      assert.equal(await page.locator('#terrain-preview').textContent(),reviewed);
      assert.equal(await confirm.isDisabled(),true,'the review prevents an unaffordable confirmation');
      assert.match(await page.locator('#terrain-summary').textContent(),/1 more resource needed/);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const short=await saved(page);assertTerrainCheckpoint(short,0,0);assert.equal(short.coins,29);

      await cheats(page);await page.getByRole('button',{name:/SEEDBANK/}).tap();
      await page.locator('#menu-close').tap();await frame(page);
      assert.equal(await confirm.isDisabled(),true,'a funded review cannot be confirmed while paused');
      await page.locator('#resume-button').tap();await frame(page);
      assert.equal(await page.locator('#terrain-confirmation').isVisible(),true);
      assert.equal(await confirm.isEnabled(),true,'the original review becomes actionable when resources recover');
      await confirmTerrainOnce(page,999);
      return { initialBank:30, shortBank:29, staleConfirmAttempted:true, automaticRecoveryOfReview:true, terrainRevision:1 };
    },terrainMobile);

    await scenario('stale menu results and loads cannot replace newer intentions', async page => {
      await campaign(page);
      await page.evaluate(async()=>{const s=(await import('./src/engine.js')).createLevel(40);s.coins=4242;const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{await store.saveSlot(0,s);}finally{store.close();}window.__testIo.listDelay=150;});
      await page.evaluate(()=>{for(let i=0;i<100;i++)document.querySelector('#save-button').click();document.querySelector('#menu-back').click();});
      await page.getByRole('heading',{name:'Hold the Flood.',exact:true}).waitFor();await page.waitForTimeout(400);
      assert.equal(await page.getByRole('heading',{name:'Hold the Flood.',exact:true}).count(),1);
      assert.equal(await page.locator('#menu').getByRole('button',{name:'Load',exact:true}).count(),0,'late slot rows cannot append to the main menu');
      assert.ok(await page.evaluate(()=>__testIo.metrics.listPeak)<=1,'slot list work remains single-flight');
      assert.ok(await page.evaluate(()=>__testIo.metrics.listCalls)<=2,'superseded views cannot accumulate a long queue of slot reads');
      await page.evaluate(()=>{window.__testIo.listDelay=0;window.__testIo.holdLoad=true;});
      await page.getByRole('button',{name:'Save & load · 10 slots',exact:true}).click();await page.locator('#menu').getByRole('button',{name:'Load',exact:true}).first().click();
      await page.evaluate(()=>{const confirm=[...document.querySelectorAll('#menu-content button')].find(b=>b.textContent==='Confirm');for(let i=0;i<100;i++)confirm.click();});
      await page.waitForFunction(()=>__testIo.metrics.loadActive>0);await page.locator('#menu-close').click();await page.locator('#menu-button').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      // Release only after the new run exists; fixed millisecond delays can
      // finish before CDP delivers the intended menu action on a busy executor.
      await page.evaluate(()=>{window.__testIo.holdLoad=false;});
      await page.waitForFunction(()=>__testIo.metrics.loadActive===0);await idle(page);const state=await saved(page);
      assert.equal(state.level,1,'a delayed old slot must not replace the newly started level');assert.equal(state.coins,100);
      assert.equal(await page.evaluate(()=>__testIo.metrics.loadCalls),1,'one confirmation dispatches one load');
      return { listPeak:await page.evaluate(()=>__testIo.metrics.listPeak), slotLoads:1, retainedLevel:state.level };
    });

    await scenario('failed campaign progress retains the won checkpoint and explicitly retries once',async page=>{
      await campaign(page);await cheats(page);await idle(page);
      await page.evaluate(()=>{window.__testIo.failNextProgress=true;});
      await page.getByRole('button',{name:/OPENROAD/}).click();
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats();return s.completion?.status==='failed';});
      await page.getByRole('heading',{name:'Grove secured.',exact:true}).waitFor();
      const unsavedText=await page.locator('#menu-content').textContent();
      assert.match(unsavedText,/Campaign progress has not been saved yet/);
      assert.doesNotMatch(unsavedText,/Your progress is saved/,'failed storage cannot produce a saved claim');
      assert.equal(await page.getByRole('button',{name:'Next campaign level',exact:true}).count(),0,'next level stays gated until progress is durable');
      assert.deepEqual((await savedProgress(page)).completed,[]);
      const retained=await saved(page);assert.equal(retained.phase,'won');assert.equal(retained.level,1,'the actual victory, rather than only a pre-win checkpoint, survives');
      assert.equal(await page.evaluate(()=>__testIo.metrics.progressInjectedFailures),1);
      assert.equal(await page.evaluate(()=>__testIo.metrics.clearCalls),0,'a failed progress commit must not clear recovery');
      await page.locator('#menu-back').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      assert.equal((await stats(page)).level,1,'a main-menu launch cannot replace a pending victory');
      assert.equal((await saved(page)).phase,'won');await page.getByRole('button',{name:'Retry saving progress',exact:true}).waitFor();
      await page.evaluate(()=>{const retry=[...document.querySelectorAll('#menu-content button')].find(b=>b.textContent==='Retry saving progress');if(!retry)throw new Error('Missing completion retry');for(let i=0;i<100;i++)retry.click();});
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats();return s.completion?.status==='saved';});
      await page.getByRole('button',{name:'Next campaign level',exact:true}).waitFor();
      assert.deepEqual((await savedProgress(page)).completed,[1]);
      assert.match(await page.locator('#menu-content').textContent(),/Your progress is saved/);
      assert.equal(await page.evaluate(()=>__testIo.metrics.progressCalls),2,'a burst of retry activations submits one retry after the original failure');
      await page.getByRole('button',{name:'Next campaign level',exact:true}).click();await idle(page);
      assert.equal((await stats(page)).level,2);
      return{retainedWonCheckpoint:true,injectedProgressFailures:1,retryActivations:100,progressWrites:2,nextLevel:2};
    });

    await scenario('reloading a won checkpoint retries campaign progress before advancing',async page=>{
      await campaign(page);await cheats(page);await idle(page);
      await page.evaluate(()=>{window.__testIo.failNextProgress=true;});
      await page.getByRole('button',{name:/OPENROAD/}).click();
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats();return s.completion?.status==='failed';});
      assert.equal((await saved(page)).phase,'won');assert.deepEqual((await savedProgress(page)).completed,[]);
      await page.reload({waitUntil:'networkidle'});
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats();return s.completion?.status==='saved';});
      await page.getByRole('heading',{name:'Grove secured.',exact:true}).waitFor();
      assert.deepEqual((await savedProgress(page)).completed,[1]);
      assert.match(await page.locator('#menu-content').textContent(),/Your progress is saved/);
      assert.equal(await page.evaluate(()=>__testIo.metrics.progressInjectedFailures),0,'fresh startup now has working storage');
      assert.equal(await page.evaluate(()=>__testIo.metrics.progressCalls),1,'terminal recovery commits the missing campaign progress once');
      await page.getByRole('button',{name:'Next campaign level',exact:true}).click();await idle(page);
      assert.equal((await stats(page)).level,2);
      return{terminalCheckpointReloaded:true,completedLevels:[1],automaticRetryWrites:1,nextLevel:2};
    });

    await scenario('extreme finite economy stays readable on a phone viewport',async page=>{
      await page.evaluate(async()=>{
        const state=(await import('./src/engine.js')).createLevel(1);state.coins=Number.MAX_VALUE;
        state.resourceNodes[0].output=Number.MAX_VALUE/2;
        const store=await(await import('./src/storage.js')).__testOpenSaveStore();try{await store.saveAuto(state);}finally{store.close();}
      });
      await page.reload({waitUntil:'networkidle'});await frame(page);
      const layout=await page.evaluate(()=>({resources:document.querySelector('#resources-value').textContent,width:document.documentElement.scrollWidth,viewport:innerWidth}));
      assert.ok(layout.resources.length<=12);assert.ok(layout.width<=layout.viewport+1,'finite extreme counters cannot create horizontal overflow');
      await page.locator('#base-tab').click();await frame(page);
      assert.ok((await page.locator('#economy-summary').textContent()).length<90);
      assert.ok((await page.locator('#node-list button').first().textContent()).length<40);
      assert.equal((await stats(page)).faulted,false);assert.equal((await saved(page)).coins,Number.MAX_VALUE);
      await page.screenshot({path:path.join(output,'extreme-economy-390x844.png'),fullPage:true});
      return{viewport:layout.viewport,resourceLabel:layout.resources,horizontalOverflow:false};
    },{viewport:{width:390,height:844}});

    await scenario('finishing an old run cannot erase a newer emergency checkpoint', async page => {
      await campaign(page);await cheats(page);await page.evaluate(()=>{window.__testIo.clearAck=700;});
      await page.getByRole('button',{name:/OPENROAD/}).click();await page.waitForFunction(()=>__testIo.metrics.clearActive>0);
      await page.locator('#menu-back').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-pause')));
      const emergency=await page.evaluate(async()=>{const record=JSON.parse(localStorage.getItem('slimewar-emergency'));return record?(await import('./src/storage.js')).decodeState(record.snapshot):null;});
      assert.ok(emergency);assert.equal(emergency.level,2);
      await page.waitForFunction(()=>__testIo.metrics.clearActive===0);await idle(page);
      const retained=await page.evaluate(()=>JSON.parse(localStorage.getItem('slimewar-emergency')));
      assert.ok(retained,'old finish completion cannot remove a new run’s synchronous recovery record');assert.equal((await saved(page)).level,2);
      return { newerLevel:2, emergencyRetained:true };
    });

    await scenario('renderer failure pauses safely and reloads the last checkpoint', async page => {
      await campaign(page);await idle(page);const before=await saved(page);assert.equal(before.coins,100);
      await page.evaluate(()=>{
        const canvas=document.querySelector('#battlefield');document.querySelector('.tower-card[data-type="bolt"]').click();
        canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        CanvasRenderingContext2D.prototype.roundRect=function(){throw new Error('Injected test renderer failure');};
      });
      await page.locator('#recovery-overlay').waitFor({state:'visible'});assert.equal((await stats(page)).faulted,true);await page.waitForTimeout(250);
      const retained=await saved(page);assert.equal(retained.coins,100);assert.equal(retained.towers.length,0,'failed frame cannot overwrite the last checkpoint');
      await Promise.all([page.waitForNavigation({waitUntil:'networkidle'}),page.locator('#recover-button').click()]);
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats();return !s.faulted&&s.paused;});
      assert.equal((await saved(page)).coins,100);await page.screenshot({path:path.join(output,'recovered-checkpoint.png'),fullPage:true});
      return { faultCaught:true, retainedCoins:100, reloadRecovered:true };
    });

    await scenario('startup retry preserves the last checkpoint after a missing module', async page => {
      await campaign(page);
      await page.locator('.tower-card[data-type="bolt"]').click();
      await jump(page,7,9);
      await page.locator('#battlefield').focus();
      await page.keyboard.press('Enter');
      await page.locator('#start-button').click();
      await advanceInputFrames(page,Array(12).fill(100));
      await page.locator('#pause-button').click();
      await idle(page);
      const checkpoint=await saved(page);
      assert.equal(checkpoint.phase,'wave');
      assert.ok(checkpoint.elapsed>0);
      assert.equal(checkpoint.towers.length,1);
      assert.equal(checkpoint.session.paused,true);
      assert.equal(await page.evaluate(()=>__lastReader.backend),'indexedDB');

      // Let the old battle finish its normal page-exit checkpoint before
      // comparing durable records. The probe never imports game modules.
      const probe=new URL('/checkpoint-probe',page.url()).href;
      const durableRecords=()=>page.evaluate(async()=>{
        const records=await new Promise((resolve,reject)=>{
          const open=indexedDB.open('slimewar-rebuild-v1',1);
          open.onerror=()=>reject(open.error);
          open.onupgradeneeded=()=>open.transaction.abort();
          open.onsuccess=()=>{
            const database=open.result;
            const transaction=database.transaction('records','readonly');
            const request=transaction.objectStore('records').getAll();
            transaction.oncomplete=()=>{database.close();resolve(request.result);};
            transaction.onabort=()=>{database.close();reject(transaction.error);};
          };
        });
        return {records,emergency:localStorage.getItem('slimewar-emergency')};
      });
      await page.route(probe,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Checkpoint probe</title>'}));
      await page.goto(probe);
      const before=await durableRecords();
      assert.ok(before.records.some(record=>record.key==='auto'));

      const moduleURL=origin+'/src/engine.js';
      await page.route(moduleURL,route=>route.fulfill({status:404,body:'Missing startup module'}));
      const [missing]=await Promise.all([
        page.waitForResponse(response=>response.url()===moduleURL),
        page.goto(origin,{waitUntil:'networkidle'}),
      ]);
      assert.equal(missing.status(),404);
      const retry=page.getByRole('link',{name:'Retry startup',exact:true});
      await retry.waitFor({state:'visible',timeout:5000});
      assert.equal(await page.locator('#app').isVisible(),false);
      assert.equal(await page.locator('#startup-status').textContent(),'Slimewar could not start.');
      assert.deepEqual(await durableRecords(),before,'a failed startup preserves IndexedDB and the emergency checkpoint');

      await page.unroute(moduleURL);
      const runtimeURL=origin+'/src/main.js';
      const interruptStartup=(target,marker,lines)=>target.route(runtimeURL,async route=>{
        const source=await fs.readFile(path.join(root,'src/main.js'),'utf8');
        assert.ok(source.includes(marker),`the startup fault anchor still exists: ${marker}`);
        const body=source.replace(marker,lines.join('\n'));
        await route.fulfill({contentType:'text/javascript',body});
      });
      const firstRender='applySettings();configureView();renderUI();writeText(';
      await interruptStartup(page,firstRender,[
        'window.__testLateStartupFailure=true;',
        "throw new Error('Injected late startup render failure');",
        firstRender,
      ]);
      await Promise.all([page.waitForNavigation({waitUntil:'networkidle'}),retry.click()]);
      await retry.waitFor({state:'visible'});
      assert.equal(await page.evaluate(()=>window.__testLateStartupFailure),true);
      assert.equal(await page.locator('#app').isVisible(),false);
      await page.evaluate(()=>{
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('pagehide'));
      });
      const afterLifecycle=await durableRecords();
      assert.ok(afterLifecycle.emergency===before.emergency,'late startup lifecycle preserves the emergency checkpoint');
      assert.deepEqual(afterLifecycle.records,before.records,'late startup lifecycle preserves IndexedDB');
      assert.equal(await page.evaluate(()=>__testIo.metrics.autoCalls),0,'an unfinished startup never dispatches an autosave');

      await page.unroute(runtimeURL);
      await Promise.all([page.waitForNavigation({waitUntil:'networkidle'}),retry.click()]);
      await page.locator('#pause-overlay').waitFor({state:'visible'});
      assert.equal(new URL(page.url()).origin,origin);
      assert.equal(await page.locator('#startup-recovery').isVisible(),false);
      await idle(page);
      const restored=await saved(page);
      assert.ok(restored.checkpointAt>=checkpoint.checkpointAt);
      assert.deepEqual({...restored,checkpointAt:checkpoint.checkpointAt},checkpoint);

      // A fresh profile starts in a modal, which can block recovery controls
      // if startup fails while the modal is still open.
      const freshContext=await browser.newContext({serviceWorkers:'block'});
      try {
        const fresh=await freshContext.newPage();
        fresh.setDefaultTimeout(5000);
        const errors=[];
        fresh.on('pageerror',error=>errors.push(error.message));
        const openMainMenu="if(!resumed)openMenu('main');";
        await interruptStartup(fresh,openMainMenu,[
          openMainMenu,
          "window.__testStartupOpenedMenu=document.querySelector('#menu').open;",
          "throw new Error('Injected failure after opening the startup menu');",
        ]);
        await fresh.goto(origin,{waitUntil:'networkidle'});
        const freshRetry=fresh.locator('#startup-retry');
        await freshRetry.waitFor({state:'visible'});
        assert.equal(await fresh.evaluate(()=>window.__testStartupOpenedMenu),true);
        assert.equal(await freshRetry.evaluate(link=>document.activeElement===link),true,'Retry receives focus after the startup modal is dismissed');
        await fresh.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-back')));
        assert.equal(await fresh.locator('#menu').evaluate(dialog=>dialog.open),false,'native Back cannot re-open the hidden game modal');
        await fresh.unroute(runtimeURL);
        await Promise.all([fresh.waitForNavigation({waitUntil:'networkidle'}),freshRetry.click()]);
        await fresh.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        assert.equal(await fresh.locator('#startup-recovery').isVisible(),false);
        assert.deepEqual(errors,[]);
      } finally { await freshContext.close(); }
      return {
        missingModuleBlockedStartup:true,
        startupRetryVisible:true,
        failedStartupPreservedCheckpoint:true,
        lateStartupPreservedCheckpoint:true,
        startupRetryRestoredPausedBattle:true,
        startupRetryEscapesModal:true,
      };
    },{controlledClock:true});
    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
  } finally { if(browser)await browser.close();await new Promise(resolve=>server.close(resolve)); }
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
