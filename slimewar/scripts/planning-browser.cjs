/** Real-browser build planning acceptance with isolated IndexedDB fixtures.
 * The production game exposes only copied diagnostics; no mutable state hooks
 * are installed. Pointer bursts and held confirmations use actual UI handlers. */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'planning-browser');
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
const first = {x:8,y:6}, second = {x:9,y:6}, blocked = {x:11,y:6};

async function run() {
  const server = http.createServer(async (request,response) => {
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      if(pathname==='/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Build planning fixture setup</title>');
      const bundled=pathname.startsWith('/bundled/'),base=bundled?path.join(root,'release','site'):root;
      const relative=bundled?pathname.slice('/bundled'.length):pathname;
      const filename=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
      if(!filename.startsWith(base+path.sep))return response.writeHead(403).end();
      response.setHeader('Content-Type',types[path.extname(filename)]||'application/octet-stream');
      response.setHeader('Cache-Control','no-store');response.end(await fs.readFile(filename));
    } catch { response.writeHead(404).end(); }
  });
  const results=[];let browser;
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const origin=`http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output,{recursive:true});
    const frame=page=>page.evaluate(()=>{
      if(window.__advancePlanningFrames){window.__advancePlanningFrames();return;}
      return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    const stats=page=>page.evaluate(async()=>(await import('./src/main.js')).getRuntimeStats());
    const viewStats=page=>page.evaluate(async()=>(await import('./src/main.js')).getViewStats());
    const idle=page=>waitForAsync(page,async()=>{
      const runtime=(await import('./src/main.js')).getRuntimeStats();
      return ['autosave','preferences'].every(key=>!runtime[key].pending&&!runtime[key].inFlight&&!runtime[key].queuedResets);
    });
    const saved=(page,slot=null)=>page.evaluate(async slot=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{return slot===null?await store.loadAuto():await store.loadSlot(slot);}finally{await store.close();}
    },slot);
    const settings=page=>page.evaluate(async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{return await s.readSettings();}finally{await s.close();}});
    const battleDigest=page=>page.evaluate(async()=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{const state=await store.loadAuto();const {session,checkpointAt,events,...battle}=state;const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');}
      finally{await store.close();}
    });
    const noOverflow=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
    async function seed(page,config={}) {
      await page.goto(origin+'/fixture-seed.html');
      const fixture=await page.evaluate(async config=>{
        const game=await import('/src/engine.js'),state=game.createLevel(2,'campaign',config.seed);
        for(let y=3;y<=12;y++)for(let x=3;x<=15;x++)Object.assign(state.tiles[y*state.width+x],{terrain:'grass',elevation:0,slime:0,slow:0});
        state.tiles[6*state.width+11].terrain='water';
        state.coins=10_000;
        if(config.occupied){const placed=game.placeTower(state,'barrier',10,6);if(!placed.ok)throw Error(placed.reason);}
        if(config.fragileOccupant){
          const {x,y}=config.fragileOccupant,placed=game.placeTower(state,'barrier',x,y);
          if(!placed.ok)throw Error(placed.reason);
          // Nearby Flood can bring down the barrier while its own footing stays dry.
          placed.tower.hp=.1;
          const wet=state.tiles[y*state.width+x-1];
          Object.assign(wet,{slime:40,maxSlime:40});
          (await import('/src/flood.js')).setFloodDepth(state,wet,1);
          const started=game.startWave(state);if(!started.ok)throw Error(started.reason);
        }
        if(config.wardFoundry){
          const {x,y}=config.wardFoundry,placed=game.placeTower(state,'foundry',x,y);
          if(!placed.ok)throw Error(placed.reason);
          const charge=game.craftBarrierCharge(state,placed.tower.id,2);
          if(!charge.ok)throw Error(charge.reason);
        }
        if(config.liveAt){
          const started=game.startWave(state);if(!started.ok)throw Error(started.reason);
          game.tick(state,config.liveAt);
        }
        if(config.lowSupply)for(const node of state.resourceNodes)node.output=1;
        if(config.unlimited){state.cheats.enabled=true;state.cheats.infiniteResources=true;}
        state.coins=config.coins??1000;state.events=[];
        if(!game.validateState(state))throw Error('Invalid build planning fixture');
        const store=await(await import('/src/storage.js')).openSaveStore();
        try{await store.writeSettings({quality:360,audio:false});await store.saveSlot(0,game.createLevel(7));await store.saveAuto(state);}finally{await store.close();}
        localStorage.removeItem('slimewar-emergency');
        return{coins:state.coins,towerCount:state.towers.length,core:{x:state.core.x,y:state.core.y}};
      },config);
      await page.goto(origin+(config.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await frame(page);await idle(page);
      return fixture;
    }
    async function prepare(page,{planning=true,paused=false,type='bolt'}={}) {
      await page.locator('#build-planning').setChecked(planning);
      await page.locator(`.tower-card[data-type="${type}"]`).click();
      if((await stats(page)).paused!==paused)await page.locator('#pause-button').click();
      await frame(page);await idle(page);
    }
    async function jump(page,point) {
      await page.locator('#view-settings').evaluate(details=>{details.open=true;});
      await page.locator('#jump-column').fill(String(point.x+1));await page.locator('#jump-row').fill(String(point.y+1));await page.locator('#jump-button').click();
      await page.locator('#view-settings').evaluate(details=>{details.open=false;});await page.locator('#battlefield').scrollIntoViewIfNeeded();await frame(page);
    }
    const projection=(page,point)=>page.evaluate(async point=>{
      const tools=await import('./src/camera.js'),runtime=(await import('./src/main.js')).getRuntimeStats(),canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
      const camera=tools.createCamera(200,100);tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
      const p=tools.worldToScreen(camera,{x:point.x+.5,y:point.y+.5});
      if(p.x<0||p.x>bounds.width||p.y<0||p.y>bounds.height)throw Error('Fixture target is outside the actual viewport');
      return{x:bounds.left+p.x,y:bounds.top+p.y};
    },point);
    async function stage(page,point,{touch=false,keyboard=false}={}) {
      await jump(page,point);
      if(keyboard){await page.locator('#battlefield').focus();await page.keyboard.press('Enter');}
      else{const p=await projection(page,point);if(touch)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);}
      await frame(page);
    }
    async function scenario(name,action,options={}) {
      const viewport=options.viewport||{width:1280,height:900};
      const context=await browser.newContext({viewport,hasTouch:viewport.width<500,serviceWorkers:options.offline?'allow':'block'});
      let page;const errors=[];
      try {
        await context.addInitScript(()=>{window.__planningUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__planningUnhandled.push(String(event.reason)));});
        if(options.controlledClock)await context.addInitScript(defaultStepMs=>{
          // Deliver real game frames on demand to expose input before the next render.
          const callbacks=new Map();let nextId=0,time=100;
          window.requestAnimationFrame=callback=>{const id=++nextId;callbacks.set(id,callback);return id;};
          window.cancelAnimationFrame=id=>callbacks.delete(id);
          window.__advancePlanningFrames=(count=2,stepMs=defaultStepMs)=>{
            for(let frame=0;frame<count;frame++){
              time+=stepMs;
              const pending=[...callbacks.keys()];
              if(!pending.length)throw Error('Planning acceptance requires an active game frame loop.');
              for(const id of pending){const callback=callbacks.get(id);callbacks.delete(id);if(callback)callback(time);}
            }
          };
        },options.frameStepMs??16);
        page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page,context);await noOverflow(page);
        assert.deepEqual(errors,[],'no unhandled browser exceptions');assert.deepEqual(await page.evaluate(()=>window.__planningUnhandled),[],'no rejected browser operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
      } catch(error) {
        console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({stats:(await import('./src/main.js')).getRuntimeStats(),view:(await import('./src/main.js')).getViewStats(),plan:document.querySelector('#build-plan-status')?.textContent,notice:document.querySelector('#notification')?.textContent,menu:document.querySelector('#menu-content')?.textContent})).catch(()=>null),null,2));throw error;
      } finally {await context.close();}
    }

    await scenario('an immediate pause retires the advance announcement without erasing other feedback',async page=>{
      await page.getByRole('button',{name:'Main campaign',exact:true}).evaluate(button=>button.click());
      const messages=await page.evaluate(()=>{
        const advance=window.__advancePlanningFrames;
        const click=id=>document.getElementById(id).click();
        const read=()=>document.getElementById('screen-reader').textContent;
        const notice=document.getElementById('notification');
        advance(10,20);
        const initial=read();
        click('start-button');advance(2);
        const started=notice.textContent;
        click('pause-button');advance(20);
        const paused=read(),visible=notice.classList.contains('visible');
        click('pause-button');advance(2);
        click('pulse-button');advance(2);
        const aiming=notice.textContent;
        click('pause-button');advance(20);
        return {initial,started,paused,visible,aiming,stillVisible:notice.classList.contains('visible'),last:read()};
      });
      assert.match(messages.initial,/Level 1/);
      assert.match(messages.started,/Flood is advancing/);
      assert.doesNotMatch(messages.paused,/Flood is advancing/);
      assert.equal(messages.visible,false);
      assert.match(messages.aiming,/Aim at a Flood patch/);
      assert.equal(messages.last,messages.aiming);
      assert.equal(messages.stillVisible,true);
      return {obsoleteAnnouncementCanceled:true,otherFeedbackPreserved:true};
    },{controlledClock:true});

    await scenario('mobile preview shows the current quote and confirms one build in a hundred activations',async page=>{
      const fixture=await seed(page);await prepare(page);const before=await battleDigest(page);
      const status=page.locator('#build-plan-status'),confirm=page.locator('#build-plan-confirm');
      const forecastLabel='Full-supply balance before repairs.';
      await stage(page,first,{touch:true});assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...first});
      const copy=await status.textContent();assert.match(copy,/Sprout cannon/);assert.match(copy,/Column 9, row 7/);assert.match(copy,/70 resources/);assert.match(copy,/100 HP/);assert.match(copy,/radius 3\.05/);
      assert.doesNotMatch(copy,/resources to build|per active second/);
      assert.ok(!copy.includes(forecastLabel),'a cannon preview has no fixed upkeep forecast');
      assert.equal((await stats(page)).resources,fixture.coins);assert.equal((await saved(page)).towers.length,0);assert.equal(await battleDigest(page),before);assert.equal((await viewStats(page)).buildPlanVisible,1);
      await noOverflow(page);await page.locator('#build-plan-panel').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'mobile-build-preview-390x844.png'),fullPage:true});
      await page.locator('#build-plan-confirm').evaluate(button=>{for(let index=0;index<100;index++)button.click();});await frame(page);await idle(page);
      const current=await saved(page);assert.equal(current.towers.length,1);assert.equal(current.coins,fixture.coins-70);assert.deepEqual({x:current.towers[0].x,y:current.towers[0].y},first);assert.equal((await stats(page)).planning.proposal,null);assert.equal((await viewStats(page)).buildPlanVisible,0);

      const barrier={type:'barrier',name:'Root barrier',cost:100,upkeep:10};
      const spire={type:'relay',name:'Signal spire',cost:170,upkeep:12};
      const barrierSupplyForecast=[100,90],spireSupplyForecast=[90,78];
      const pause=page.locator('#pause-button');
      async function upkeepQuote({name,cost,upkeep},[balance,proposed]){
        assert.equal(await status.isVisible(),true);
        const text=await status.textContent();
        assert.ok(text.includes(name));
        assert.ok(text.includes(`${cost} resources to build · ${upkeep} per active second`),
          `the staged ${name} shows its upfront cost and upkeep: ${text}`);
        const forecast=`${forecastLabel} ${balance.toFixed(1)} → ${proposed.toFixed(1)} resources per active second.`;
        assert.ok(text.includes(forecast),`the staged ${name} shows the expected full-supply forecast: ${text}`);
        return text;
      }
      async function buildPlannedDefense(defense,point,previous){
        assert.equal(await confirm.isEnabled(),true);
        await confirm.tap();await frame(page);await idle(page);
        const after=await saved(page),built=after.towers.at(-1);
        assert.equal(after.towers.length,previous.towers.length+1);
        assert.deepEqual({type:built.type,x:built.x,y:built.y},{type:defense.type,...point});
        assert.equal(previous.coins-after.coins,defense.cost);
        assert.equal((await stats(page)).planning.proposal,null);
        return after;
      }

      await seed(page,{coins:barrier.cost+spire.cost});await prepare(page,{type:barrier.type,paused:true});
      const funded=await saved(page),fundedDigest=await battleDigest(page);
      await stage(page,first,{keyboard:true});
      assert.equal((await stats(page)).paused,true);
      assert.match(await upkeepQuote(barrier,barrierSupplyForecast),/Resume before confirming/);assert.equal(await confirm.isDisabled(),true);
      assert.equal(await battleDigest(page),fundedDigest);
      await pause.tap();await frame(page);
      await stage(page,blocked,{touch:true});
      assert.equal((await stats(page)).paused,false);
      assert.match(await upkeepQuote(barrier,barrierSupplyForecast),/Choose clear grass outside the Flood/);assert.equal(await confirm.isDisabled(),true);
      await page.locator('#build-plan-cancel').tap();await frame(page);
      assert.equal((await stats(page)).planning.proposal,null);
      assert.ok(!(await status.textContent()).includes(forecastLabel),'canceling clears the forecast');
      assert.equal(await battleDigest(page),fundedDigest);
      await stage(page,first,{touch:true});await upkeepQuote(barrier,barrierSupplyForecast);
      assert.equal(await battleDigest(page),fundedDigest);
      const builtBarrier=await buildPlannedDefense(barrier,first,funded);

      await page.locator(`.tower-card[data-type="${spire.type}"]`).tap();await frame(page);
      const spireDigest=await battleDigest(page);
      await stage(page,second,{touch:true});await upkeepQuote(spire,spireSupplyForecast);
      assert.equal(await confirm.isEnabled(),true);
      await pause.tap();await frame(page);await idle(page);
      assert.match(await upkeepQuote(spire,spireSupplyForecast),/Resume before confirming/);assert.equal(await confirm.isDisabled(),true);
      assert.equal(await battleDigest(page),spireDigest);
      await pause.tap();await frame(page);await upkeepQuote(spire,spireSupplyForecast);
      const builtSpire=await buildPlannedDefense(spire,second,builtBarrier);
      assert.equal(builtSpire.coins,0);
      const spentDigest=await battleDigest(page);
      const shortfallTile={x:9,y:7};
      await stage(page,shortfallTile,{touch:true});await idle(page);
      assert.match(await upkeepQuote(spire,[78,66]),/You need 170 resources/);assert.equal(await confirm.isDisabled(),true);
      assert.equal(await battleDigest(page),spentDigest);
      await page.locator('.tower-card[data-type="bolt"]').tap();await frame(page);
      await stage(page,shortfallTile,{touch:true});await idle(page);
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...shortfallTile});
      assert.ok(!(await status.textContent()).includes(forecastLabel),'switching to a cannon clears the forecast');
      assert.equal(await battleDigest(page),spentDigest);

      const deficitSupplyForecast=[10,-2],balancedSupplyForecast=[10,0];
      await seed(page,{lowSupply:true});await prepare(page,{type:spire.type,paused:true});
      const review=page.getByRole('button',{name:'Review home supply',exact:true});
      const returnDraft=page.getByRole('button',{name:'Return to draft',exact:true});
      const home=page.locator('#base-panel'),draft={type:spire.type,...first};
      const supplyDigest=await battleDigest(page);
      await stage(page,first,{keyboard:true});
      assert.match(await upkeepQuote(spire,deficitSupplyForecast),/Projected shortfall of 2\.0 resources per active second\./);
      assert.equal(await confirm.isDisabled(),true);
      await review.focus();await page.keyboard.press('Space');await frame(page);
      assert.equal(await home.isVisible(),true);
      assert.match(await page.locator('#supply-balance').textContent(),/^10\.0 \/ active second before repairs$/);
      assert.deepEqual((await stats(page)).planning.proposal,draft);
      assert.equal(await battleDigest(page),supplyDigest);
      await returnDraft.tap();await frame(page);
      assert.equal(await home.isHidden(),true);
      assert.equal(await review.evaluate(button=>document.activeElement===button),true);
      assert.match(await upkeepQuote(spire,deficitSupplyForecast),/Resume before confirming/);
      assert.deepEqual((await stats(page)).planning.proposal,draft);
      assert.equal(await battleDigest(page),supplyDigest);

      await pause.tap();await frame(page);await idle(page);
      assert.equal(await confirm.isEnabled(),true);
      await review.tap();await frame(page);
      assert.equal(await home.isVisible(),true);
      assert.equal(await confirm.isHidden(),true);
      await confirm.evaluate(button=>button.click());
      await stage(page,second,{touch:true});await idle(page);
      assert.deepEqual((await stats(page)).planning.proposal,draft);
      assert.equal(await battleDigest(page),supplyDigest);
      await returnDraft.tap();await frame(page);
      assert.equal(await confirm.isEnabled(),true);
      assert.match(await upkeepQuote(spire,deficitSupplyForecast),/Projected shortfall of 2\.0/);
      assert.deepEqual((await stats(page)).planning.proposal,draft);

      await prepare(page,{type:barrier.type});await stage(page,first,{touch:true});
      const balanced=await upkeepQuote(barrier,balancedSupplyForecast);
      assert.match(balanced,/Break-even before repairs\./);
      assert.doesNotMatch(balanced,/Projected shortfall/);
      assert.equal(await battleDigest(page),supplyDigest);

      await seed(page,{lowSupply:true,unlimited:true});await prepare(page,{type:spire.type});
      const unlimitedDigest=await battleDigest(page);
      await stage(page,first,{touch:true});
      const unlimited=await upkeepQuote(spire,deficitSupplyForecast);
      assert.match(unlimited,/Unlimited resources waive upkeep\./);
      assert.doesNotMatch(unlimited,/Projected shortfall|Break-even/);
      assert.equal(await battleDigest(page),unlimitedDigest);

      const pulse=page.locator('#pulse-button');
      await page.locator('#start-button').tap();await frame(page);
      assert.equal((await stats(page)).phase,'wave');
      await review.tap();await frame(page);
      assert.equal(await home.isVisible(),true);
      assert.equal(await pulse.isHidden(),true);
      assert.equal(await pulse.isEnabled(),true);
      await pulse.evaluate(button=>button.click());await frame(page);
      assert.equal(await pulse.getAttribute('aria-pressed'),'false');
      assert.deepEqual((await stats(page)).planning.proposal,draft);
      await returnDraft.tap();await frame(page);
      await upkeepQuote(spire,deficitSupplyForecast);
      return{touchPreview:true,cost:70,confirmActivations:100,acceptedBuilds:1,previewSpendsNothing:true,
        barrierPreviewUpfrontSpent:funded.coins-builtBarrier.coins,barrierPreviewUpkeepPerSecond:barrier.upkeep,
        spirePreviewUpfrontSpent:builtBarrier.coins-builtSpire.coins,spirePreviewUpkeepPerSecond:spire.upkeep,
        upkeepQuotesStayReadOnly:true,upkeepQuotesVisiblePausedAndBlocked:true,upkeepQuoteWithShortfall:true,
        barrierSupplyForecast,spireSupplyForecast,upkeepForecastVisiblePausedAndBlocked:true,upkeepForecastVisibleAtShortfall:true,
        upkeepForecastStaysReadOnly:true,upkeepForecastClearsOnCancelAndSwitch:true,
        deficitSupplyForecast,balancedSupplyForecast,unlimitedForecastWaivesThreshold:true,
        pausedSupplyReviewKeepsDraft:true,supplyReviewFencesHiddenConfirmAndMap:true,supplyReviewFencesHiddenPulse:true};
    },{viewport:{width:390,height:844}});

    await scenario('rapid map taps retain only the latest uncommitted placement',async page=>{
      await seed(page);await prepare(page);await jump(page,first);const before=await battleDigest(page),initial=await stats(page);
      const result=await page.evaluate(async()=>{
        const tools=await import('./src/camera.js'),runtime=(await import('./src/main.js')).getRuntimeStats(),canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
        const camera=tools.createCamera(200,100);tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
        for(let index=0;index<100;index++){
          const tile={x:index%2?9:8,y:6},p=tools.worldToScreen(camera,{x:tile.x+.5,y:tile.y+.5}),common={bubbles:true,pointerId:71,pointerType:'mouse',isPrimary:true,button:0,clientX:bounds.left+p.x,clientY:bounds.top+p.y};
          canvas.dispatchEvent(new PointerEvent('pointerdown',{...common,buttons:1}));canvas.dispatchEvent(new PointerEvent('pointerup',{...common,buttons:0}));
        }
        return{events:100};
      });await frame(page);await idle(page);
      const current=await stats(page);assert.deepEqual(current.planning.proposal,{type:'bolt',...second});assert.equal(current.pointer.taps-initial.pointer.taps,100);assert.equal(current.resources,initial.resources);assert.equal((await saved(page)).towers.length,0);assert.equal(await battleDigest(page),before);
      await page.locator('#build-plan-confirm').click();await frame(page);await idle(page);const built=await saved(page);assert.equal(built.towers.length,1);assert.deepEqual({x:built.towers[0].x,y:built.towers[0].y},second);
      return{tapEvents:result.events,pendingProposals:1,latestTile:second,acceptedBuilds:1};
    });

    await scenario('blocked and unaffordable plans remain visible without changing the battle',async page=>{
      const fixture=await seed(page,{coins:50,occupied:true});await prepare(page);const before=await battleDigest(page);
      for(const [tile,reason]of [[blocked,/clear grass/i],[{x:10,y:6},/already occupies/i],[fixture.core,/nodes clear/i],[first,/70 resources/]]){
        await stage(page,tile);assert.match(await page.locator('#build-plan-status').textContent(),reason);assert.equal(await page.locator('#build-plan-confirm').isDisabled(),true);assert.equal((await viewStats(page)).buildPlanVisible,1);assert.equal((await stats(page)).resources,50);
        await page.locator('#build-plan-confirm').evaluate(button=>button.click());await frame(page);
      }
      await idle(page);assert.equal(await battleDigest(page),before);assert.equal((await saved(page)).towers.length,fixture.towerCount);
      await page.locator('#build-plan-panel').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'blocked-build-preview.png'),fullPage:true});
      await page.locator('#build-plan-cancel').click();await frame(page);assert.equal((await stats(page)).planning.proposal,null);assert.equal((await viewStats(page)).buildPlanVisible,0);
      return{blockedReasons:4,bank:50,mutations:0,cancelRemovesOverlay:true};
    });

    await scenario('draft purchases explain when the reserve cannot settle the price',async page=>{
      // Balances around this checkpoint are four points apart in the saved number format.
      const {coins}=await seed(page,{coins:2 ** 54 + 1024});
      await prepare(page);
      const before=await battleDigest(page);
      const status=page.locator('#build-plan-status'),confirm=page.locator('#build-plan-confirm');
      const reason='The reserve cannot represent this price exactly.';
      await stage(page,first,{touch:true});
      assert.equal(await status.isVisible(),true);
      const cannonCopy=await status.textContent();
      assert.match(cannonCopy,/Sprout cannon.*70 resources/);
      assert.ok(cannonCopy.includes(reason),`The draft should explain the unavailable payment: ${cannonCopy}`);
      assert.equal(await confirm.isDisabled(),true);
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...first});
      assert.equal((await stats(page)).resources,coins);
      await idle(page);
      assert.equal(await battleDigest(page),before);

      await prepare(page,{type:'frost'});
      await stage(page,second,{touch:true});
      assert.match(await status.textContent(),/Frost beacon.*100 resources/);
      assert.equal(await confirm.isEnabled(),true);
      assert.equal(await battleDigest(page),before);
      await confirm.click();
      await frame(page);await idle(page);
      const after=await saved(page);
      assert.equal(coins-after.coins,100);
      assert.deepEqual(after.towers.map(({type,x,y,spent})=>({type,x,y,spent})),[{type:'frost',...second,spent:100}]);
      return{unrepresentableCost:70,visibleReason:reason,confirmationDisabled:true,rejectedDraftPreservesBattle:true,
        exactDebit:100,acceptedBuilds:1};
    },{viewport:{width:390,height:844}});

    await scenario('nearby tiles restage blocked tower and ward plans before explicit payment',async(page,context)=>{
      const occupied={x:10,y:6},foundryPoint={x:7,y:7},cost=70;
      const suggestion=page.locator('#build-plan-suggestion'),confirm=page.locator('#build-plan-confirm');
      const status=page.locator('#build-plan-status'),focusNearby=page.locator('#focus-build-site');
      const focusDraft=page.locator('#focus-build-draft'),canvas=page.locator('#battlefield');
      async function assertSiteMarker(point,proposalType='bolt'){
        const rendered=await viewStats(page);
        if(proposalType){
          const visible=proposalType==='ward'?rendered.wardPreviewVisible:rendered.buildPlanVisible;
          assert.equal(visible,1,'the staged marker stays visible for the current draft');
        }
        assert.equal(rendered.suggestedBuildSiteVisible,point?1:0,'the alternate marker follows the actionable suggestion');
        if(!point)return;
        const center=await projection(page,point),{camera}=await stats(page);
        const navyPixels=await page.locator('#battlefield').evaluate((canvas,{center,zoom})=>{
          const bounds=canvas.getBoundingClientRect(),context=canvas.getContext('2d');
          const {a,d}=context.getTransform(),half=Math.min(17,zoom/2-1);
          const x=center.x-bounds.left,y=center.y-bounds.top;
          const left=Math.floor((x-half)*a),top=Math.floor((y-half)*d);
          const right=Math.ceil((x+half)*a),bottom=Math.ceil((y+half)*d);
          const {data}=context.getImageData(left,top,right-left,bottom-top);
          let navy=0;
          for(let index=0;index<data.length;index+=4){
            const red=data[index],green=data[index+1],blue=data[index+2];
            if(Math.abs(red-23)<=8&&Math.abs(green-79)<=8&&Math.abs(blue-122)<=8)navy++;
          }
          return navy;
        },{center,zoom:camera.zoom});
        assert.ok(navyPixels>=8,`the projected suggestion tile contains the diamond stroke (${navyPixels} matching pixels)`);
      }
      async function suggestedNear(point,type='bolt'){
        assert.equal(await suggestion.isVisible(),true,'a blocked and funded draft offers a nearby tile');
        assert.equal(await suggestion.isEnabled(),true);
        assert.equal(await focusNearby.isVisible(),true,'a displayed suggestion offers a map focus action');
        assert.equal(await focusNearby.isEnabled(),true);
        assert.equal((await focusNearby.textContent()).trim(),'Focus nearby tile');
        const match=(await suggestion.textContent()).match(/Use nearby tile.*Column (\d+), row (\d+)/i);
        assert.ok(match,'the nearby action names its column and row');
        const candidate={x:Number(match[1])-1,y:Number(match[2])-1};
        const distance=Math.abs(candidate.x-point.x)+Math.abs(candidate.y-point.y);
        assert.ok(distance>=1&&distance<=2,'the suggested tile is within two orthogonal steps');
        await assertSiteMarker(candidate,type);
        return candidate;
      }
      async function assertFocusedSite(proposal,candidate,digest){
        await frame(page);await idle(page);
        const current=await stats(page);
        assert.deepEqual(current.cursor,candidate,'focus moves the cursor to the suggested tile');
        assert.deepEqual(current.planning.proposal,proposal,'focus preserves the blocked draft');
        assert.match(await status.textContent(),new RegExp(`Column ${proposal.x+1}, row ${proposal.y+1}`));
        assert.equal(await page.locator('#battlefield').evaluate(canvas=>canvas===document.activeElement),true);
        assert.deepEqual(await suggestedNear(proposal,proposal.type),candidate,'focus preserves the current suggestion');
        assert.equal(await confirm.isDisabled(),true);
        assert.equal(await battleDigest(page),digest,'focusing has no saved battle effects');
      }
      async function assertFocusedDraft(proposal,candidate,digest,paused=false){
        await frame(page);await idle(page);
        const current=await stats(page);
        const tileLabel=`Column ${proposal.x+1}, row ${proposal.y+1}`;
        assert.equal(current.paused,paused);
        assert.deepEqual(current.cursor,{x:proposal.x,y:proposal.y},'focus returns to the original staged tile');
        assert.deepEqual(current.planning.proposal,proposal);
        assert.ok((await status.textContent()).includes(tileLabel));
        assert.match(await status.textContent(),/Choose clear grass outside the Flood\./);
        assert.equal(await canvas.evaluate(element=>element===document.activeElement),true);
        assert.ok((await suggestion.textContent()).includes(`Column ${candidate.x+1}, row ${candidate.y+1}`));
        assert.equal(await suggestion.isDisabled(),paused);
        assert.equal(await focusNearby.isEnabled(),true);
        assert.equal(await confirm.isDisabled(),true);
        await assertSiteMarker(candidate,proposal.type);
        if(paused){
          const scout=page.locator('#scout-target');
          assert.equal(await scout.isVisible(),true);
          assert.equal(await scout.textContent(),`Staged placement. ${tileLabel}.`);
          assert.equal(await canvas.getAttribute('aria-describedby'),'scout-target scout-guidance');
        }
        assert.equal(await battleDigest(page),digest,'reviewing the original draft preserves the saved battle');
      }
      async function acceptSuggestion(type,point,digest){
        await suggestion.tap();await frame(page);await idle(page);
        assert.deepEqual((await stats(page)).planning.proposal,{type,...point});
        assert.match(await status.textContent(),new RegExp(`Column ${point.x+1}, row ${point.y+1}`));
        assert.equal(await suggestion.isHidden(),true,'an eligible draft has no alternate site action');
        assert.equal(await focusNearby.isHidden(),true);
        await assertSiteMarker(null,type);
        assert.equal(await confirm.isEnabled(),true);
        assert.equal(await battleDigest(page),digest,'accepting a nearby site only restages the draft');
      }
      async function confirmOnce(){
        await confirm.tap();
        await confirm.evaluate(button=>{for(let index=0;index<20;index++)button.click();});
        await frame(page);await idle(page);
        assert.equal((await stats(page)).planning.proposal,null);
      }

      const fixture=await seed(page,{coins:cost,occupied:true});await prepare(page);
      const beforeTower=await battleDigest(page);
      await stage(page,blocked,{touch:true});
      assert.equal(await confirm.isDisabled(),true);assert.match(await status.textContent(),/clear grass/i);
      const firstCandidate=await suggestedNear(blocked);
      await suggestion.scrollIntoViewIfNeeded();await frame(page);
      const held=await suggestion.boundingBox();assert.ok(held);
      await page.mouse.move(held.x+held.width/2,held.y+held.height/2);await page.mouse.down();
      const staleFocus=await page.evaluate(async()=>{
        const {getRuntimeStats}=await import('./src/main.js');
        const before=getRuntimeStats().inspection;
        document.querySelector('#focus-build-site').click();
        const queued=getRuntimeStats().inspection;
        const canvas=document.querySelector('#battlefield');
        for(const key of ['ArrowLeft','Enter'])canvas.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
        return{requests:queued.focusRequests-before.focusRequests,flushesBefore:before.focusFlushes,flushesQueued:queued.focusFlushes};
      });
      assert.equal(staleFocus.requests,1,'focus is queued before the draft is replaced');
      assert.equal(staleFocus.flushesQueued,staleFocus.flushesBefore);
      await frame(page);
      const replacementState=await stats(page),towerProposal={type:'bolt',...occupied};
      assert.deepEqual(replacementState.planning.proposal,towerProposal);
      assert.deepEqual(replacementState.cursor,occupied,'queued focus for the previous draft cannot move the cursor');
      assert.equal(replacementState.inspection.focusFlushes,staleFocus.flushesBefore);
      assert.equal(await confirm.isDisabled(),true);assert.match(await status.textContent(),/already occupies/i);
      const towerCandidate=await suggestedNear(occupied);
      assert.notDeepEqual(towerCandidate,firstCandidate);
      const replacement=await suggestion.boundingBox();assert.ok(replacement);
      await page.mouse.move(replacement.x+replacement.width/2,replacement.y+replacement.height/2);await page.mouse.up();
      await frame(page);await idle(page);
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...occupied},'a held action cannot accept the replacement suggestion');
      await assertSiteMarker(towerCandidate);
      assert.equal(await battleDigest(page),beforeTower);
      await focusNearby.tap();
      await assertFocusedSite(towerProposal,towerCandidate,beforeTower);
      await acceptSuggestion('bolt',towerCandidate,beforeTower);
      await confirmOnce();
      const towerResult=await saved(page),bolts=towerResult.towers.filter(tower=>tower.type==='bolt');
      assert.equal(towerResult.towers.length,fixture.towerCount+1);assert.equal(bolts.length,1);
      assert.deepEqual({x:bolts[0].x,y:bolts[0].y},towerCandidate);
      const towerSpend=fixture.coins-towerResult.coins;assert.equal(towerSpend,cost);
      await stage(page,blocked,{touch:true});
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...blocked});
      assert.equal(await confirm.isDisabled(),true);
      assert.equal(await suggestion.isHidden(),true,'an unaffordable draft has no actionable nearby tile');
      assert.equal(await focusNearby.isHidden(),true);
      await assertSiteMarker(null);

      await seed(page,{wardFoundry:foundryPoint});
      await page.locator('#build-planning').check();await page.locator('#pause-button').tap();await frame(page);await idle(page);
      await page.locator('#battlefield').focus();await page.keyboard.press('Escape');await frame(page);
      await stage(page,foundryPoint,{touch:true});
      const opening=await saved(page),foundry=opening.towers.find(tower=>tower.type==='foundry');
      assert.equal((await stats(page)).selectedTower.id,foundry.id);assert.equal(foundry.charges,2);
      const beforeWard=await battleDigest(page);
      await page.locator('#deploy-button').tap();await frame(page);
      await stage(page,blocked,{touch:true});
      assert.deepEqual((await stats(page)).planning.proposal,{type:'ward',...blocked});
      assert.equal(await confirm.isDisabled(),true);assert.match(await status.textContent(),/clear grass/i);
      const wardCandidate=await suggestedNear(blocked,'ward');
      assert.equal(await focusDraft.isVisible(),true,'a staged ward has its own map focus action');
      assert.equal(await focusDraft.isEnabled(),true);
      assert.equal((await focusDraft.textContent()).trim(),'Focus staged tile');
      await jump(page,foundryPoint);
      const beforeFocusCancel=await stats(page);
      await focusDraft.tap();
      const queuedDraftFocus=await stats(page);
      assert.equal(queuedDraftFocus.inspection.focusRequests-beforeFocusCancel.inspection.focusRequests,1);
      assert.equal(queuedDraftFocus.inspection.focusFlushes,beforeFocusCancel.inspection.focusFlushes);
      await page.locator('#build-plan-cancel').tap();await frame(page);await idle(page);
      const canceledDraftFocus=await stats(page);
      assert.equal(canceledDraftFocus.planning.proposal,null);
      assert.deepEqual(canceledDraftFocus.cursor,foundryPoint);
      assert.equal(canceledDraftFocus.inspection.focusFlushes,beforeFocusCancel.inspection.focusFlushes);
      assert.equal(await suggestion.isHidden(),true);
      assert.equal(await focusNearby.isHidden(),true);
      assert.equal(await focusDraft.isHidden(),true);
      await assertSiteMarker(null,null);
      assert.equal(await battleDigest(page),beforeWard);
      await stage(page,blocked,{touch:true});
      const wardProposal={type:'ward',...blocked};
      assert.deepEqual((await stats(page)).planning.proposal,wardProposal);
      assert.deepEqual(await suggestedNear(blocked,'ward'),wardCandidate);
      assert.equal(await battleDigest(page),beforeWard);
      await focusNearby.focus();await page.keyboard.press('Space');
      await assertFocusedSite(wardProposal,wardCandidate,beforeWard);
      await focusDraft.focus();await page.keyboard.press('Space');
      await assertFocusedDraft(wardProposal,wardCandidate,beforeWard);
      await page.locator('#pause-button').tap();await frame(page);
      await focusNearby.tap();await frame(page);await idle(page);
      const pausedWard=await stats(page),scoutTarget=page.locator('#scout-target');
      assert.equal(pausedWard.paused,true);
      assert.deepEqual(pausedWard.cursor,wardCandidate);
      assert.deepEqual(pausedWard.planning.proposal,wardProposal);
      assert.equal(await scoutTarget.textContent(),`Nearby placement suggestion. Column ${wardCandidate.x+1}, row ${wardCandidate.y+1}.`);
      assert.match(await page.locator('#battlefield').getAttribute('aria-describedby'),/scout-target/);
      assert.equal(await suggestion.isDisabled(),true);
      assert.equal(await confirm.isDisabled(),true);
      await assertSiteMarker(wardCandidate,'ward');
      assert.equal(await battleDigest(page),beforeWard);
      await focusDraft.tap();
      await assertFocusedDraft(wardProposal,wardCandidate,beforeWard,true);
      await page.locator('#resume-button').tap();await frame(page);
      assert.equal(await scoutTarget.isHidden(),true);
      assert.deepEqual((await stats(page)).planning.proposal,wardProposal);
      await acceptSuggestion('ward',wardCandidate,beforeWard);
      assert.equal(await confirm.textContent(),'Confirm deployment');
      await confirmOnce();
      const wardResult=await saved(page),wards=wardResult.towers.filter(tower=>tower.type==='ward');
      assert.equal(wardResult.towers.length,opening.towers.length+1);assert.equal(wards.length,1);
      const [ward]=wards;assert.deepEqual({x:ward.x,y:ward.y},wardCandidate);
      assert.equal(ward.hp,500);assert.equal(ward.maxHp,500);
      const wardChargeSpend=foundry.charges-wardResult.towers.find(tower=>tower.id===foundry.id).charges;
      const wardCoinSpend=opening.coins-wardResult.coins;
      assert.equal(wardChargeSpend,1);assert.equal(wardCoinSpend,0);

      // Seed 5 naturally reaches the north candidate at 11.8 s while the original water remains blocked.
      const oldSite={x:11,y:5},newSite={x:10,y:6};
      await seed(page,{wardFoundry:foundryPoint,seed:5,liveAt:11.7});
      await page.locator('#build-planning').check();await page.locator('#pause-button').tap();await frame(page);
      await page.locator('#battlefield').focus();await page.keyboard.press('Escape');await frame(page);
      await stage(page,foundryPoint,{touch:true});
      const liveOpening=await saved(page),liveFoundry=liveOpening.towers.find(tower=>tower.type==='foundry');
      assert.equal((await stats(page)).selectedTower.id,liveFoundry.id);assert.equal(liveFoundry.charges,2);
      const tileAt=(checkpoint,point)=>checkpoint.tiles[point.y*checkpoint.width+point.x];
      assert.equal(tileAt(liveOpening,oldSite).slime,0);
      await page.locator('#deploy-button').tap();await frame(page);
      await stage(page,blocked,{touch:true});assert.deepEqual(await suggestedNear(blocked,'ward'),oldSite);
      await suggestion.scrollIntoViewIfNeeded();await frame(page);
      const contact=await suggestion.evaluate(button=>{
        const box=button.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+box.height/2;
        if(!button.contains(document.elementFromPoint(x,y)))return null;
        window.__planningLiveNearbyEvents=[];
        for(const type of ['pointerdown','pointerup','click']){
          button.addEventListener(type,event=>{
            if(event.isTrusted&&(type==='click'||event.pointerType==='touch'))window.__planningLiveNearbyEvents.push(type);
          },{once:true,passive:true});
        }
        return{x,y};
      });
      assert.ok(contact);
      const touch=await context.newCDPSession(page);
      try{
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[contact]});
        assert.deepEqual(await page.evaluate(()=>window.__planningLiveNearbyEvents),['pointerdown']);
        const beforeFlood=await stats(page);
        assert.ok(Math.abs(beforeFlood.elapsed-11.7)<1e-8);
        await page.evaluate(()=>window.__advancePlanningFrames(1,100));
        const afterFlood=await stats(page);
        assert.ok(Math.abs(afterFlood.elapsed-11.8)<1e-8);
        assert.equal(afterFlood.ui.renders,beforeFlood.ui.renders,'refresh precedes the next HUD render');
        assert.equal(afterFlood.ui.wardPreviewQuotes,beforeFlood.ui.wardPreviewQuotes,'the blocked ward quote is unchanged');
        assert.deepEqual(afterFlood.planning.proposal,wardProposal);
        assert.equal(await confirm.isDisabled(),true);
        assert.deepEqual(await suggestedNear(blocked,'ward'),newSite,'the first wet frame shows the next available site');
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        assert.deepEqual(await page.evaluate(()=>window.__planningLiveNearbyEvents),['pointerdown','pointerup','click']);
      }finally{await touch.detach();}
      await frame(page);await idle(page);
      assert.deepEqual((await stats(page)).planning.proposal,wardProposal,'a held Use press cannot accept the refreshed site');
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const wet=await saved(page),wetDigest=await battleDigest(page);
      assert.equal(tileAt(wet,blocked).terrain,'water');
      assert.ok(tileAt(wet,oldSite).slime>0);
      assert.equal(tileAt(wet,newSite).slime,0);
      assert.equal(wet.towers.length,1);assert.equal(wet.towers[0].charges,2);
      await page.locator('#pause-button').tap();await frame(page);
      await focusNearby.tap();await assertFocusedSite(wardProposal,newSite,wetDigest);
      await acceptSuggestion('ward',newSite,wetDigest);
      await confirmOnce();
      const liveResult=await saved(page),liveWard=liveResult.towers.find(tower=>tower.type==='ward');
      assert.equal(liveResult.towers.length,2);assert.equal(liveResult.coins,wet.coins);
      assert.equal(liveResult.towers.find(tower=>tower.id===liveFoundry.id).charges,1);
      assert.deepEqual({x:liveWard.x,y:liveWard.y},newSite);assert.equal(liveWard.hp,500);

      // At 2 s, seed 4 reaches the last dry site beside an already flooded ward draft.
      const exhaustedDraft={x:10,y:0},lastSite={x:12,y:0},lastProposal={type:'ward',...exhaustedDraft};
      const lossCopy=/The Flood covered the nearby suggestion\. Choose another tile\./;
      await seed(page,{wardFoundry:foundryPoint,seed:4,liveAt:1.9});
      await page.locator('#build-planning').check();
      const pause=page.locator('#pause-button');
      await pause.tap();await frame(page);
      await page.locator('#battlefield').focus();await page.keyboard.press('Escape');await frame(page);
      await stage(page,foundryPoint,{touch:true});
      await page.locator('#deploy-button').tap();await frame(page);
      await stage(page,exhaustedDraft,{touch:true});
      const beforeLoss=await stats(page),lastOpening=await saved(page);
      assert.deepEqual(beforeLoss.planning.proposal,lastProposal);
      assert.ok(tileAt(lastOpening,exhaustedDraft).slime>0);
      assert.equal(tileAt(lastOpening,lastSite).slime,0);
      assert.deepEqual(await suggestedNear(exhaustedDraft,'ward'),lastSite);
      assert.equal(await status.getAttribute('role'),'status');
      assert.doesNotMatch(await status.textContent(),lossCopy);
      // Count actual changes to the polite status text while this draft remains selected.
      await status.evaluate(element=>{
        let updates=0;
        const observer=new MutationObserver(records=>{updates+=records.length;});
        observer.observe(element,{characterData:true,childList:true,subtree:true});
        window.__planningWardLossUpdates=()=>updates;
      });
      await page.evaluate(()=>window.__advancePlanningFrames(1,100));
      const firstLoss=await stats(page),lostStatus=await status.textContent();
      assert.ok(Math.abs(firstLoss.elapsed-2)<1e-8);
      assert.equal(firstLoss.ui.renders,beforeLoss.ui.renders,'loss appears before the next HUD refresh');
      assert.equal(firstLoss.ui.wardPreviewQuotes,beforeLoss.ui.wardPreviewQuotes);
      assert.deepEqual(firstLoss.planning.proposal,lastProposal);
      assert.match(lostStatus,/Choose clear grass outside the Flood\./);
      assert.match(lostStatus,lossCopy);
      assert.equal(await suggestion.isHidden(),true);assert.equal(await focusNearby.isHidden(),true);
      assert.equal(await confirm.isDisabled(),true);await assertSiteMarker(null,'ward');

      await page.evaluate(()=>window.__advancePlanningFrames(12,25));
      const stableLoss=await stats(page);
      assert.ok(stableLoss.ui.renders>firstLoss.ui.renders,'an ordinary HUD refresh does not repeat the loss');
      assert.equal(await status.textContent(),lostStatus);
      await pause.tap();await frame(page);await idle(page);
      const pausedLoss=await saved(page),pausedDigest=await battleDigest(page);
      assert.ok(tileAt(pausedLoss,exhaustedDraft).slime>0&&tileAt(pausedLoss,lastSite).slime>0);
      assert.equal(pausedLoss.towers.length,1);assert.equal(pausedLoss.towers[0].charges,2);
      await page.evaluate(()=>window.__advancePlanningFrames(3,100));
      const pausedCurrent=await stats(page);
      assert.equal(pausedCurrent.paused,true);assert.equal(pausedCurrent.elapsed,stableLoss.elapsed);
      assert.deepEqual(pausedCurrent.planning.proposal,lastProposal);
      assert.equal(await status.textContent(),lostStatus);assert.equal(await confirm.isDisabled(),true);
      assert.equal(await battleDigest(page),pausedDigest);
      const lastWardSuggestionAnnouncements=await page.evaluate(()=>window.__planningWardLossUpdates());
      assert.equal(lastWardSuggestionAnnouncements,1);

      await pause.tap();await frame(page);
      await stage(page,exhaustedDraft,{touch:true});await idle(page);
      assert.deepEqual((await stats(page)).planning.proposal,lastProposal);
      const restagedStatus=await status.textContent();
      assert.match(restagedStatus,/Choose clear grass outside the Flood\./);assert.doesNotMatch(restagedStatus,lossCopy);
      assert.equal(await suggestion.isHidden(),true);assert.equal(await confirm.isDisabled(),true);
      assert.equal(await battleDigest(page),pausedDigest);
      return{towerSuggestionReadOnly:true,wardSuggestionReadOnly:true,heldSuggestionRejectedAfterReplacement:true,
        eligibleAndUnaffordableHideSuggestion:true,towerSpend,wardChargeSpend,wardCoinSpend,wardHealth:ward.hp,
        towerSuggestionMarkerMatchesTile:true,wardSuggestionMarkerMatchesTile:true,suggestionMarkerClearsOnRestageCancelAndUnaffordable:true,
        towerNearbyFocusReadOnly:true,wardNearbyKeyboardFocusReadOnly:true,staleNearbyFocusRejectedAfterRetarget:true,
        pausedWardNearbyFocusReadOnly:true,liveWardNearbyFirstFrameRetargeted:true,
        staleHeldWardNearbyUseRejected:true,liveWardNearbyConfirmationUsesOneCharge:true,
        lastWardSuggestionLossBeforeHud:true,lastWardSuggestionAnnouncements,pausedWardSuggestionLossReadOnly:true,
        lastWardSuggestionClearsOnRestage:true,
        wardStagedFocusKeyboardReadOnly:true,pausedWardStagedFocusReadOnly:true,canceledStagedFocusRejected:true};
    },{viewport:{width:390,height:844},controlledClock:true,frameStepMs:0});

    await scenario('a staged cannon refreshes when its occupying barrier falls',async page=>{
      await seed(page,{fragileOccupant:first});await prepare(page);await stage(page,first,{touch:true});
      const status=page.locator('#build-plan-status'),confirm=page.locator('#build-plan-confirm');
      const opening=await saved(page),initial=await stats(page);
      assert.equal(initial.phase,'wave');assert.equal(initial.elapsed,0);
      assert.equal(opening.towers.length,1);assert.equal(opening.towers[0].type,'barrier');
      assert.equal(opening.towers[0].hp,.1);assert.equal(opening.tiles[first.y*opening.width+first.x].slime,0);
      assert.deepEqual(initial.planning.proposal,{type:'bolt',...first});
      assert.match(await status.textContent(),/A tower already occupies that tile/);
      assert.equal(await confirm.isDisabled(),true);

      await page.evaluate(()=>window.__advancePlanningFrames(1,100));
      const afterLoss=await stats(page);
      assert.ok(Math.abs(afterLoss.elapsed-.1)<1e-8);
      assert.equal(await confirm.isEnabled(),true,'losing the occupant refreshes the staged quote before the normal HUD update');
      assert.match(await status.textContent(),/Ready\. Confirm to build here/);
      assert.deepEqual(afterLoss.planning.proposal,initial.planning.proposal);
      assert.equal(afterLoss.ui.renders,initial.ui.renders,'the occupancy refresh does not require a full HUD render');
      const occupancyQuoteRefreshes=afterLoss.ui.towerPlanQuotes-initial.ui.towerPlanQuotes;
      assert.equal(occupancyQuoteRefreshes,1);

      const unchangedFrames=10;
      await page.evaluate(count=>window.__advancePlanningFrames(count,5),unchangedFrames);
      const unchanged=await stats(page);
      assert.ok(Math.abs(unchanged.elapsed-.15)<1e-8);assert.ok(unchanged.resources>afterLoss.resources);
      assert.equal(unchanged.ui.renders,afterLoss.ui.renders);
      const unchangedQuoteRefreshes=unchanged.ui.towerPlanQuotes-afterLoss.ui.towerPlanQuotes;
      assert.equal(unchangedQuoteRefreshes,0,'ordinary income on unchanged frames does not recompute an already affordable quote');
      assert.equal(await confirm.isEnabled(),true);

      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const cleared=await saved(page);
      assert.equal(cleared.towers.length,0);assert.equal(cleared.tiles[first.y*cleared.width+first.x].slime,0);
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...first});
      await page.locator('#pause-button').tap();await frame(page);
      await confirm.tap();await frame(page);await idle(page);
      const after=await saved(page),[tower]=after.towers;
      assert.equal(after.towers.length,1);assert.equal(tower.type,'bolt');assert.equal(tower.spent,70);
      assert.deepEqual({x:tower.x,y:tower.y},first);assert.ok(Math.abs(cleared.coins-after.coins-70)<1e-8);
      assert.equal((await stats(page)).planning.proposal,null);
      return{occupiedPlanInitiallyBlocked:true,deadOccupantFreedDryTile:true,occupancyRefreshBeforeHud:true,
        unchangedFramesSkipQuotes:true,liveOccupancyPlanConfirmed:true,unchangedFrames,occupancyQuoteRefreshes,
        unchangedQuoteRefreshes,cannonCost:tower.spent,builtTile:{x:tower.x,y:tower.y}};
    },{viewport:{width:390,height:844},controlledClock:true,frameStepMs:0});

    await scenario('a staged ward refreshes when its occupying barrier falls',async page=>{
      const foundryPoint={x:7,y:7};
      await seed(page,{fragileOccupant:first,wardFoundry:foundryPoint});
      await page.locator('#build-planning').check();
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      await page.locator('#battlefield').focus();await page.keyboard.press('Escape');await frame(page);
      await stage(page,foundryPoint,{touch:true});
      const opening=await saved(page),foundry=opening.towers.find(tower=>tower.type==='foundry');
      const barrier=opening.towers.find(tower=>tower.type==='barrier'),index=first.y*opening.width+first.x;
      assert.equal(opening.towers.length,2);assert.equal(barrier.hp,.1);assert.equal(foundry.charges,2);
      assert.equal(opening.tiles[index].slime,0);assert.equal((await stats(page)).selectedTower.id,foundry.id);
      const status=page.locator('#build-plan-status'),confirm=page.locator('#build-plan-confirm');
      const preview=page.locator('#ward-preview-status');
      await page.locator('#deploy-button').tap();await frame(page);
      await stage(page,first,{touch:true});
      const initial=await stats(page);
      assert.equal(initial.phase,'wave');assert.equal(initial.elapsed,0);
      assert.deepEqual(initial.planning.proposal,{type:'ward',...first});
      assert.match(await status.textContent(),/A tower already occupies that tile/);
      assert.equal(await preview.getAttribute('data-eligible'),'false');assert.equal(await confirm.isDisabled(),true);

      await page.evaluate(()=>window.__advancePlanningFrames(1,100));
      const afterLoss=await stats(page);
      assert.ok(Math.abs(afterLoss.elapsed-.1)<1e-8);
      assert.equal(await preview.getAttribute('data-eligible'),'true');
      assert.match(await status.textContent(),/Ready\. Confirm to deploy here/);
      assert.equal(await confirm.isEnabled(),true);
      assert.deepEqual(afterLoss.planning.proposal,initial.planning.proposal);
      assert.equal(afterLoss.ui.renders,initial.ui.renders,'refreshing the staged ward does not require a full HUD render');
      const wardOccupancyQuoteRefreshes=afterLoss.ui.wardPreviewQuotes-initial.ui.wardPreviewQuotes;
      assert.equal(wardOccupancyQuoteRefreshes,1);

      const unchangedFrames=10;
      await page.evaluate(count=>window.__advancePlanningFrames(count,5),unchangedFrames);
      const unchanged=await stats(page);
      assert.ok(Math.abs(unchanged.elapsed-.15)<1e-8);assert.ok(unchanged.resources>afterLoss.resources);
      assert.equal(unchanged.ui.renders,afterLoss.ui.renders);
      const wardUnchangedQuoteRefreshes=unchanged.ui.wardPreviewQuotes-afterLoss.ui.wardPreviewQuotes;
      assert.equal(wardUnchangedQuoteRefreshes,0,'steady income does not require another prepaid ward quote');
      assert.equal(await confirm.isEnabled(),true);

      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const cleared=await saved(page);
      assert.equal(cleared.towers.length,1);assert.equal(cleared.towers[0].id,foundry.id);
      assert.equal(cleared.tiles[index].slime,0);assert.equal(cleared.towers[0].charges,2);
      assert.deepEqual((await stats(page)).planning.proposal,{type:'ward',...first});
      await page.locator('#pause-button').tap();await frame(page);
      await confirm.tap();await frame(page);await idle(page);
      const after=await saved(page),ward=after.towers.find(tower=>tower.type==='ward');
      const wardRemainingCharges=after.towers.find(tower=>tower.id===foundry.id).charges;
      assert.equal(after.towers.length,2);assert.equal(ward.hp,500);assert.equal(ward.maxHp,500);
      assert.deepEqual({x:ward.x,y:ward.y},first);assert.equal(wardRemainingCharges,1);
      assert.equal(after.coins,cleared.coins);assert.equal((await stats(page)).planning.proposal,null);
      return{occupiedWardInitiallyBlocked:true,deadOccupantFreedWardTile:true,wardOccupancyRefreshBeforeHud:true,
        unchangedFramesSkipWardQuotes:true,liveOccupancyWardConfirmed:true,unchangedFrames,wardOccupancyQuoteRefreshes,
        wardUnchangedQuoteRefreshes,wardHp:ward.hp,wardChargesSpent:foundry.charges-wardRemainingCharges,wardRemainingCharges,
        wardCoinsSpent:cleared.coins-after.coins,wardBuiltTile:{x:ward.x,y:ward.y}};
    },{viewport:{width:390,height:844},controlledClock:true,frameStepMs:0});

    await scenario('a held confirmation cannot commit a replacement target',async page=>{
      await seed(page);await prepare(page);await stage(page,first);await page.locator('#build-plan-confirm').scrollIntoViewIfNeeded();await frame(page);
      const before=await saved(page),button=await page.locator('#build-plan-confirm').boundingBox();
      await page.mouse.move(button.x+button.width/2,button.y+button.height/2);await page.mouse.down();
      await page.evaluate(point=>{
        document.querySelector('#jump-column').value=String(point.x+1);document.querySelector('#jump-row').value=String(point.y+1);document.querySelector('#jump-button').click();
        document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      },second);await frame(page);assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...second});
      await page.mouse.up();await frame(page);await idle(page);assert.equal((await saved(page)).towers.length,before.towers.length);assert.equal((await stats(page)).resources,before.coins);
      await page.locator('#build-plan-confirm').click();await frame(page);await idle(page);const after=await saved(page);assert.equal(after.towers.length,before.towers.length+1);assert.deepEqual({x:after.towers.at(-1).x,y:after.towers.at(-1).y},second);
      return{staleHeldTargetRejected:true,freshTargetConfirmed:true};
    });

    await scenario('ordinary tower confirmation requires the displayed draft and a fresh press after pause',async page=>{
      await seed(page);await prepare(page);await stage(page,first,{touch:true});
      const confirm=page.locator('#build-plan-confirm'),status=page.locator('#build-plan-status');
      const opening=await saved(page),before=await battleDigest(page);
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...first});
      assert.equal(await confirm.isEnabled(),true);

      const beforeReveal=await page.evaluate(async point=>{
        const runtime=(await import('./src/main.js')).getRuntimeStats;
        document.querySelector('#jump-column').value=String(point.x+1);document.querySelector('#jump-row').value=String(point.y+1);
        document.querySelector('#jump-button').click();
        document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        const proposal=runtime().planning.proposal,displayed=document.querySelector('#build-plan-status').textContent;
        document.querySelector('#build-plan-confirm').click();
        return{proposal,displayed};
      },second);
      assert.deepEqual(beforeReveal.proposal,{type:'bolt',...second});
      assert.match(beforeReveal.displayed,/Column 9, row 7/,'the same-task retarget still displays the earlier quote');
      await idle(page);
      assert.equal(await battleDigest(page),before,'a confirmation cannot buy a newly staged tower before the quote is shown');
      await frame(page);assert.match(await status.textContent(),/Sprout cannon.*Column 10, row 7.*70 resources/);
      assert.equal(await confirm.isEnabled(),true);

      await confirm.scrollIntoViewIfNeeded();await frame(page);
      const button=await confirm.boundingBox();assert.ok(button);
      await page.mouse.move(button.x+button.width/2,button.y+button.height/2);await page.mouse.down();
      const cycle=await page.evaluate(async()=>{
        const runtime=(await import('./src/main.js')).getRuntimeStats;
        const pause=document.querySelector('#pause-button');
        pause.click();const paused=runtime().paused;
        pause.click();const resumed=runtime();
        return{states:[paused,resumed.paused],proposal:resumed.planning.proposal};
      });
      assert.deepEqual(cycle.states,[true,false]);assert.deepEqual(cycle.proposal,{type:'bolt',...second});
      await frame(page);assert.equal(await confirm.isEnabled(),true);
      await page.mouse.up();await frame(page);await idle(page);
      assert.equal(await battleDigest(page),before,'a held confirmation cannot build through a pause and resume');
      assert.deepEqual((await stats(page)).planning.proposal,cycle.proposal);

      const ordinaryConfirmActivations=100;
      await confirm.click();
      await confirm.evaluate((button,count)=>{for(let index=1;index<count;index++)button.click();},ordinaryConfirmActivations);
      await frame(page);await idle(page);
      const after=await saved(page);
      assert.equal(after.towers.length,1);assert.equal(after.towers[0].type,'bolt');
      const [{x,y}]=after.towers;
      assert.deepEqual({x,y},second);assert.equal(opening.coins-after.coins,70);
      assert.equal((await stats(page)).planning.proposal,null);
      return{ordinaryUndisplayedDraftRejected:true,ordinaryPauseCycleHeldRejected:true,ordinaryPauseCycleRetainedDraft:true,
        ordinaryFreshVisibleConfirmed:true,ordinaryProposalCleared:true,ordinaryPauseCycleStates:cycle.states,
        ordinaryConfirmActivations,ordinaryAcceptedBuilds:after.towers.length,ordinaryPaidCost:opening.coins-after.coins,ordinaryBuiltTile:{x,y}};
    },{viewport:{width:390,height:844},controlledClock:true});

    await scenario('Foundry ward planning holds charges through blocked, canceled and replaced drafts',async page=>{
      const foundryPoint={x:7,y:7};
      await seed(page,{wardFoundry:foundryPoint});
      await page.locator('#build-planning').check();
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      await page.locator('#battlefield').focus();await page.keyboard.press('Escape');await frame(page);
      await stage(page,foundryPoint,{touch:true});
      const opening=await saved(page),foundry=opening.towers[0];
      assert.equal((await stats(page)).selectedTower.id,foundry.id);
      assert.equal(foundry.charges,2);
      const before=await battleDigest(page),deploy=page.locator('#deploy-button');
      const status=page.locator('#build-plan-status'),confirm=page.locator('#build-plan-confirm');
      const cancel=page.locator('#build-plan-cancel');
      async function assertWardPlan(point){
        const plan=(await stats(page)).planning.proposal;
        assert.deepEqual({type:plan?.type,x:plan?.x,y:plan?.y},{type:'ward',...point});
        assert.equal(await status.isVisible(),true);
        assert.match(await status.textContent(),new RegExp(`Column ${point.x+1}, row ${point.y+1}`));
      }
      const replaceDraft=(point,confirmImmediately=false)=>page.evaluate(({point,confirmImmediately})=>{
        document.querySelector('#jump-column').value=String(point.x+1);document.querySelector('#jump-row').value=String(point.y+1);document.querySelector('#jump-button').click();
        document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        const visibleQuote=document.querySelector('#build-plan-status').textContent;
        if(confirmImmediately)document.querySelector('#build-plan-confirm').click();
        return visibleQuote;
      },{point,confirmImmediately});

      await deploy.tap();await frame(page);
      assert.equal(await deploy.getAttribute('aria-pressed'),'true');
      await stage(page,first,{touch:true});await idle(page);
      assert.equal(await battleDigest(page),before,'staging a ward with planning enabled leaves the prepaid stock and board untouched');
      await assertWardPlan(first);
      const copy=await status.textContent();
      assert.match(copy,/500 HP/);assert.match(copy,/\b1 charge\b/);assert.match(copy,/\b2 stored\b/);
      assert.equal(await confirm.textContent(),'Confirm deployment');assert.equal(await confirm.isEnabled(),true);

      await stage(page,blocked,{touch:true});await assertWardPlan(blocked);
      assert.match(await status.textContent(),/clear grass/i);assert.equal(await confirm.isDisabled(),true);
      await confirm.evaluate(button=>button.click());await frame(page);await idle(page);
      assert.equal(await battleDigest(page),before,'an ineligible preview cannot consume a charge');
      await cancel.tap();await frame(page);
      assert.equal((await stats(page)).planning.proposal,null);
      assert.equal(await deploy.getAttribute('aria-pressed'),'true','cancel discards the tile while leaving the Foundry armed');

      await jump(page,first);
      const wardRetargetActivations=100,tapsBefore=(await stats(page)).pointer.taps;
      await page.evaluate(async({first,second,count})=>{
        const tools=await import('./src/camera.js'),runtime=(await import('./src/main.js')).getRuntimeStats();
        const canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
        const camera=tools.createCamera(200,100);tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
        for(let index=0;index<count;index++){
          const point=index%2?first:second,screen=tools.worldToScreen(camera,{x:point.x+.5,y:point.y+.5});
          const sample={bubbles:true,pointerId:71,pointerType:'touch',isPrimary:true,button:0,clientX:bounds.left+screen.x,clientY:bounds.top+screen.y};
          canvas.dispatchEvent(new PointerEvent('pointerdown',{...sample,buttons:1}));
          canvas.dispatchEvent(new PointerEvent('pointerup',{...sample,buttons:0}));
        }
      },{first,second,count:wardRetargetActivations});
      await frame(page);await idle(page);await assertWardPlan(first);
      assert.equal((await stats(page)).pointer.taps-tapsBefore,wardRetargetActivations);
      assert.equal(await battleDigest(page),before,'rapid targeting retains one proposal and spends nothing');

      const undisplayedDraft=await replaceDraft(second,true);
      assert.match(undisplayedDraft,/Column 9, row 7/,'the same-task confirmation still sees the earlier site');
      await frame(page);await idle(page);await assertWardPlan(second);
      assert.equal(await battleDigest(page),before,'a confirmation cannot deploy a revised ward site before its quote is shown');

      await stage(page,first,{touch:true});await assertWardPlan(first);
      await confirm.scrollIntoViewIfNeeded();await frame(page);
      const held=await confirm.boundingBox();assert.ok(held);
      await page.mouse.move(held.x+held.width/2,held.y+held.height/2);await page.mouse.down();
      await replaceDraft(second);
      await frame(page);await assertWardPlan(second);
      const replacement=await confirm.boundingBox();assert.ok(replacement);
      await page.mouse.move(replacement.x+replacement.width/2,replacement.y+replacement.height/2);await page.mouse.up();
      await frame(page);await idle(page);
      assert.equal(await battleDigest(page),before,'a held confirmation cannot deploy a replacement ward');
      await assertWardPlan(second);

      const wardConfirmActivations=100;
      await confirm.evaluate((button,count)=>{for(let index=0;index<count;index++)button.click();},wardConfirmActivations);
      await frame(page);await idle(page);
      const after=await saved(page),wards=after.towers.filter(tower=>tower.type==='ward');
      assert.equal(wards.length,1);
      const [ward]=wards,remaining=after.towers.find(tower=>tower.id===foundry.id).charges;
      assert.deepEqual({x:ward.x,y:ward.y},second);assert.equal(ward.hp,500);assert.equal(ward.maxHp,500);
      assert.equal(foundry.charges-remaining,1);assert.equal(remaining,1);assert.equal(after.coins,opening.coins);
      assert.equal((await stats(page)).planning.proposal,null);
      return{wardPreviewSpendsNothing:true,wardBlockedVisible:true,wardCancelKeepsAiming:true,wardStaleHeldRejected:true,wardUndisplayedDraftRejected:true,
        wardFinalProposalCleared:true,wardRetargetActivations,wardLatestTile:first,wardConfirmActivations,wardAcceptedDeployments:wards.length,
        wardChargesSpent:foundry.charges-remaining,wardRemainingCharges:remaining,wardCoinsSpent:opening.coins-after.coins,wardHp:ward.hp,
        wardDeployedTile:{x:ward.x,y:ward.y}};
    },{viewport:{width:390,height:844}});

    await scenario('a held Space confirmation cannot build a replacement proposal',async page=>{
      await seed(page);await prepare(page);await stage(page,first);await page.locator('#build-plan-confirm').focus();
      const before=await saved(page);await page.keyboard.down('Space');
      await page.evaluate(point=>{
        document.querySelector('#jump-column').value=String(point.x+1);document.querySelector('#jump-row').value=String(point.y+1);document.querySelector('#jump-button').click();
        document.querySelector('#battlefield').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      },second);await frame(page);assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...second});
      await page.keyboard.up('Space');await frame(page);await idle(page);
      assert.equal((await saved(page)).towers.length,before.towers.length,'a stale Space release cannot build the replacement');
      assert.equal((await stats(page)).resources,before.coins);
      await page.locator('#build-plan-confirm').focus();await page.keyboard.press('Space');await frame(page);await idle(page);
      const after=await saved(page);assert.equal(after.towers.length,before.towers.length+1);assert.deepEqual({x:after.towers.at(-1).x,y:after.towers.at(-1).y},second);
      await stage(page,first);await page.locator('#build-plan-confirm').focus();
      await page.keyboard.down('Space');await page.keyboard.down('Control');await page.keyboard.up('Space');await page.keyboard.up('Control');await frame(page);await idle(page);
      assert.equal((await saved(page)).towers.length,after.towers.length,'a modified release does not issue a paid action');
      await page.locator('#build-plan-confirm').evaluate(button=>button.click());await frame(page);await idle(page);
      assert.equal((await saved(page)).towers.length,after.towers.length+1,'a fresh detail-zero activation is not blocked by an old modified key');
      await stage(page,{x:8,y:7});const confirm=page.locator('#build-plan-confirm');
      await confirm.evaluate(button=>button.addEventListener('keydown',event=>{
        event.preventDefault();button.blur();
      },{once:true}));
      await confirm.press('Enter');await frame(page);await idle(page);
      assert.equal((await saved(page)).towers.length,after.towers.length+1,'blur cancels the old Enter press');
      await confirm.evaluate(button=>new Promise(resolve=>setTimeout(()=>{button.click();resolve();},0)));
      await frame(page);await idle(page);
      assert.equal((await saved(page)).towers.length,after.towers.length+2,'a later detail-zero click survives canceled Enter');
      return{staleSpaceReleaseRejected:true,freshSpaceConfirms:true,modifiedReleaseCleared:true,freshDetailZeroWorks:true,blurCancellationExpired:true};
    });

    await scenario('paused keyboard planning is read-only and native Space confirms after resume',async page=>{
      const fixture=await seed(page);await prepare(page,{paused:true});const before=await battleDigest(page);
      await stage(page,first,{keyboard:true});assert.equal((await stats(page)).paused,true);assert.equal(await page.locator('#build-plan-confirm').isDisabled(),true);assert.match(await page.locator('#build-plan-status').textContent(),/Resume before confirming/);assert.equal(await battleDigest(page),before);
      await page.locator('#pause-button').click();await frame(page);assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...first});
      await page.locator('#build-plan-confirm').focus();await page.keyboard.press('Space');await frame(page);await idle(page);
      assert.equal((await stats(page)).paused,false,'Space belongs to the focused button rather than global pause');const after=await saved(page);assert.equal(after.towers.length,1);assert.equal(after.coins,fixture.coins-70);
      return{pausedPreview:true,keyboardStaging:true,nativeSpaceBuilds:true,globalPauseUnaffected:true};
    });

    await scenario('navigation lifecycle and selection boundaries discard plans while preferences and saves persist',async page=>{
      await seed(page);await prepare(page);await stage(page,first);await page.locator('.tower-card[data-type="frost"]').click();await frame(page);assert.equal((await stats(page)).planning.proposal,null);
      await stage(page,first);await page.locator('#build-plan-cancel').click();await frame(page);assert.equal((await stats(page)).planning.proposal,null);
      await stage(page,first);await page.locator('#build-planning').uncheck();await frame(page);assert.equal((await stats(page)).planning.proposal,null);assert.equal(await page.locator('#build-plan-panel').isHidden(),true);await page.locator('#build-planning').check();
      await stage(page,first);await page.locator('#menu-button').click();assert.equal((await stats(page)).planning.proposal,null);await page.locator('#menu-close').click();await frame(page);
      await stage(page,first,{keyboard:true});await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await frame(page);await idle(page);assert.equal((await stats(page)).planning.proposal,null);assert.equal((await stats(page)).paused,true);
      await stage(page,first,{keyboard:true});await page.locator('#save-button').click();assert.equal((await stats(page)).planning.proposal,null);await page.locator('.save-list article').nth(1).getByRole('button',{name:'Save',exact:true}).click();
      await waitForAsync(page,async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{return !!await s.loadSlot(1);}finally{await s.close();}});
      const slot=await saved(page,1);assert.equal(slot.level,2);assert.equal(Object.hasOwn(slot,'buildPlan'),false);assert.equal(Object.hasOwn(slot,'planning'),false);
      await page.locator('#menu-back').click();const epoch=(await stats(page)).runEpoch;await page.getByRole('button',{name:'Main campaign',exact:true}).click();await frame(page);await idle(page);assert.equal((await stats(page)).runEpoch,epoch+1);assert.equal((await stats(page)).planning.proposal,null);assert.equal((await stats(page)).planning.enabled,true);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);assert.equal(await page.locator('#build-planning').isChecked(),true);assert.equal((await stats(page)).planning.proposal,null);assert.equal((await settings(page)).planBuild,true);assert.equal((await saved(page,1)).level,2);
      return{boundaries:['type','cancel','mode','menu','lifecycle','save','run','reload'],savedPreference:true,manualSlot:2,proposalNeverPersisted:true};
    });

    await scenario('hidden defense commands and stale presses cannot change the battle across Home navigation',async page=>{
      await seed(page);await prepare(page,{planning:false});await stage(page,first);await stage(page,first);await idle(page);
      const opening=await saved(page),[tower]=opening.towers,before=await battleDigest(page);
      const upgrade=page.locator('#upgrade-button'),recycle=page.locator('#sell-button'),priority=page.locator('#target-priority');
      const home=page.locator('#base-tab');
      assert.equal((await stats(page)).selectedTower.id,tower.id);
      assert.equal(await upgrade.isEnabled(),true);
      const cost=await page.evaluate(async tower=>(await import('./src/engine.js')).getUpgradeCost(tower),tower);
      assert.ok(Number.isInteger(cost)&&cost>0);

      await home.click();await frame(page);
      assert.equal(await page.locator('#base-panel').isVisible(),true);
      assert.equal((await stats(page)).selectedTower.id,tower.id);
      for(const control of [upgrade,recycle,priority])assert.equal(await control.isHidden(),true);
      // Deliver stale activations directly to the controls after navigation.
      await upgrade.evaluate(button=>button.click());await frame(page);await idle(page);
      assert.equal(await battleDigest(page),before,'a hidden upgrade cannot spend resources');
      await recycle.evaluate(button=>button.click());await frame(page);await idle(page);
      assert.equal(await battleDigest(page),before,'a hidden recycle cannot remove the tower');
      await priority.evaluate(select=>{
        select.value='strongest';
        select.dispatchEvent(new Event('change',{bubbles:true}));
      });await frame(page);await idle(page);
      assert.equal(await battleDigest(page),before,'a hidden priority change cannot issue an order');

      await stage(page,first);
      assert.equal(await page.locator('#defenses-panel').isVisible(),true,'map selection from Home still opens Defenses');
      assert.equal((await stats(page)).selectedTower.id,tower.id);
      await upgrade.scrollIntoViewIfNeeded();await frame(page);
      const bounds=await upgrade.boundingBox();
      assert.ok(bounds,'the selected tower upgrade is visible');
      await upgrade.evaluate(button=>{
        button.dataset.receivedPanelPress='false';
        button.addEventListener('click',event=>{button.dataset.receivedPanelPress=String(event.isTrusted);},{once:true});
      });
      await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();
      // Keep the held pointer in place and return before the next game frame.
      const panels=await page.evaluate(()=>{
        document.querySelector('#base-tab').click();
        const opened=!document.querySelector('#base-panel').hidden;
        document.querySelector('#defenses-tab').click();
        return [opened,!document.querySelector('#defenses-panel').hidden];
      });
      assert.deepEqual(panels,[true,true]);
      await page.mouse.up();await frame(page);await idle(page);
      assert.equal(await upgrade.getAttribute('data-received-panel-press'),'true','Chromium delivered the held activation');
      assert.equal((await stats(page)).selectedTower.id,tower.id);
      assert.equal(await battleDigest(page),before,'a held press across Home cannot upgrade the same tower');

      await upgrade.focus();await page.keyboard.press('Space');await frame(page);await idle(page);
      const upgraded=await saved(page);
      assert.equal(upgraded.towers.length,1);
      assert.equal(upgraded.towers[0].id,tower.id);
      assert.equal(upgraded.towers[0].level,tower.level+1);
      assert.equal(upgraded.coins,opening.coins-cost);
      return{hiddenUpgradeRejected:true,hiddenRecycleRejected:true,hiddenPriorityRejected:true,
        stalePanelPressRejected:true,freshPanelUpgradeAppliedOnce:true,homeMapSelectionRestoresDefenses:true};
    });

    await scenario('an upgrade rechecks the original press at click time across panel and pause changes',async page=>{
      await seed(page);await prepare(page,{planning:false});
      await stage(page,first);await stage(page,first);await idle(page);
      const opening=await saved(page),[tower]=opening.towers,digest=await battleDigest(page);
      const upgrade=page.locator('#upgrade-button');
      assert.equal((await stats(page)).selectedTower.id,tower.id);
      const cost=await page.evaluate(async tower=>(await import('./src/engine.js')).getUpgradeCost(tower),tower);
      const receipts=[];
      for(const [input,trigger,expected] of [
        ['mouse','pointerup','mouse'],['touch','pointerup','touch'],['pause','pointerup','mouse'],
        ['keyboard','keydown','keyboard'],['space','keyup','keyboard'],['refocus','keydown','keyboard'],
      ]){
        // Deliver navigation after the press listeners have seen the release.
        // The browser still generates the native click on the original button.
        await upgrade.evaluate((button,{input,trigger})=>{
          const change=()=>{
            const ids=input==='pause'?['pause-button','pause-button']:['base-tab','defenses-tab'];
            if(input==='refocus')document.getElementById('base-tab').focus();
            for(const id of ids)document.getElementById(id).click();
            if(input==='refocus')button.focus();
          };
          delete button.dataset.receipt;
          button.addEventListener(trigger,change,{once:true});
          button.addEventListener('click',event=>{
            if(event.isTrusted)button.dataset.receipt=event.pointerType||'keyboard';
          },{once:true});
        },{input,trigger});
        if(trigger==='keydown')await upgrade.press('Enter');
        else if(input==='space')await upgrade.press('Space');
        else if(input==='touch')await upgrade.tap();
        else await upgrade.click();
        await frame(page);await idle(page);
        receipts.push(await upgrade.getAttribute('data-receipt'));
        assert.equal(receipts.at(-1),expected,'the browser delivered the original click');
        assert.equal((await stats(page)).paused,false);
        assert.equal(await battleDigest(page),digest,input+' must not spend after a change of view');
      }
      await upgrade.tap();await frame(page);await idle(page);
      const next=await saved(page);
      assert.equal(next.towers.length,1);
      assert.equal(next.towers[0].id,tower.id);
      assert.equal(next.towers[0].level,tower.level+1);
      assert.equal(next.coins,opening.coins-cost);
      const secondCost=await page.evaluate(async t=>(await import('./src/engine.js')).getUpgradeCost(t),next.towers[0]);
      await upgrade.press('Space');await frame(page);await idle(page);
      const final=await saved(page);
      assert.equal(final.towers[0].level,tower.level+2);
      assert.equal(final.coins,next.coins-secondCost);
      return{receipts,lateUpgradeRejected:true,freshTouchChargedOnce:true,lateSpaceRejected:true,refocusedEnterRejected:true,freshSpaceChargedOnce:true,cost};
    },{viewport:{width:390,height:844}});

    await scenario('the default quick build path remains a single map activation',async page=>{
      const fixture=await seed(page);assert.equal(await page.locator('#build-planning').isChecked(),false);await prepare(page,{planning:false});
      await stage(page,first);await idle(page);const after=await saved(page);assert.equal(after.towers.length,1);assert.equal(after.coins,fixture.coins-70);assert.equal((await stats(page)).planning.proposal,null);assert.equal(await page.locator('#build-plan-panel').isHidden(),true);assert.equal((await viewStats(page)).buildPlanVisible,0);
      await stage(page,first);await idle(page);assert.equal((await saved(page)).towers.length,1);assert.equal((await stats(page)).selectedTower.id,after.towers[0].id);
      return{defaultEnabled:false,mapActivationsToBuild:1,cost:70,existingDefenseStillInspectable:true};
    });

    await scenario('bundled planning works offline and reload retains only its preference',async(page,context)=>{
      await seed(page,{offline:true});await prepare(page);await stage(page,first);await idle(page);assert.equal((await settings(page)).planBuild,true);
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();return urls.some(url=>url.endsWith('/src/view.js'))&&urls.some(url=>url.endsWith('/src/engine.js'));});
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);assert.equal((await stats(page)).planning.enabled,true);assert.equal((await stats(page)).planning.proposal,null);assert.equal((await stats(page)).paused,true);
      await prepare(page,{planning:true,paused:true});await stage(page,second,{keyboard:true});assert.equal((await viewStats(page)).buildPlanVisible,1);assert.equal(await page.locator('#build-plan-confirm').isDisabled(),true);
      await page.locator('#build-plan-panel').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'offline-build-planning-390x844.png'),fullPage:true});
      await page.locator('#pause-button').click();await frame(page);await page.locator('#build-plan-confirm').click();await frame(page);await idle(page);assert.equal((await saved(page)).towers.length,1);
      await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);assert.equal((await saved(page)).towers.length,1);assert.equal((await stats(page)).planning.enabled,true);assert.equal((await stats(page)).planning.proposal,null);
      return{offline:true,preferenceSurvivesReload:true,proposalDiscardedOnReload:true,builtDefenderPersists:true};
    },{offline:true,viewport:{width:390,height:844}});

    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),results},null,2)+'\n');
  } finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
