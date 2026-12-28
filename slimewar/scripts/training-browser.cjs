/** Guided-practice acceptance in real Chromium and isolated IndexedDB.
 * Fixtures are written through the public engine/storage modules. The running
 * application exposes copied diagnostics only; no mutable live-state hook is used.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'training-browser');
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};

async function run() {
  const server = http.createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      if(pathname==='/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Guided practice fixture setup</title>');
      const bundled=pathname.startsWith('/bundled/'),base=bundled?path.join(root,'release/site'):root;
      const relative=bundled?pathname.slice('/bundled'.length):pathname;
      const filename=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
      if(!filename.startsWith(base+path.sep))return response.writeHead(403).end();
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
    const frame=page=>page.evaluate(async()=>{
      if(window.__advanceTrainingFrames){
        await import('./src/main.js');
        window.__advanceTrainingFrames(2,0);
        return;
      }
      return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    const stats=page=>page.evaluate(async()=>(await import('./src/main.js')).getRuntimeStats());
    const idle=page=>waitForAsync(page,async()=>{
      const runtime=(await import('./src/main.js')).getRuntimeStats();
      return ['autosave','preferences','slotLoads'].every(key=>!runtime[key]?.pending&&!runtime[key]?.inFlight&&!runtime[key]?.queuedResets);
    });
    const saved=(page,slot=null)=>page.evaluate(async slot=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{return slot===null?await store.loadAuto():await store.loadSlot(slot);}finally{await store.close();}
    },slot);
    const progress=page=>page.evaluate(async()=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{return await store.readProgress();}finally{await store.close();}
    });
    const battleDigest=page=>page.evaluate(async()=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{
        const state=await store.loadAuto(),{session,checkpointAt,events,...battle}=state;
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));
        return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
      }finally{await store.close();}
    });
    const lesson=async(page,id)=>{
      await page.locator('#training-step').selectOption(id);
      await page.evaluate(()=>window.__advanceTrainingFrames?.(2,0));
      // Selection is immediate; its visible lesson is derived on the next frame.
      await waitForAsync(page,async()=>{
        const id=document.querySelector('#training-step').value,runtime=(await import('./src/main.js')).getRuntimeStats();
        const report=runtime.training.report,goal=report?.goals.find(item=>item.id===id)||report?.optionalGoals?.find(item=>item.id===id);
        return runtime.training.lessonId===id&&!!goal&&document.querySelector('#training-title').textContent===goal.title&&document.querySelector('#training-copy').textContent===goal.copy;
      });
      assert.equal(await page.locator('#training-step').inputValue(),id);
    };
    const goal=(runtime,id)=>runtime.training.report.goals.find(item=>item.id===id)||runtime.training.report.optionalGoals?.find(item=>item.id===id);
    async function pause(page,value=true){if((await stats(page)).paused!==value)await page.locator('#pause-button').click();await frame(page);await idle(page);}
    async function menu(page,name){if(!await page.locator('#menu').evaluate(element=>element.open))await page.locator('#menu-button').click();await page.locator('#menu-content').getByRole('button',{name,exact:true}).click();await frame(page);}
    async function seed(page,config={}) {
      await page.goto(origin+'/fixture-seed.html');
      const fixture=await page.evaluate(async config=>{
        const game=await import('/src/engine.js'),water=await import('/src/flood.js');
        const state=game.createLevel(config.level||1,config.mode||'tutorial',13579);state.coins=10_000;
        if(config.friendly&&state.neutral){
          const point={x:state.neutral.x+1,y:state.neutral.y},tile=state.tiles[point.y*state.width+point.x];
          Object.assign(tile,{terrain:'grass',elevation:0,slime:0,slow:0});water.clearFloodDepth(state,tile);
          const result=game.placeTower(state,'barrier',point.x,point.y);if(!result.ok)throw Error(result.reason);
        }
        if(config.wave){const result=game.startWave(state);if(!result.ok)throw Error(result.reason);}
        if(config.elapsed!==undefined){
          state.elapsed=config.elapsed;state.waveTime=config.elapsed%25;state.waveRemaining=25-state.waveTime;state.wave=Math.floor(config.elapsed/25)+1;
          state.flood.growthStep=Math.floor(config.elapsed/15);state.flood.nextGrowthAt=(state.flood.growthStep+1)*15;
          state.flood.growthMultiplier=1;for(let step=1;step<=state.flood.growthStep;step++)state.flood.growthMultiplier+=step/10;
        }
        if(config.hold!==undefined){state.objective.holdTime=config.hold;state.objective.captured=!!config.friendly;}
        if(config.contested&&state.neutral){
          const tile=state.tiles[state.neutral.y*state.width+state.neutral.x-1];
          Object.assign(tile,{terrain:'grass',elevation:0,slime:10,slow:0});water.setFloodDepth(state,tile,10);
          state.objective.contested=true;state.objective.captured=false;state.objective.holdTime=0;
        }
        state.coins=config.coins??1000;state.events=[];
        if(!game.validateState(state))throw Error('Invalid guided practice fixture');
        const store=await(await import('/src/storage.js')).openSaveStore();
        try{await store.writeSettings({quality:360,audio:false,announcements:false});await store.saveAuto(state);}finally{await store.close();}
        localStorage.removeItem('slimewar-emergency');
        return{mode:state.mode,coins:state.coins,core:{...state.core},neutral:state.neutral?{...state.neutral}:null,flood:{x:state.flood.x,y:state.flood.y},elapsed:state.elapsed,hold:state.objective.holdTime};
      },config);
      await page.goto(origin+(config.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await frame(page);await idle(page);
      return fixture;
    }
    async function assertLessonVisible(page,id){
      const runtime=await stats(page),item=goal(runtime,id);
      assert.equal(runtime.training.lessonId,id);assert.equal(await page.locator('#training-step').inputValue(),id);
      assert.equal(await page.locator('#training-title').textContent(),item.title);
      assert.equal(await page.locator('#training-copy').textContent(),item.copy);
      assert.ok((await page.locator('#training-status').textContent()).includes(item.detail),'current lesson feedback matches the copied report');
      return item;
    }
    async function focusPracticeLesson(page,id,control){
      await lesson(page,id);
      const before=await battleDigest(page);
      await page.locator('#training-focus').tap();await frame(page);await idle(page);
      const runtime=await stats(page);
      assert.equal(await battleDigest(page),before,'lesson focus changes only the interface');
      assert.equal(await page.locator(control).evaluate(element=>element===document.activeElement),true);
      return runtime;
    }
    async function battlefieldTilePosition(page,point){
      const canvas=page.locator('#battlefield');
      await canvas.scrollIntoViewIfNeeded();await frame(page);
      return page.evaluate(async point=>{
        const tools=await import('./src/camera.js'),runtime=(await import('./src/main.js')).getRuntimeStats();
        const bounds=document.querySelector('#battlefield').getBoundingClientRect();
        const camera=tools.createCamera(200,100);
        tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
        return tools.worldToScreen(camera,{x:point.x+.5,y:point.y+.5});
      },point);
    }
    async function tapBattlefieldTile(page,point){
      const canvas=page.locator('#battlefield'),position=await battlefieldTilePosition(page,point);
      await canvas.tap({position});await frame(page);await idle(page);
    }
    const checkpointBackend=page=>page.evaluate(async()=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{return store.backend;}finally{await store.close();}
    });
    async function scenario(name,action,options={}) {
      const viewport=options.viewport||{width:1280,height:900};
      const context=await browser.newContext({viewport,hasTouch:viewport.width<500,serviceWorkers:options.offline?'allow':'block'});let page;const errors=[];
      try {
        await context.addInitScript(()=>{window.__trainingUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__trainingUnhandled.push(String(event.reason)));});
        if(options.controlledClock)await context.addInitScript(()=>{
          // Control frame timing without changing the game's real input and render paths.
          const callbacks=new Map();let nextId=0,clock=100;
          window.requestAnimationFrame=callback=>{const id=++nextId;callbacks.set(id,callback);return id;};
          window.cancelAnimationFrame=id=>callbacks.delete(id);
          window.__advanceTrainingFrames=(count,stepMs)=>{
            for(let frame=0;frame<count;frame++){
              clock+=stepMs;
              const pending=[...callbacks.keys()];
              if(!pending.length)throw Error('Guided practice requires an active game frame loop.');
              for(const id of pending){const callback=callbacks.get(id);callbacks.delete(id);if(callback)callback(clock);}
            }
          };
        });
        page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page,context);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
        assert.deepEqual(errors,[],'no uncaught browser exceptions');assert.deepEqual(await page.evaluate(()=>window.__trainingUnhandled),[],'no rejected browser operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
      }catch(error){
        console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({runtime:(await import('./src/main.js')).getRuntimeStats(),training:document.querySelector('#training-panel')?.textContent,menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent})).catch(()=>null),null,2));throw error;
      }finally{await context.close();}
    }

    await scenario('mobile tutorial enters guided practice and observes a real affordable build',async page=>{
      assert.equal(await page.locator('#training-panel').isVisible(),false);
      await page.locator('#menu-content').getByRole('button',{name:'Tutorial',exact:true}).click();
      const referenceTopics=await page.locator('.tutorial-step').count();
      assert.ok(referenceTopics>=13,'full reference topics remain available');
      const pulseLesson=page.locator('.tutorial-step').filter({has:page.getByRole('heading',{name:'Nature’s pulse',exact:true})});
      assert.match(await pulseLesson.textContent(),/2\.2 tiles.*25 active seconds.*Cancel pulse targeting/);
      await page.locator('#menu-content').getByRole('button',{name:'Start practice',exact:true}).click();await frame(page);await idle(page);
      let runtime=await stats(page);assert.equal(runtime.mode,'tutorial');assert.equal(runtime.training.visible,true);assert.equal(runtime.training.report.total,5);
      assert.equal(await page.locator('#training-step option').count(),12);assert.equal(goal(runtime,'build').status,'ready');
      await lesson(page,'build');await page.locator('#training-focus').click();await frame(page);assert.equal((await stats(page)).resources,100,'focusing a lesson spends nothing');
      await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);await idle(page);
      const state=await saved(page);runtime=await stats(page);assert.equal(state.mode,'tutorial');assert.equal(state.towers.length,1);assert.equal(state.coins,30);assert.equal(goal(runtime,'build').status,'complete');
      await assertLessonVisible(page,'build');await page.locator('#training-panel').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'mobile-guided-practice-390x844.png'),fullPage:true});
      assert.deepEqual(await progress(page),{completed:[]});return{practiceMode:true,referenceTopics,pulseLessonVerified:true,goals:5,actualBuildCost:70,campaignUnlocks:0};
    },{viewport:{width:390,height:844}});

    await scenario('optional construction practice uses real touch actions and restores from IndexedDB',async(page,context)=>{
      const opening=await seed(page,{coins:440});
      const ids=['craft-charge','deploy-ward','edit-terrain'];
      const wardPoint={x:7,y:8},terrainPoint={x:9,y:8};
      const step=page.locator('#training-step');
      const openingReport=(await stats(page)).training.report;
      assert.equal(openingReport.total,5);assert.equal(openingReport.completed,0);
      assert.equal(openingReport.recommendedId,'build');
      assert.deepEqual(await step.locator('optgroup[label="Optional construction"] option').evaluateAll(options=>options.map(option=>option.value)),ids);
      const constructionGoals=report=>report.optionalGoals.filter(item=>ids.includes(item.id));
      assert.deepEqual(constructionGoals(openingReport).map(item=>[item.id,item.status]),ids.map(id=>[id,'blocked']));

      const backend=await checkpointBackend(page);
      assert.equal(backend,'indexedDB');
      let readOnlyFocusChecks=0;
      async function focusLesson(id,control){
        const runtime=await focusPracticeLesson(page,id,control);
        readOnlyFocusChecks++;
        return runtime;
      }

      await pause(page,false);
      await lesson(page,'hold');await page.locator('#training-next').tap();await frame(page);
      await assertLessonVisible(page,'craft-charge');
      let runtime=await focusLesson('craft-charge','#battlefield');
      assert.equal(goal(runtime,'craft-charge').buildType,'foundry');
      assert.match(await page.locator('#selection-info').textContent(),/Barrier foundry selected/);
      await tapBattlefieldTile(page,runtime.cursor);
      let state=await saved(page);const foundry=state.towers[0];
      assert.equal(state.towers.length,1);assert.equal(foundry.type,'foundry');
      assert.equal(foundry.spent,180);assert.equal(foundry.charges,0);assert.equal(state.coins,260);
      assert.equal((await assertLessonVisible(page,'craft-charge')).status,'ready');

      runtime=await focusLesson('craft-charge','#craft-one');
      assert.equal(runtime.selectedTower.id,foundry.id);
      assert.equal(await page.locator('#selection-info').textContent(),'Defense selected');
      await page.locator('#craft-one').tap();await frame(page);await idle(page);
      state=await saved(page);assert.equal(state.towers[0].charges,1);assert.equal(state.coins,210);
      const chargesBeforeWard=state.towers[0].charges;
      assert.equal((await assertLessonVisible(page,'craft-charge')).status,'complete');

      runtime=await focusLesson('deploy-ward','#deploy-button');
      assert.equal(goal(runtime,'deploy-ward').status,'ready');
      assert.equal(runtime.selectedTower.id,foundry.id);
      assert.equal(await page.locator('#selection-info').textContent(),'Defense selected','guidance has not entered deployment mode');
      const deploy=page.locator('#deploy-button'),wardPreview=page.locator('#ward-preview-status');
      const battlefield=page.locator('#battlefield'),viewSettings=page.locator('#view-settings');
      const previewVisible=()=>page.evaluate(async()=>(await import('./src/main.js')).getViewStats().wardPreviewVisible);
      const beforeAim=await battleDigest(page);
      async function aimAt(point){
        if(!await viewSettings.evaluate(element=>element.open))await viewSettings.locator('summary').tap();
        await page.locator('#jump-column').fill(String(point.x+1));
        await page.locator('#jump-row').fill(String(point.y+1));
        await page.locator('#jump-button').tap();await frame(page);
      }
      async function assertWardPreview(point,eligible){
        assert.equal(await wardPreview.isVisible(),true);
        assert.equal(await wardPreview.getAttribute('role'),'status');
        assert.equal(await wardPreview.getAttribute('data-column'),String(point.x+1));
        assert.equal(await wardPreview.getAttribute('data-row'),String(point.y+1));
        assert.equal(await wardPreview.getAttribute('data-eligible'),String(eligible));
        assert.equal(await wardPreview.getAttribute('data-charges'),'1');
        const copy=await wardPreview.textContent();
        assert.ok(copy.startsWith(`Prepaid ward preview. Column ${point.x+1}, row ${point.y+1}.`));
        assert.match(copy,eligible?/500 HP\. 1 stored charge\. Ready to deploy\./:/A tower already occupies that tile\./);
        assert.equal(await previewVisible(),1);
      }
      async function assertWardPreviewHidden(){
        assert.equal(await wardPreview.isVisible(),false);
        assert.equal(await previewVisible(),0);
      }
      assert.equal(await wardPreview.count(),1,'ward deployment has a battlefield preview status');
      await aimAt(foundry);
      await deploy.tap();await frame(page);
      assert.equal(await deploy.getAttribute('aria-pressed'),'true');
      assert.equal(await battlefield.evaluate(canvas=>canvas===document.activeElement),true);
      await assertWardPreview(foundry,false);
      for(const [offset,negative,positive] of [[wardPoint.x-foundry.x,'ArrowLeft','ArrowRight'],[wardPoint.y-foundry.y,'ArrowUp','ArrowDown']]){
        for(let step=0;step<Math.abs(offset);step++)await page.keyboard.press(offset<0?negative:positive);
      }
      await frame(page);await assertWardPreview(wardPoint,true);
      assert.equal(await battleDigest(page),beforeAim,'keyboard preview changes no saved ward or balance');

      await deploy.tap();await frame(page);await assertWardPreviewHidden();
      assert.equal(await deploy.getAttribute('aria-pressed'),'false');
      await deploy.tap();await frame(page);await assertWardPreview(wardPoint,true);
      await pause(page,true);await assertWardPreviewHidden();
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      assert.equal((await stats(page)).paused,true);
      assert.equal(await battleDigest(page),beforeAim,'the paid charge survives along with the unchanged board');
      await pause(page,false);await assertWardPreviewHidden();
      assert.equal(await deploy.getAttribute('aria-pressed'),'false');
      await lesson(page,'deploy-ward');

      await aimAt(foundry);await tapBattlefieldTile(page,foundry);
      assert.equal((await stats(page)).selectedTower.id,foundry.id);
      await deploy.tap();await frame(page);await assertWardPreview(foundry,false);
      const position=await battlefieldTilePosition(page,wardPoint),bounds=await battlefield.boundingBox();
      assert.ok(bounds);
      const touch=await context.newCDPSession(page);
      try{
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:bounds.x+position.x,y:bounds.y+position.y}]});
        await frame(page);await idle(page);
        await assertWardPreview(wardPoint,true);
        assert.equal(await deploy.getAttribute('aria-pressed'),'true');
        assert.equal(await battleDigest(page),beforeAim,'holding a touch previews the ward without spending its charge');
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await touch.detach();}
      await frame(page);await idle(page);
      state=await saved(page);const ward=state.towers[1];
      assert.equal(state.towers.length,2);assert.equal(ward.type,'ward');assert.equal(ward.hp,500);
      assert.equal(ward.x,wardPoint.x);assert.equal(ward.y,wardPoint.y);
      assert.equal(state.towers[0].charges,0);assert.equal(state.coins,210);
      const wardChargeConsumed=chargesBeforeWard-state.towers[0].charges;
      await assertWardPreviewHidden();assert.equal(await deploy.getAttribute('aria-pressed'),'false');
      assert.equal((await assertLessonVisible(page,'deploy-ward')).status,'complete');

      runtime=await focusLesson('edit-terrain','#battlefield');
      assert.equal(goal(runtime,'edit-terrain').buildType,'terraform');
      assert.match(await page.locator('#selection-info').textContent(),/Terrain works selected/);
      await tapBattlefieldTile(page,runtime.cursor);
      state=await saved(page);const terrainTower=state.towers[2];
      assert.equal(state.towers.length,3);assert.equal(terrainTower.type,'terraform');
      assert.equal(terrainTower.spent,180);assert.equal(terrainTower.terrainRevision,0);assert.equal(state.coins,30);
      assert.equal((await assertLessonVisible(page,'edit-terrain')).status,'ready');

      runtime=await focusLesson('edit-terrain','#terrain-select');
      assert.equal(runtime.selectedTower.id,terrainTower.id);
      assert.equal(await page.locator('#terrain-select').getAttribute('aria-pressed'),'false');
      await page.locator('#terrain-select').tap();await frame(page);
      await tapBattlefieldTile(page,terrainPoint);
      await focusLesson('edit-terrain','#terrain-review');
      const beforeReview=await battleDigest(page);
      await page.locator('#terrain-review').tap();await frame(page);await idle(page);
      assert.equal(await battleDigest(page),beforeReview,'review leaves the selected height and balance intact');
      assert.match(await page.locator('#terrain-preview').textContent(),/\(10,9\) 0 → 10\. Total 30 resources/);
      assert.equal((await stats(page)).training.report.optionalGoals.find(item=>item.id==='edit-terrain').status,'ready');
      await focusLesson('edit-terrain','#terrain-confirm');
      assert.equal(await page.locator('#terrain-confirmation').isVisible(),true);
      await page.locator('#terrain-confirm').tap();await frame(page);await idle(page);
      state=await saved(page);assert.equal(state.coins,0);assert.equal(state.towers[2].terrainRevision,1);
      assert.equal(state.tiles[terrainPoint.y*state.width+terrainPoint.x].elevation,10);
      assert.equal((await assertLessonVisible(page,'edit-terrain')).status,'complete');
      const finished=await battleDigest(page),expectedReport=(await stats(page)).training.report;

      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      runtime=await stats(page);assert.equal(runtime.mode,'tutorial');assert.equal(runtime.paused,true);
      assert.equal(await battleDigest(page),finished);assert.deepEqual(runtime.training.report,expectedReport);
      const completedAfterReload=constructionGoals(runtime.training.report).filter(item=>item.status==='complete').map(item=>item.id);
      assert.deepEqual(completedAfterReload,ids);assert.equal(runtime.training.report.total,5);
      assert.deepEqual(await progress(page),{completed:[]});
      return{backend,initialBank:opening.coins,finalBank:runtime.resources,coreGoalCount:runtime.training.report.total,
        optionalGoalCount:constructionGoals(runtime.training.report).length,readOnlyFocusChecks,foundryCost:foundry.spent,
        craftCost:ward.spent,wardHp:ward.hp,terrainTowerCost:terrainTower.spent,terrainEditCost:state.towers[2].lastTerrainEdit.result.cost,
        terrainRevision:state.towers[2].terrainRevision,completedAfterReload,campaignUnlocks:0,
        wardKeyboardPreviewed:true,wardBlockedPreviewReported:true,wardHeldTouchReadOnly:true,wardToggleClearsPreview:true,
        wardPauseHidesPreview:true,wardRestoresDisarmed:true,wardReleasedToDeploy:true,wardChargeConsumed};
    },{viewport:{width:390,height:844},controlledClock:true});

    await scenario('optional Barracks practice sets a rally and buys one upgrade through real touch controls',async page=>{
      const opening=await seed(page,{coins:328});
      const ids=['rally-barracks','upgrade-barracks'];
      const stepGroup=page.locator('#training-step optgroup[label="Optional Barracks"] option');
      assert.deepEqual(await stepGroup.evaluateAll(options=>options.map(option=>option.value)),ids);
      let runtime=await stats(page);
      assert.equal(runtime.training.report.total,5);
      assert.equal(runtime.training.report.optionalGoals.length,7);
      assert.equal(runtime.training.report.recommendedId,'build');
      for(const id of ids){assert.equal(goal(runtime,id).status,'blocked');assert.equal(goal(runtime,id).buildType,'barracks');}
      const backend=await checkpointBackend(page);
      assert.equal(backend,'indexedDB');

      let readOnlyFocusChecks=0;
      async function focusLesson(id,control){
        const next=await focusPracticeLesson(page,id,control);
        readOnlyFocusChecks++;
        return next;
      }
      await pause(page,false);
      runtime=await focusLesson('rally-barracks','#battlefield');
      assert.match(await page.locator('#selection-info').textContent(),/Grove barracks selected/);
      await tapBattlefieldTile(page,runtime.cursor);
      const built=await saved(page),barracks=built.towers[0];
      assert.equal(built.towers.length,1);assert.equal(barracks.type,'barracks');
      assert.equal(barracks.spent,160);assert.equal(built.coins,168);
      assert.equal(built.soldiers.length,25);
      assert.deepEqual(built.soldiers.map(soldier=>soldier.deploymentRemaining),Array.from({length:25},(_,i)=>i*5));
      assert.ok(built.soldiers.every(soldier=>soldier.hp===100&&soldier.maxHp===100));
      assert.equal((await assertLessonVisible(page,'rally-barracks')).status,'ready');

      const column=page.locator('#rally-column'),row=page.locator('#rally-row'),setRally=page.locator('#rally-set');
      const preview=page.locator('#rally-preview-status'),focusRoute=page.locator('#focus-rally-preview');
      const mapPick=page.locator('#rally-map-pick'),mapPickStatus=page.locator('#rally-map-pick-status');
      const battlefield=page.locator('#battlefield');
      const previewVisible=()=>page.evaluate(async()=>(await import('./src/main.js')).getViewStats().rallyPreviewVisible);
      const coordinateValues=point=>[String(point.x+1),String(point.y+1)];
      async function editRally(point){
        const [nextColumn,nextRow]=coordinateValues(point);
        await column.fill(nextColumn);await row.fill(nextRow);await frame(page);
      }
      async function assertRoute(point,reachable){
        assert.equal(await preview.count(),1,'rally planning has an accessible preview status');
        assert.equal(await preview.getAttribute('role'),'status');
        assert.equal(await preview.isVisible(),true);
        const [expectedColumn,expectedRow]=coordinateValues(point);
        assert.equal(await preview.getAttribute('data-column'),expectedColumn);
        assert.equal(await preview.getAttribute('data-row'),expectedRow);
        assert.equal(await preview.getAttribute('data-reachable'),String(reachable));
        const location=`Route preview. Column ${expectedColumn}, row ${expectedRow}. `;
        if(reachable){
          assert.equal(await preview.getAttribute('data-steps'),'1');
          assert.equal(await preview.textContent(),`${location}1 step from the barracks.`);
        }else{
          const copy=await preview.textContent();
          assert.ok(copy.startsWith(location));
          assert.match(copy,/Choose a rally point within (?:4|four) tiles of the Barracks\./);
        }
      }
      async function assertMapPick(armed){
        assert.equal(await mapPick.getAttribute('aria-pressed'),String(armed));
        assert.equal(await mapPickStatus.isVisible(),armed);
        if(armed)assert.equal(await mapPickStatus.getAttribute('role'),'status');
      }
      const rallyTarget={x:barracks.x+1,y:barracks.y};
      const revisedTarget={x:barracks.x,y:barracks.y-1};
      const offRange={x:barracks.x+5,y:barracks.y};
      assert.ok(offRange.x<built.width,'the blocked destination is on the battlefield');
      const beforeDraft=await battleDigest(page);
      runtime=await focusLesson('rally-barracks','#rally-column');
      assert.equal(runtime.selectedTower.id,barracks.id);
      assert.deepEqual([await column.inputValue(),await row.inputValue()],coordinateValues(rallyTarget));
      assert.equal((await saved(page)).towers[0].rallyTarget,barracks.rallyTarget,'suggesting coordinates does not issue an order');
      await assertRoute(rallyTarget,true);
      for(const field of [column,row])assert.equal(await field.getAttribute('aria-describedby'),'rally-preview-status');
      assert.equal(await previewVisible(),1);
      assert.equal(await setRally.isEnabled(),true);
      assert.equal(await battleDigest(page),beforeDraft,'previewing the suggested route preserves the checkpoint');

      assert.equal(await mapPick.count(),1,'the Barracks offer a control for choosing a rally on the map');
      await assertMapPick(false);
      await mapPick.tap();await frame(page);await assertMapPick(true);
      await battlefield.focus();
      for(let i=0;i<6;i++)await page.keyboard.press('-');
      await frame(page);
      assert.ok((await stats(page)).camera.zoom<8,'the battlefield is at overview scale');
      await tapBattlefieldTile(page,revisedTarget);
      runtime=await stats(page);
      assert.deepEqual(runtime.cursor,revisedTarget);
      assert.ok(runtime.camera.zoom>=8,'the first overview touch focuses the route tile');
      await assertRoute(rallyTarget,true);await assertMapPick(true);

      await tapBattlefieldTile(page,revisedTarget);
      assert.deepEqual([await column.inputValue(),await row.inputValue()],coordinateValues(revisedTarget));
      await assertRoute(revisedTarget,true);await assertMapPick(true);
      assert.equal(await battleDigest(page),beforeDraft,'drafting a reachable rally by touch preserves the checkpoint');

      await battlefield.focus();
      await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowRight');
      assert.deepEqual((await stats(page)).cursor,rallyTarget);
      await assertRoute(revisedTarget,true);
      await page.keyboard.press('Enter');await frame(page);await idle(page);
      assert.deepEqual([await column.inputValue(),await row.inputValue()],coordinateValues(rallyTarget));
      await assertRoute(rallyTarget,true);await assertMapPick(true);
      assert.equal(await battleDigest(page),beforeDraft,'drafting a rally by keyboard preserves the checkpoint');
      await page.locator('#review-rally-draft').tap();await frame(page);
      assert.equal(await column.evaluate(field=>field===document.activeElement),true);
      await assertRoute(rallyTarget,true);await assertMapPick(true);

      await mapPick.tap();await frame(page);await assertMapPick(false);
      await assertRoute(rallyTarget,true);
      await mapPick.tap();await frame(page);await assertMapPick(true);
      await tapBattlefieldTile(page,offRange);
      await assertRoute(offRange,false);await assertMapPick(true);
      assert.equal(await setRally.isDisabled(),true,'choosing an unreachable tile on the map blocks confirmation');
      assert.equal(await battleDigest(page),beforeDraft,'choosing an unreachable rally preserves the checkpoint');
      await battlefield.focus();await page.keyboard.press('Escape');await frame(page);
      await assertMapPick(false);await assertRoute(offRange,false);

      await editRally(offRange);
      await focusLesson('rally-barracks','#rally-column');
      assert.deepEqual([await column.inputValue(),await row.inputValue()],coordinateValues(offRange),'lesson focus preserves the player draft');
      await assertRoute(offRange,false);
      assert.equal(await setRally.isDisabled(),true);
      await focusRoute.tap();await frame(page);
      assert.deepEqual((await stats(page)).cursor,offRange);
      assert.equal(await previewVisible(),1,'the unreachable marker is drawn after focusing its tile');
      assert.equal(await battleDigest(page),beforeDraft,'reviewing an unreachable route preserves the checkpoint');

      await page.evaluate(()=>window.__advanceTrainingFrames(3,100)); // Let the construction effect expire.
      const draftPairs=30,drawsBeforeDraftBurst=(await stats(page)).render.draws;
      await page.evaluate(({draftPairs,rallyTarget,offRange})=>{
        const fields=[document.querySelector('#rally-column'),document.querySelector('#rally-row')];
        for(let edit=0;edit<draftPairs;edit++){
          const point=edit%2?rallyTarget:offRange;
          const values=[point.x+1,point.y+1];
          fields.forEach((field,index)=>{
            field.value=String(values[index]);field.dispatchEvent(new InputEvent('input',{bubbles:true}));
          });
        }
      },{draftPairs,rallyTarget,offRange});
      await assertRoute(offRange,false);
      assert.equal((await stats(page)).render.draws,drawsBeforeDraftBurst);
      await frame(page);await assertRoute(rallyTarget,true);
      assert.equal((await stats(page)).render.draws,drawsBeforeDraftBurst+1,'one draw shows the final draft after the burst');
      assert.equal(await battleDigest(page),beforeDraft,'rapid drafts preserve the checkpoint');
      assert.equal(await setRally.isEnabled(),true);

      await page.evaluate(({x,y})=>{
        for(const [id,value] of [['rally-column',x+1],['rally-row',y+1]]){
          const field=document.getElementById(id);
          field.value=String(value);
          field.dispatchEvent(new InputEvent('input',{bubbles:true}));
        }
        document.querySelector('#rally-set').click();
      },revisedTarget);
      assert.deepEqual([await column.inputValue(),await row.inputValue()],coordinateValues(revisedTarget));
      await assertRoute(rallyTarget,true);
      await idle(page);
      assert.deepEqual((await saved(page)).towers[0].rallyTarget,barracks.rallyTarget,'a rally cannot be confirmed before its changed destination is displayed');
      assert.equal(await battleDigest(page),beforeDraft,'rejecting the unshown destination preserves the checkpoint');
      await frame(page);await assertRoute(revisedTarget,true);
      assert.equal(await setRally.isEnabled(),true,'the revised route can be confirmed after its preview is displayed');
      await mapPick.tap();await frame(page);await assertMapPick(true);
      await tapBattlefieldTile(page,rallyTarget);await assertRoute(rallyTarget,true);
      assert.equal(await battleDigest(page),beforeDraft,'the final map draft stays read-only until Set rally point');

      await setRally.tap();await frame(page);await idle(page);
      await assertMapPick(false);
      const ordered=await saved(page);
      assert.deepEqual(ordered.towers[0].rallyTarget,rallyTarget);assert.equal(ordered.coins,168);
      const expectedOrder={...built,session:ordered.session,checkpointAt:ordered.checkpointAt,events:ordered.events,towers:[{...barracks,rallyTarget}]};
      assert.deepEqual(ordered,expectedOrder,'setting a rally stores the chosen order without draft or route data');
      assert.equal((await assertLessonVisible(page,'rally-barracks')).status,'complete');
      const orderCheckpoint=await battleDigest(page);
      await page.locator('#tower-grid [data-type="bolt"]').tap();await frame(page);
      assert.equal(await preview.isVisible(),false);assert.equal(await previewVisible(),0);
      assert.equal(await battleDigest(page),orderCheckpoint,'changing selection hides the preview and keeps the order');

      runtime=await focusLesson('upgrade-barracks','#upgrade-button');
      assert.equal(goal(runtime,'upgrade-barracks').status,'ready');
      assert.equal(runtime.selectedTower.id,barracks.id);
      assert.equal(await page.locator('#upgrade-button').textContent(),'Upgrade · 168 resources');
      assert.match(await page.locator('#upgrade-quote').textContent(),/Soldier attack interval 1\.20s → 1\.00s/);
      await page.locator('#upgrade-button').tap();await frame(page);await idle(page);
      const upgraded=await saved(page),tower=upgraded.towers[0];
      assert.equal(upgraded.coins,0);assert.equal(tower.level,2);assert.equal(tower.maxHp,185);
      assert.equal(tower.spent-barracks.spent,168);assert.deepEqual(tower.rallyTarget,rallyTarget);
      assert.deepEqual(upgraded.soldiers,built.soldiers,'Barracks purchase preserves soldier HP, identities and timers');
      assert.equal((await assertLessonVisible(page,'upgrade-barracks')).status,'complete');
      const finished=await battleDigest(page),expectedReport=(await stats(page)).training.report;

      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      runtime=await stats(page);assert.equal(runtime.mode,'tutorial');assert.equal(runtime.paused,true);
      assert.equal(await battleDigest(page),finished);assert.deepEqual(runtime.training.report,expectedReport);
      assert.equal(await preview.isVisible(),false);assert.equal(await previewVisible(),0);
      const completedAfterReload=runtime.training.report.optionalGoals.filter(item=>item.status==='complete').map(item=>item.id);
      assert.deepEqual(completedAfterReload,ids);
      await focusLesson('rally-barracks','#inspector');
      assert.equal(await setRally.isDisabled(),true);
      assert.deepEqual([await column.inputValue(),await row.inputValue()],coordinateValues(rallyTarget));
      await assertRoute(rallyTarget,true);assert.equal(await previewVisible(),1);
      await focusRoute.tap();await frame(page);
      assert.equal((await stats(page)).paused,true);
      assert.equal(await page.locator('#scout-target').textContent(),`Proposed Barracks rally. Column ${rallyTarget.x+1}, row ${rallyTarget.y+1}.`);
      assert.equal(await page.locator('#scout-guidance').textContent(),await preview.textContent());
      assert.equal(await previewVisible(),1);
      assert.equal(await battleDigest(page),finished,'focusing the saved route while paused preserves the checkpoint');
      runtime=await focusLesson('upgrade-barracks','#inspector');
      assert.equal(await page.locator('#upgrade-button').isDisabled(),true);
      assert.equal(await battleDigest(page),finished);
      assert.deepEqual(await progress(page),{completed:[]});
      return{backend,initialBank:opening.coins,finalBank:runtime.resources,coreGoalCount:runtime.training.report.total,
        optionalGoalCount:runtime.training.report.optionalGoals.length,readOnlyFocusChecks,barracksCost:barracks.spent,
        upgradeCost:tower.spent-barracks.spent,towerLevel:tower.level,soldierCount:upgraded.soldiers.length,
        soldierMaxHp:upgraded.soldiers[0].maxHp,soldiersUnchanged:true,rallyTarget,completedAfterReload,campaignUnlocks:0,
        reachableDraftSteps:1,unreachableDraftBlocksOrder:true,previewLeavesCheckpointUnchanged:true,
        selectionClearsPreview:true,restoredSavedRoute:true,checkpointStoresOnlyOrder:true,draftPairs,drawsForDraftBurst:1,
        staleRallyConfirmationRejected:true,mapPickTouchDrafted:true,mapPickKeyboardDrafted:true,mapPickOverviewFocusOnly:true,
        mapPickBlockedDraftRejected:true,mapPickStayedArmed:true,mapPickCanceledWithEscape:true,mapPickCanceledWithButton:true,
        mapPickSetEndsMode:true,mapPickSavedUnchangedBeforeSet:true,mapPickReviewFocusesColumn:true};
    },{viewport:{width:390,height:844},controlledClock:true});

    await scenario('optional targeting practice sets and restores a tower priority through normal controls',async page=>{
      await seed(page,{coins:100});
      const id='set-target-priority';
      const optionalGroup=page.locator('#training-step optgroup[label="Optional targeting"] option');
      assert.deepEqual(await optionalGroup.evaluateAll(options=>options.map(option=>option.value)),[id]);
      const opening=await stats(page),openingGoal=goal(opening,id);
      assert.equal(opening.training.report.total,5);
      assert.equal(opening.training.report.optionalGoals.length,7);
      assert.equal(opening.training.report.recommendedId,'build');
      assert.equal(openingGoal.status,'blocked');assert.equal(openingGoal.buildType,'bolt');
      assert.equal(openingGoal.title,'Set an attack tower priority');
      const priorities=[['home','Nearest the home'],['strongest','Strongest Flood'],['weakest','Weakest Flood'],['source','Flood source first']];
      for(const [,label] of priorities)assert.ok(openingGoal.copy.includes(label),`lesson explains ${label}`);
      assert.match(openingGoal.copy,/falls back to Nearest the home/);
      const backend=await checkpointBackend(page);
      assert.equal(backend,'indexedDB');

      let readOnlyFocusChecks=0;
      async function focusLesson(control){
        const current=await focusPracticeLesson(page,id,control);
        readOnlyFocusChecks++;
        return current;
      }
      await pause(page,false);
      const building=await focusLesson('#battlefield');
      assert.match(await page.locator('#selection-info').textContent(),/Sprout cannon selected/);
      assert.equal((await saved(page)).towers.length,0);
      await tapBattlefieldTile(page,building.cursor);
      const built=await saved(page),tower=built.towers[0];
      assert.equal(built.towers.length,1);assert.equal(tower.type,'bolt');
      assert.equal(tower.spent,70);assert.equal(built.coins,30);
      assert.equal((await assertLessonVisible(page,id)).status,'ready');

      const selected=await focusLesson('#target-priority'),priority=page.locator('#target-priority');
      assert.equal(selected.selectedTower.id,tower.id);
      assert.deepEqual(await priority.locator('option').evaluateAll(options=>options.map(option=>[option.value,option.textContent])),priorities);
      const defaultPriority=await priority.inputValue(),selectedPriorities=[];
      assert.equal(defaultPriority,'home');
      for(const [value,label] of priorities.slice(1)){
        await priority.press('ArrowDown');await frame(page);await idle(page);
        assert.equal(await priority.inputValue(),value);
        const durable=await saved(page);
        assert.equal(durable.towers[0].targetPriority,value);
        assert.equal(durable.coins,30);
        const observation=await assertLessonVisible(page,id);
        assert.equal(observation.status,'complete');assert.ok(observation.detail.includes(label));
        selectedPriorities.push(value);
      }
      const finished=await battleDigest(page),expectedReport=(await stats(page)).training.report;

      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      const restored=await stats(page);
      assert.equal(restored.mode,'tutorial');assert.equal(restored.paused,true);
      assert.equal(await battleDigest(page),finished);
      assert.deepEqual(restored.training.report,expectedReport);
      assert.deepEqual(restored.training.report.optionalGoals.filter(item=>item.status==='complete').map(item=>item.id),[id]);
      const inspected=await focusLesson('#inspector');
      assert.equal(inspected.selectedTower.id,tower.id);assert.equal(await priority.isDisabled(),true);
      const restoredPriority=await priority.inputValue();
      assert.equal(restoredPriority,'source');

      await pause(page,false);await focusLesson('#target-priority');
      await priority.press('Home');await frame(page);await idle(page);
      assert.equal((await saved(page)).towers[0].targetPriority,'home');
      assert.equal((await assertLessonVisible(page,id)).status,'ready');
      assert.deepEqual(await progress(page),{completed:[]});
      return{backend,coreGoalCount:restored.training.report.total,optionalGoalCount:restored.training.report.optionalGoals.length,
        readOnlyFocusChecks,towerCost:tower.spent,defaultPriority,selectedPriorities,restoredPriority,reopenedAfterReset:true,campaignUnlocks:0};
    },{viewport:{width:390,height:844}});

    await scenario('optional pulse practice follows a real cast through pause, reload and recharge',async(page,context)=>{
      const id='cast-pulse',control=page.locator('#pulse-button'),previewStatus=page.locator('#pulse-preview-status');
      const advance=(count,stepMs)=>page.evaluate(({count,stepMs})=>window.__advanceTrainingFrames(count,stepMs),{count,stepMs});
      const previewVisible=page=>page.evaluate(async()=>(await import('./src/main.js')).getViewStats().pulsePreviewVisible);
      let readOnlyFocusChecks=0;
      async function focusLesson(selector){
        const runtime=await focusPracticeLesson(page,id,selector);
        readOnlyFocusChecks++;
        return runtime;
      }
      async function aimAt(point){
        const settings=page.locator('#view-settings');
        if(!await settings.evaluate(element=>element.open))await settings.locator('summary').tap();
        await page.locator('#jump-column').fill(String(point.x+1));
        await page.locator('#jump-row').fill(String(point.y+1));
        await page.locator('#jump-button').click();await frame(page);
      }
      async function assertPreview(point,affected){
        assert.equal(await previewStatus.isVisible(),true);
        assert.equal(await previewStatus.getAttribute('data-column'),String(point.x+1));
        assert.equal(await previewStatus.getAttribute('data-row'),String(point.y+1));
        assert.equal(await previewStatus.getAttribute('data-affected'),String(affected));
        const countCopy=affected===0?'No Flood here. Casting still takes 25s to recharge.':`${affected} Flood ${affected===1?'tile':'tiles'} in range.`;
        assert.equal(await previewStatus.textContent(),`Pulse preview. Column ${point.x+1}, row ${point.y+1}. ${countCopy} Hold to preview. Release or press Enter to cast.`);
        assert.equal(await previewVisible(page),1);
      }
      async function assertPreviewHidden(){
        assert.equal(await previewStatus.isVisible(),false);
        assert.equal(await previewVisible(page),0);
      }
      const previewFromSave=point=>page.evaluate(async point=>{
        const game=await import('./src/engine.js');
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{return game.previewPulse(await store.loadAuto(),point.x,point.y);}finally{await store.close();}
      },point);
      await page.locator('#menu-content').getByRole('button',{name:'Tutorial',exact:true}).tap();
      await page.locator('#menu-content').getByRole('button',{name:'Start practice',exact:true}).tap();
      await frame(page);await idle(page);
      const backend=await checkpointBackend(page);
      assert.equal(backend,'indexedDB');
      const options=page.locator('#training-step optgroup[label="Optional pulse"] option');
      assert.deepEqual(await options.evaluateAll(nodes=>nodes.map(option=>option.value)),[id]);
      const opening=await focusLesson('#start-button'),openingGoal=goal(opening,id);
      assert.equal(opening.mode,'tutorial');assert.equal(opening.phase,'build');
      assert.equal(opening.training.report.total,5);assert.equal(opening.training.report.optionalGoals.length,7);
      assert.equal(openingGoal.status,'blocked');assert.equal(openingGoal.target,'start');
      assert.match(openingGoal.copy,/2\.2 tiles.*25 active seconds/);
      assert.equal(await control.isDisabled(),true);

      await page.locator('#start-button').tap();await frame(page);await idle(page);
      const started=await saved(page),readyGoal=await assertLessonVisible(page,id);
      assert.equal(started.phase,'wave');assert.equal(started.elapsed,0);
      assert.equal(readyGoal.status,'ready');assert.equal(readyGoal.target,'pulse-patch');
      const pulseTarget=readyGoal.point;
      const tileAt=state=>state.tiles[pulseTarget.y*state.width+pulseTarget.x];
      assert.ok(tileAt(started).slime>0,'the lesson points at real Flood');
      assert.ok(pulseTarget.x!==started.flood.x||pulseTarget.y!==started.flood.y,'the suggested tile is separate from the source');

      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const scouted=await focusLesson('#battlefield');
      assert.equal(scouted.paused,true);assert.deepEqual(scouted.cursor,pulseTarget);
      assert.equal(await page.locator('#pause-overlay').evaluate(element=>element.classList.contains('scout-preview')),true);
      assert.equal(await page.locator('#scout-target').textContent(),`Practice pulse target. Column ${pulseTarget.x+1}, row ${pulseTarget.y+1}.`);
      assert.equal(await control.isDisabled(),true);
      assert.equal(await control.getAttribute('aria-pressed'),'false');
      await page.locator('#resume-button').tap();await frame(page);await idle(page);
      const active=await focusLesson('#battlefield');
      assert.equal(active.paused,false);assert.deepEqual(active.cursor,pulseTarget);
      assert.equal(await control.getAttribute('aria-pressed'),'false','lesson focus leaves the real pulse control unarmed');

      const beforeAim=await battleDigest(page);
      await control.tap();await frame(page);
      assert.equal(await control.getAttribute('aria-pressed'),'true');
      assert.equal(await previewStatus.count(),1,'pulse aiming has a battlefield preview status');
      const expected=await previewFromSave(pulseTarget);
      assert.ok(expected.affected.length>0);
      await assertPreview(pulseTarget,expected.affected.length);
      const cursorLeft={x:pulseTarget.x-1,y:pulseTarget.y};
      const leftPreview=await previewFromSave(cursorLeft);
      await page.keyboard.press('ArrowLeft');await frame(page);
      await assertPreview(cursorLeft,leftPreview.affected.length);
      await page.keyboard.press('ArrowRight');await frame(page);
      await assertPreview(pulseTarget,expected.affected.length);

      const emptyTarget={x:199,y:99};
      assert.equal((await previewFromSave(emptyTarget)).affected.length,0);
      await aimAt(emptyTarget);await assertPreview(emptyTarget,0);
      assert.equal(await battleDigest(page),beforeAim,'keyboard and empty-area aim leave the saved battle untouched');

      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      await assertPreviewHidden();
      await page.locator('#resume-button').tap();await frame(page);await idle(page);
      await assertPreview(emptyTarget,0);
      await control.tap();await frame(page);await assertPreviewHidden();
      assert.equal(await control.getAttribute('aria-pressed'),'false');
      assert.equal(await battleDigest(page),beforeAim,'cancelling targeting preserves the saved battle');

      await control.tap();await frame(page);await assertPreview(emptyTarget,0);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      assert.equal((await stats(page)).paused,true);
      assert.equal(await control.getAttribute('aria-pressed'),'false');
      await assertPreviewHidden();
      assert.equal(await battleDigest(page),beforeAim,'a restored run retains the battle without restoring the armed view');
      await page.locator('#resume-button').tap();await frame(page);await idle(page);
      await lesson(page,id);await aimAt(pulseTarget);

      await control.tap();await frame(page);
      await page.keyboard.press('ArrowLeft');await frame(page);
      await assertPreview(cursorLeft,leftPreview.affected.length);
      const position=await battlefieldTilePosition(page,pulseTarget),canvasBounds=await page.locator('#battlefield').boundingBox();
      assert.ok(canvasBounds);
      const touch=await context.newCDPSession(page);
      try{
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:canvasBounds.x+position.x,y:canvasBounds.y+position.y}]});
        await frame(page);
        await assertPreview(pulseTarget,expected.affected.length);
        assert.equal(await control.getAttribute('aria-pressed'),'true');
        assert.equal(await battleDigest(page),beforeAim,'holding a touch only previews the pulse');
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await touch.detach();}
      await frame(page);await idle(page);
      const cast=await saved(page);
      assert.equal(tileAt(cast).slime,0);assert.equal(cast.flood.hp,started.flood.hp);
      assert.equal(cast.purgeCooldown,25);assert.equal(cast.elapsed,0);
      const changed=started.tiles.flatMap((tile,index)=>tile.slime!==cast.tiles[index].slime?[index]:[]);
      const projected=expected.affected.map(tile=>tile.y*started.width+tile.x);
      assert.equal(await page.locator('#notification').textContent(),`Pulse cleared ${changed.length} Flood ${changed.length===1?'tile':'tiles'}.`);
      assert.deepEqual(changed,projected,'the actual cast affects exactly the previewed Flood tiles');
      await assertPreviewHidden();
      assert.equal(await control.getAttribute('aria-pressed'),'false');
      assert.equal(await control.isDisabled(),true);
      const cooling=await assertLessonVisible(page,id);
      assert.equal(cooling.status,'complete');assert.equal(cooling.target,'pulse-control');
      assert.match(cooling.detail,/25 active seconds remaining/);
      await focusLesson('#defenses-tab');

      await advance(3,100);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const checkpoint=await saved(page),beforeReload=await battleDigest(page);
      assert.ok(Math.abs(checkpoint.purgeCooldown-24.7)<1e-8);
      assert.ok(Math.abs(checkpoint.elapsed-.3)<1e-8);
      await advance(15,100);
      assert.equal((await stats(page)).elapsed,checkpoint.elapsed);
      assert.equal((await saved(page)).purgeCooldown,checkpoint.purgeCooldown);
      assert.equal(await battleDigest(page),beforeReload);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      const paused=(await stats(page)).paused,restored=await saved(page);
      assert.equal(paused,true);assert.equal(await battleDigest(page),beforeReload);
      assert.equal(restored.purgeCooldown,checkpoint.purgeCooldown);assert.equal(restored.elapsed,checkpoint.elapsed);
      await focusLesson('#defenses-tab');
      assert.equal((await assertLessonVisible(page,id)).status,'complete');
      assert.equal(await control.isDisabled(),true);

      await page.locator('#resume-button').tap();await frame(page);await idle(page);
      await advance(246,100);
      const elapsedBeforeReady=(await stats(page)).elapsed;
      assert.ok(Math.abs(elapsedBeforeReady-24.9)<1e-8);
      assert.equal(await control.isDisabled(),true);
      assert.match((await assertLessonVisible(page,id)).detail,/1 active second remaining/);
      await advance(1,100);
      const elapsedAtReady=(await stats(page)).elapsed;
      assert.ok(Math.abs(elapsedAtReady-25)<1e-8);
      assert.equal(await control.isEnabled(),true);
      assert.equal((await assertLessonVisible(page,id)).status,'ready');
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      assert.equal((await saved(page)).purgeCooldown,0);
      await page.locator('#resume-button').tap();await frame(page);
      await control.tap();await frame(page);
      await aimAt(emptyTarget);await assertPreview(emptyTarget,0);
      await page.locator('#battlefield').focus();
      await page.keyboard.press('Enter');await frame(page);await idle(page);
      assert.equal(await page.locator('#notification').textContent(),'Pulse hit no Flood. Recharging for 25s.');
      assert.equal((await saved(page)).purgeCooldown,25);
      await assertPreviewHidden();
      assert.deepEqual(await progress(page),{completed:[]});
      return{backend,coreGoalCount:opening.training.report.total,optionalGoalCount:opening.training.report.optionalGoals.length,
        readOnlyFocusChecks,pulseTarget,castCooldown:cast.purgeCooldown,savedCooldown:Number(checkpoint.purgeCooldown.toFixed(1)),restoredCooldown:Number(restored.purgeCooldown.toFixed(1)),
        elapsedBeforeReady:Number(elapsedBeforeReady.toFixed(1)),elapsedAtReady:Number(elapsedAtReady.toFixed(1)),restoredBattleUnchanged:true,
        clearedPatch:true,sourceHpUnchanged:true,pausedTimerFrozen:true,reopenedAfterRecharge:true,campaignUnlocks:0,
        keyboardPreview:true,emptyPreview:true,pauseHidesPreview:true,cancelHidesPreview:true,armedReloadClearsPreview:true,touchHoldPreview:true,
        previewMatchesCast:true,previewAffectedCount:expected.affected.length};
    },{viewport:{width:390,height:844},controlledClock:true});

    await scenario('starting defense and five active seconds update income guidance while pause freezes it',async page=>{
      const fixture=await seed(page);await pause(page,false);await lesson(page,'start');await page.locator('#training-focus').click();await frame(page);
      assert.equal(await page.locator('#start-button').evaluate(element=>element===document.activeElement),true,'start lesson focuses the real start control');
      await page.keyboard.press('Enter');await frame(page);
      await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.elapsed>=5;});await pause(page);
      const runtime=await stats(page);assert.equal(goal(runtime,'start').status,'complete');assert.equal(goal(runtime,'income').status,'complete');assert.ok(runtime.resources>fixture.coins);
      await lesson(page,'income');await assertLessonVisible(page,'income');const before=await battleDigest(page),elapsed=runtime.elapsed,bank=runtime.resources;
      await page.evaluate(()=>new Promise(resolve=>{let frames=0;function next(){if(++frames===60)resolve();else requestAnimationFrame(next);}requestAnimationFrame(next);}));
      assert.equal((await stats(page)).elapsed,elapsed);assert.equal((await stats(page)).resources,bank);assert.equal(await battleDigest(page),before);
      return{startControlNativeKeyboard:true,activeElapsed:elapsed,incomeObserved:true,pausedClockAndBankUnchanged:true};
    });

    await scenario('paused objective navigation and native guidance toggles preserve the battle',async page=>{
      const fixture=await seed(page,{wave:true,elapsed:6});const before=await battleDigest(page),bank=(await stats(page)).resources;
      await lesson(page,'occupy');await page.locator('#training-focus').focus();await page.keyboard.press('Space');await frame(page);
      const centered=await page.evaluate(async point=>{
        const tools=await import('./src/camera.js'),runtime=(await import('./src/main.js')).getRuntimeStats(),canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
        const camera=tools.createCamera(200,100);tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
        const p=tools.worldToScreen(camera,{x:point.x+.5,y:point.y+.5});return p.x>=0&&p.x<=bounds.width&&p.y>=0&&p.y<=bounds.height;
      },fixture.neutral);assert.ok(centered,'the actual neutral node is visible after focusing');
      // A lesson can change wrapping above the Canvas without a scroll/resize.
      // Its fresh bounds must be available for hover and wheel anchors.
      await lesson(page,'income');await lesson(page,'hold');await frame(page);
      const expectedHover=await page.evaluate(async()=>{
        const main=await import('./src/main.js'),tools=await import('./src/camera.js'),runtime=main.getRuntimeStats(),canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
        const camera=tools.createCamera(200,100);tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
        const local={x:bounds.width*.57,y:bounds.height*.43},world=tools.screenToWorld(camera,local);
        canvas.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:67,pointerType:'mouse',isPrimary:true,buttons:0,clientX:bounds.left+local.x,clientY:bounds.top+local.y}));
        return{x:Math.floor(world.x),y:Math.floor(world.y)};
      });await frame(page);assert.deepEqual((await stats(page)).cursor,expectedHover,'hover uses bounds after lesson wrapping changes');
      await page.locator('#pan-button').click();await frame(page);
      const expectedCamera=await page.evaluate(async()=>{
        const runtime=(await import('./src/main.js')).getRuntimeStats(),tools=await import('./src/camera.js'),canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
        const camera=tools.createCamera(200,100);tools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
        const local={x:bounds.width*.63,y:bounds.height*.47},event=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-60,clientX:bounds.left+local.x,clientY:bounds.top+local.y});
        // WheelEvent can round legacy MouseEvent client coordinates. Compare
        // the actual delivered anchor rather than the unrounded constructor input.
        tools.zoomCamera(camera,camera.zoom*Math.exp(.12),{x:event.clientX-bounds.left,y:event.clientY-bounds.top});canvas.dispatchEvent(event);
        return{x:camera.x,y:camera.y,zoom:camera.zoom};
      });await frame(page);const actualCamera=(await stats(page)).camera;for(const key of ['x','y','zoom'])assert.ok(Math.abs(actualCamera[key]-expectedCamera[key])<1e-8,`wheel preserves its actual map anchor: ${key}; actual=${JSON.stringify(actualCamera)} expected=${JSON.stringify(expectedCamera)}`);
      await page.locator('#pan-button').click();await frame(page);
      await page.evaluate(()=>{const select=document.querySelector('#training-step');select.value='occupy';select.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#training-focus').click();});await frame(page);assert.equal((await stats(page)).training.lessonId,'occupy');
      await page.locator('#training-toggle').focus();await page.keyboard.press('Space');await frame(page);assert.equal(await page.locator('#training-panel').isVisible(),false);
      await page.locator('#training-toggle').focus();await page.keyboard.press('Space');await frame(page);assert.equal(await page.locator('#training-panel').isVisible(),true);
      assert.equal((await stats(page)).training.lessonId,'occupy');assert.equal((await stats(page)).paused,true);assert.equal((await stats(page)).resources,bank);assert.equal(await battleDigest(page),before);
      return{nativeSpaceFocus:true,actualNeutral:fixture.neutral,optionalGuidance:true,pausedBattleUnchanged:true};
    });

    await scenario('capture presence contest and a normal thirty-second outcome retain existing rules',async page=>{
      await seed(page,{wave:true,elapsed:12.5,hold:12.5,friendly:true});await lesson(page,'occupy');assert.equal((await assertLessonVisible(page,'occupy')).status,'complete');
      await lesson(page,'hold');let item=await assertLessonVisible(page,'hold');assert.match(item.copy+' '+item.detail,/30/);assert.equal(item.status,'ready');
      await seed(page,{wave:true,elapsed:12.5,friendly:true,contested:true});await lesson(page,'hold');item=await assertLessonVisible(page,'hold');assert.match(item.copy+' '+item.detail,/contest|interrupt|Flood/i);assert.equal((await saved(page)).objective.holdTime,0);
      await seed(page,{wave:true,elapsed:29.8,hold:29.8,friendly:true});await pause(page,false);
      await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.phase==='won';});await idle(page);
      const runtime=await stats(page);assert.equal(goal(runtime,'hold').status,'complete');assert.match(runtime.training.report.summary,/won|complete|secured/i);assert.deepEqual(await progress(page),{completed:[]});
      assert.equal(await page.getByRole('button',{name:'Next campaign level',exact:true}).count(),0,'practice victory offers no campaign advancement');
      return{friendlyPresenceDetected:true,contestedHoldResets:true,requiredHold:30,normalCaptureWin:true,campaignUnlocks:0};
    });

    await scenario('manual save loading and reload reconstruct guidance without stored lesson history',async page=>{
      await seed(page,{wave:true,elapsed:6,hold:4,friendly:true});const expected=(await stats(page)).training.report;await lesson(page,'hold');
      await page.locator('#save-button').click();await page.locator('.save-list article').nth(2).getByRole('button',{name:'Save',exact:true}).click();
      await waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return(await store.loadSlot(2))?.mode==='tutorial';}finally{await store.close();}});
      await page.locator('.save-list article').nth(2).getByRole('button',{name:'Load',exact:true}).click();await page.locator('#menu-content').getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);await idle(page);
      assert.equal((await stats(page)).mode,'tutorial');assert.equal((await stats(page)).paused,true);assert.deepEqual((await stats(page)).training.report,expected);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);const runtime=await stats(page);assert.equal(runtime.training.visible,true);assert.equal(runtime.paused,true);assert.deepEqual(runtime.training.report,expected);
      assert.equal((await saved(page,2)).elapsed,6);assert.equal(await page.locator('#training-step option').count(),12);assert.deepEqual(await progress(page),{completed:[]});
      return{manualSlot:3,slots:10,derivedReportRestored:true,lessonChoiceIsEphemeral:true,pausedReload:true};
    });

    await scenario('legacy source tutorials explain their real objective and campaign hides guidance',async page=>{
      const fixture=await seed(page,{level:2,wave:true});assert.equal(fixture.neutral,null);await lesson(page,'occupy');
      const item=await assertLessonVisible(page,'occupy');assert.equal(item.status,'blocked');assert.match(item.copy+' '+item.detail,/source|central|flag/i);
      const before=await battleDigest(page);await page.locator('#training-focus').click();await frame(page);assert.equal(await battleDigest(page),before);
      await menu(page,'Main campaign');await frame(page);await idle(page);let runtime=await stats(page);assert.equal(runtime.mode,'campaign');assert.equal(runtime.training.report,null);assert.equal(await page.locator('#training-panel').isVisible(),false);assert.equal(await page.locator('#training-toggle').isVisible(),false);
      await menu(page,'Tutorial');await page.locator('#menu-content').getByRole('button',{name:'Start practice',exact:true}).click();await frame(page);assert.equal((await stats(page)).training.visible,true);assert.equal((await stats(page)).level,1);
      return{legacyDestroyTutorial:true,missingFlagHandled:true,campaignPanelHidden:true,freshTutorialCanRestart:true};
    });

    await scenario('rapid lesson navigation coalesces focus work and detached reference controls remain stale',async page=>{
      await seed(page,{wave:true,elapsed:6});await lesson(page,'occupy');await frame(page);await idle(page);const before=await battleDigest(page);
      const burst=await page.evaluate(async()=>{
        const main=await import('./src/main.js'),before=main.getRuntimeStats(),button=document.querySelector('#training-focus');
        for(let index=0;index<100;index++)button.click();const after=main.getRuntimeStats();
        return{requests:after.training.focusRequests-before.training.focusRequests,flushes:after.training.focusFlushes-before.training.focusFlushes,coalesced:after.training.focusCoalesced-before.training.focusCoalesced,uiRenders:after.ui.renders-before.ui.renders,maxPending:after.training.maxPending};
      });assert.equal(burst.requests,100);assert.equal(burst.flushes,0);assert.ok(burst.coalesced>=99);assert.equal(burst.maxPending,1);assert.ok(burst.uiRenders<=1);await frame(page);
      await page.locator('#training-step').evaluate(select=>{for(let index=0;index<100;index++){select.value=index%2?'hold':'income';select.dispatchEvent(new Event('change',{bubbles:true}));}});await frame(page);await assertLessonVisible(page,'hold');assert.equal(await battleDigest(page),before);
      await page.locator('#training-reference').click();const stale=await page.locator('#menu-content').getByRole('button',{name:'Start practice',exact:true}).elementHandle();
      await page.locator('#menu-back').click();await page.locator('#menu-content').getByRole('button',{name:'Main campaign',exact:true}).click();await frame(page);await idle(page);const campaign=await stats(page);
      await stale.evaluate(button=>button.click());await frame(page);assert.equal((await stats(page)).runEpoch,campaign.runEpoch);assert.equal((await stats(page)).mode,'campaign');assert.equal((await stats(page)).resources,100);assert.equal(await page.locator('#training-panel').isVisible(),false);
      return{focusActivations:100,...burst,latestLesson:'hold',battleUnchanged:true,detachedReferenceRejected:true};
    });

    await scenario('bundled guidance and full tutorial reference survive offline reload',async(page,context)=>{
      await seed(page,{wave:true,elapsed:6,friendly:true,hold:4,offline:true});
      await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();return urls.some(url=>url.endsWith('/src/training.js'));});
      const expected=(await stats(page)).training.report;await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);
      assert.equal((await stats(page)).training.visible,true);assert.equal((await stats(page)).paused,true);assert.deepEqual((await stats(page)).training.report,expected);
      await lesson(page,'occupy');await page.locator('#training-focus').click();await frame(page);await assertLessonVisible(page,'occupy');await page.locator('#training-reference').click();
      const fullReferenceTopics=await page.locator('.tutorial-step').count();
      assert.ok(fullReferenceTopics>=13);
      assert.equal(await page.getByRole('heading',{name:'Nature’s pulse',exact:true}).isVisible(),true);
      await page.locator('#menu-content').getByRole('button',{name:'Start practice',exact:true}).click();await frame(page);assert.equal((await stats(page)).training.visible,true);
      return{offline:true,trainingModuleCached:true,derivedStateRestored:true,fullReferenceTopics,pulseLessonVerified:true};
    },{offline:true,viewport:{width:390,height:844}});

    assert.equal(results.length,12);
    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),results},null,2)+'\n');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
