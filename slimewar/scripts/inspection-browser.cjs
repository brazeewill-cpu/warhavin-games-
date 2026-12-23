/** Read-only tactical inspection and landmark navigation in real Chromium.
 * BASELINE_CURSOR=1 measures the 0.10.0 stale-cursor defect without applying
 * new expectations. SLIMEWAR_ROOT selects the checkout served by this harness.
 */
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const {waitForAsync}=require('./await-browser.cjs');
const flagRecovery=require('./flag-recovery-browser.cjs');
const battleNavigation=require('./battle-navigation-browser.cjs');
const root=path.resolve(process.env.SLIMEWAR_ROOT||path.join(__dirname,'..'));
const output=path.resolve(process.env.INSPECTION_BROWSER_OUTPUT||path.join(__dirname,'..','release','inspection-browser'));
const baseline=process.env.BASELINE_CURSOR==='1';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};

async function run(){
 const server=http.createServer(async(request,response)=>{
  try{
   const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
   if(pathname==='/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Inspection fixture setup</title>');
   const bundled=pathname.startsWith('/bundled/'),base=bundled?path.join(root,'release/site'):root;
   const relative=bundled?pathname.slice('/bundled'.length):pathname,filename=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
   if(!filename.startsWith(base+path.sep))return response.writeHead(403).end();
   response.setHeader('Content-Type',mime[path.extname(filename)]||'application/octet-stream');response.setHeader('Cache-Control','no-store');response.end(await fs.readFile(filename));
  }catch{response.writeHead(404).end();}
 });
 let browser;const results=[];
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const origin=`http://127.0.0.1:${server.address().port}`;await fs.mkdir(output,{recursive:true});
  const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const stats=page=>page.evaluate(async()=>(await import('./src/main.js')).getRuntimeStats());
  const idle=page=>waitForAsync(page,async()=>{
   const r=(await import('./src/main.js')).getRuntimeStats();return ['autosave','preferences','slotLoads'].every(key=>!r[key]?.pending&&!r[key]?.inFlight&&!r[key]?.queuedResets);
  });
  const saved=(page,slot=null)=>page.evaluate(async slot=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return slot===null?await store.loadAuto():await store.loadSlot(slot);}finally{await store.close();}},slot);
  const battleDigest=page=>page.evaluate(async()=>{
   const store=await(await import('./src/storage.js')).openSaveStore();try{const state=await store.loadAuto(),{checkpointAt,session,events,...battle}=state,bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');}finally{await store.close();}
  });
  async function pause(page,value=true){if((await stats(page)).paused!==value)await page.locator('#pause-button').click();await frame(page);await idle(page);}
  async function menu(page,name){if(!await page.locator('#menu').evaluate(element=>element.open))await page.locator('#menu-button').click();await page.locator('#menu-content').getByRole('button',{name,exact:true}).click();await frame(page);}
  async function restart(page){
   // Scripted clicks preserve the deliberately distant cursor. They still run
   // the real menu handlers and their normal confirmation/epoch guards.
   await page.locator('#menu-button').evaluate(button=>button.click());
   await page.locator('#menu-content').getByRole('button',{name:'Restart this level',exact:true}).evaluate(button=>button.click());
   await page.locator('#menu-content').getByRole('button',{name:'Confirm restart',exact:true}).evaluate(button=>button.click());await frame(page);await idle(page);
  }
  async function jump(page,point){
   await page.locator('#view-settings').evaluate(details=>{details.open=true;});
   await page.locator('#jump-column').fill(String(point.x+1));await page.locator('#jump-row').fill(String(point.y+1));await page.locator('#jump-button').click();
   await page.locator('#view-settings').evaluate(details=>{details.open=false;});await frame(page);
  }
  async function inspect(page,value=true){if((await stats(page)).inspection.enabled!==value)await page.locator('#inspect-button').click();await frame(page);assert.equal((await stats(page)).inspection.enabled,value);}
  async function focus(page,kind){await page.locator(`#focus-${kind}`).click();await frame(page);}
  async function openZone(page,status){
   await page.locator('#mission-briefing-button').click();await frame(page);await idle(page);
   assert.equal(await page.locator('#capture-zone').isVisible(),true);
   assert.match(await page.locator('#capture-zone-status').innerText(),status);
   const cells=page.locator('#capture-zone-grid button[data-x][data-y]');
   assert.equal(await cells.count(),9);
   return cells;
  }
  async function checkZoneTarget(page,point,before,digest){
   await frame(page);await idle(page);
   assert.equal(await page.locator('#menu').isVisible(),false);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'battlefield');
   const after=await stats(page);
   assert.equal(after.paused,true);assert.equal(after.elapsed,before.elapsed);assert.equal(after.resources,before.resources);
   assert.deepEqual(after.cursor,point);assert.equal(await battleDigest(page),digest);
   return report(page,point);
  }
  async function report(page,point=null){
   const runtime=await stats(page),item=runtime.inspection.report;assert.equal(runtime.inspection.enabled,true);assert.ok(item,'inspection has a copied current report');
   if(point){assert.equal(item.x,point.x);assert.equal(item.y,point.y);assert.equal(item.column,point.x+1);assert.equal(item.row,point.y+1);}
   assert.equal(await page.locator('#tile-inspection').isVisible(),true);assert.ok(await page.locator('#inspection-title').textContent());
   assert.ok(await page.locator('#inspection-summary').textContent());assert.ok(await page.locator('#inspection-paths > *').count()<=4,'path DOM is bounded to orthogonal edges');
   return item;
  }
  async function assertFreshCursor(page,state){
   const r=await stats(page);assert.ok(r.cursor===null||r.cursor.x===state.core.x&&r.cursor.y===state.core.y,'run adoption clears the previous map cursor');assert.equal(r.inspection.enabled,false);
   const label=await page.locator('#battlefield').getAttribute('aria-label');assert.match(label,new RegExp(`column\\s+${state.core.x+1}\\s*[,;]\\s*row\\s+${state.core.y+1}`,'i'),'accessible description belongs to the new home, not the old map');
  }
  async function tapPoint(page,point){
   await page.locator('#battlefield').scrollIntoViewIfNeeded();await frame(page);
   const local=await page.evaluate(async point=>{const tools=await import('./src/camera.js'),r=(await import('./src/main.js')).getRuntimeStats(),b=document.querySelector('#battlefield').getBoundingClientRect(),c=tools.createCamera(200,100);tools.configureCamera(c,200,100,b.width,b.height);Object.assign(c,r.camera);return tools.worldToScreen(c,{x:point.x+.5,y:point.y+.5});},point);
   await page.locator('#battlefield').tap({position:local});await frame(page);
  }
  async function seed(page,config={}){
   await page.goto(origin+'/fixture-seed.html');
   const fixture=await page.evaluate(async config=>{
    const game=await import('/src/engine.js'),water=await import('/src/flood.js'),catalog=await import('/src/expeditions.js');
    const state=config.custom?game.createExpedition(catalog.createCustomExpedition({region:config.region||3,objective:'survive',durationSeconds:120,pressure:1,allowedTowers:['bolt','barrier','barracks','terraform']}),24681357):game.createLevel(config.level||1,config.mode||'campaign',24681357);
    state.coins=10_000;
    for(let y=17;y<=25;y++)for(let x=17;x<=27;x++){const tile=state.tiles[y*state.width+x];Object.assign(tile,{terrain:'grass',elevation:0,slime:0,slow:0});water.clearFloodDepth(state,tile);}
    if(config.legacy){delete state.mission;Object.assign(state.core,{x:40,y:40});Object.assign(state.flood,{x:45,y:40});if(state.neutral)state.neutral={x:43,y:43};}
    const placed=[];
    if(config.rich||config.probe)for(const [type,x,y]of [['bolt',20,20],['terraform',22,20],['barracks',22,22]]){const r=game.placeTower(state,type,x,y);if(!r.ok)throw Error(r.reason);placed.push(r.tower);}
    if(config.friendly&&state.neutral){const x=state.neutral.x+1,y=state.neutral.y,tile=state.tiles[y*state.width+x];Object.assign(tile,{terrain:'grass',elevation:0,slime:0,slow:0});water.clearFloodDepth(state,tile);const r=game.placeTower(state,'barrier',x,y);if(!r.ok)throw Error(r.reason);placed.push(r.tower);}
    if(config.contested){
     // Before the first simulation step, the cached contested flag is still false.
     const {x,y}=state.neutral,tile=state.tiles[y*state.width+x-1];
     Object.assign(tile,{terrain:'grass',elevation:0,slime:10,maxSlime:40});water.setFloodDepth(state,tile,10);
    }
    if(config.sourceFlag){
     const {x,y}=state.neutral;
     Object.assign(state.flood,{x,y});
     const tile=state.tiles[y*state.width+x];
     Object.assign(tile,{terrain:'grass',slime:state.flood.hp,maxSlime:state.flood.maxHp});
     water.setFloodDepth(state,tile,100);
    }
    if(config.armoredFlag){
     const {x,y}=state.neutral,tile=state.tiles[y*state.width+x];
     Object.assign(tile,{terrain:'grass',slime:game.PULSE_DAMAGE+1,maxSlime:game.PULSE_DAMAGE+1});
     water.setFloodDepth(state,tile,10);
    }
    if(config.probe){
     const tile=state.tiles[20*state.width+20];Object.assign(tile,{terrain:'grass',elevation:10,slime:23,maxSlime:40});water.setFloodDepth(state,tile,18);
     for(const [x,y,terrain,elevation]of [[19,20,'grass',0],[21,20,'grass',30],[20,19,'water',10],[20,21,'rock',10]])Object.assign(state.tiles[y*state.width+x],{terrain,elevation,slime:0,slow:0});
     placed.find(t=>t.type==='bolt').hp=80;
     for(const [index,soldier]of state.soldiers.entries())if(index<2)Object.assign(soldier,{x:20,y:20,cellX:20,cellY:20,alive:true,deployed:true,hp:index?75:100,waypoint:null});
     state.flood.hp=640;state.tiles[state.flood.y*state.width+state.flood.x].slime=1000;
    }
    if(config.wave){state.cheats.enabled=true;state.cheats.freezeFlood=true;state.cheats.invincible=true;const started=game.startWave(state);if(!started.ok)throw Error(started.reason);}
    state.purgeCooldown=config.cooldown??state.purgeCooldown;
    state.coins=config.coins??1000;state.events=[];
    if(!game.validateState(state))throw Error('Invalid inspection fixture');
    const store=await(await import('/src/storage.js')).openSaveStore();try{await store.writeSettings({quality:360,audio:false,announcements:false,planBuild:!!config.planBuild,largeText:!!config.largeText,highContrast:!!config.highContrast});await store.saveAuto(state);}finally{await store.close();}
    localStorage.removeItem('slimewar-emergency');return{level:state.level,mode:state.mode,coins:state.coins,core:{...state.core},neutral:state.neutral?{...state.neutral}:null,flood:{x:state.flood.x,y:state.flood.y,hp:state.flood.hp},objective:{...state.objective},placed:placed.map(t=>({id:t.id,type:t.type,x:t.x,y:t.y}))};
   },config);
   await page.goto(origin+(config.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await frame(page);await idle(page);return fixture;
  }
  async function scenario(name,action,options={}){
   const viewport=options.viewport||{width:1280,height:900},context=await browser.newContext({viewport,hasTouch:!!options.mobile||viewport.width<500,isMobile:!!options.mobile,serviceWorkers:options.offline?'allow':'block'});let page;const errors=[];
   try{
    await context.addInitScript(()=>{window.__inspectionUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__inspectionUnhandled.push(String(event.reason)));});
    page=await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.locator('#menu-content').getByRole('button',{name:'Main campaign',exact:true}).waitFor();
    const detail=await action(page,context);assert.deepEqual(errors,[],'no uncaught browser errors');assert.deepEqual(await page.evaluate(()=>window.__inspectionUnhandled),[],'no unhandled async failures');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile inspection does not overflow horizontally');results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
   }catch(error){console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({runtime:(await import('./src/main.js')).getRuntimeStats(),inspection:document.querySelector('#tile-inspection')?.textContent,aria:document.querySelector('#battlefield')?.getAttribute('aria-label'),menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent})).catch(()=>null),null,2));throw error;}
   finally{await context.close();}
  }

  if(baseline){
   await scenario('baseline distant cursor survives restart and permits an offscreen seventy-point build',async page=>{
    await page.locator('#menu-content').getByRole('button',{name:'Main campaign',exact:true}).click();await frame(page);await idle(page);await jump(page,{x:199,y:99});await restart(page);
    const before=await stats(page);assert.deepEqual(before.cursor,{x:199,y:99});assert.equal(before.resources,100);await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);await idle(page);
    const state=await saved(page);assert.equal(state.coins,30);assert.ok(state.towers.some(t=>t.type==='bolt'&&t.x===199&&t.y===99));return{measurementOnly:true,retainedCursor:before.cursor,newHome:state.core,spent:70,offscreenTower:{x:199,y:99}};
   });
  }else{
   await flagRecovery({scenario,seed,stats,saved,battleDigest,frame,idle,pause,openZone,tapPoint});
   await battleNavigation({scenario,frame,seed,stats,idle,jump,battleDigest,menu});

   await scenario('new runs restart and manual load clear stale cursors and accessible descriptions',async page=>{
    await page.locator('#menu-content').getByRole('button',{name:'Main campaign',exact:true}).click();await frame(page);await idle(page);await assertFreshCursor(page,await saved(page));
    await jump(page,{x:199,y:99});assert.match(await page.locator('#battlefield').getAttribute('aria-label'),/column\s+200\s*[,;]\s*row\s+100/i);await inspect(page);await restart(page);
    let state=await saved(page);await assertFreshCursor(page,state);await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);await idle(page);state=await saved(page);assert.equal(state.coins,100);assert.equal(state.towers.length,0,'Enter cannot build at an old offscreen tile');
    const loadedHome=await page.evaluate(async()=>{const state=(await import('./src/engine.js')).createLevel(3),store=await(await import('./src/storage.js')).openSaveStore();try{await store.saveSlot(0,state);}finally{await store.close();}return state.core;});
    await jump(page,{x:199,y:99});await menu(page,'Save & load · 10 slots');await page.waitForFunction(()=>document.querySelectorAll('.save-list article').length===10);await page.locator('.save-list article').nth(0).getByRole('button',{name:'Load',exact:true}).click();await page.locator('#menu-content').getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);await idle(page);
    state=await saved(page);assert.equal(state.level,3);assert.deepEqual(state.core,loadedHome);await assertFreshCursor(page,state);return{newRun:true,restart:true,manualLoad:true,offscreenBuildPrevented:true,accessibleDescriptionFresh:true};
   });

   await scenario('keyboard Enter refocuses offscreen tiles before spending resources',async page=>{
    await page.locator('#main-campaign').click();await frame(page);await idle(page);
    const canvas=page.locator('#battlefield'),before=await battleDigest(page);
    const positions=[{x:5,y:50},{x:194,y:50},{x:100,y:5},{x:100,y:95},{x:5,y:5}];
    async function cursorVisible(point){
     const {cursor,camera}=await stats(page),{width,height}=await canvas.boundingBox();
     assert.deepEqual(cursor,point);assert.ok(camera.zoom>=8,'detail view');
     return Math.abs(point.x+.5-camera.x)*camera.zoom<width/2&&Math.abs(point.y+.5-camera.y)*camera.zoom<height/2;
    }
    for(const point of positions){
     await jump(page,point);await canvas.focus();await page.keyboard.press('Home');
     for(let i=0;i<6;i++)await page.keyboard.press('+');
     await frame(page);assert.equal(await cursorVisible(point),false);
     await page.keyboard.down('Enter');await frame(page);
     assert.equal((await stats(page)).resources,100,'offscreen Enter cannot buy a cannon');
     assert.equal(await cursorVisible(point),true,'the first press reveals the cursor');
     await page.keyboard.down('Enter');await page.keyboard.up('Enter');await frame(page);
     assert.equal((await stats(page)).resources,100,'holding Enter cannot confirm a purchase');
    }
    await idle(page);assert.equal(await battleDigest(page),before);
    await page.keyboard.press('Enter');await frame(page);await idle(page);
    const state=await saved(page);assert.equal(state.coins,30);
    assert.deepEqual(state.towers.map(({type,x,y})=>({type,x,y})),[{type:'bolt',x:5,y:5}]);
    await page.locator('#view-settings').evaluate(settings=>{settings.open=true;});
    await page.locator('#follow-target').selectOption('home');await canvas.focus();await page.keyboard.press('Home');
    assert.equal(await page.locator('#follow-target').inputValue(),'free');
    return{offscreenPositions:positions.length,heldEnterIgnored:true,visibleBuildCost:70,homeStopsFollow:true};
   });

   await scenario('Overview supersedes queued landmark and tutorial focus in the same frame',async page=>{
    await menu(page,'Tutorial');await menu(page,'Start practice');await frame(page);await idle(page);
    await page.locator('#training-step').selectOption('build');await frame(page);
    const before=await battleDigest(page);
    await page.locator('#overview-button').click();await frame(page);
    const overview=(await stats(page)).camera;
    assert.ok(overview.zoom<8);
    for(const [origin,control] of [['inspection','focus-source'],['training','training-focus']]){
     for(const useHome of [false,true]){
      const initial=await stats(page);
      await page.evaluate(({control,useHome})=>{
       document.getElementById(control).click();
       const action=document.getElementById(useHome?'battlefield':'overview-button');
       action.focus();
       if(useHome)action.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));
       else action.click();
      },{control,useHome});
      await frame(page);
      const after=await stats(page);
      assert.equal(after[origin].focusRequests,initial[origin].focusRequests+1);
      assert.deepEqual(after.camera,overview);
      assert.equal(after[origin].focusFlushes,initial[origin].focusFlushes);
      assert.equal(after[origin].focusCanceled,initial[origin].focusCanceled+1);
      assert.equal(await page.evaluate(()=>document.activeElement.id),useHome?'battlefield':'overview-button');
     }
    }
    await focus(page,'source');assert.ok((await stats(page)).camera.zoom>=8,'fresh landmark commands still work');
    await idle(page);assert.equal(await battleDigest(page),before);
    return{landmarkCanceled:true,lessonCanceled:true,homeAndButton:true,freshFocus:true};
   });

   await scenario('paused touch and keyboard inspection preserve the entire battle',async page=>{
    const fixture=await seed(page);const before=await battleDigest(page),bank=(await stats(page)).resources;await inspect(page);await focus(page,'objective');await report(page,fixture.neutral);
    await tapPoint(page,fixture.neutral);await report(page,fixture.neutral);assert.equal((await stats(page)).paused,true,'touch inspection passes through the paused overlay without resuming');
    await page.locator('#battlefield').focus();await page.keyboard.press('ArrowRight');await frame(page);await report(page,{x:fixture.neutral.x+1,y:fixture.neutral.y});await page.keyboard.press('Enter');await frame(page);
    assert.equal((await stats(page)).resources,bank);assert.equal(await battleDigest(page),before);assert.match(await page.locator('#battlefield').getAttribute('aria-label'),/column/i);
    await page.screenshot({path:path.join(output,'mobile-inspection-390x844.png'),fullPage:true});return{touchInspectWhilePaused:true,keyboardInspectWhilePaused:true,battleUnchanged:true,resources:bank};
   },{viewport:{width:390,height:844}});

   await scenario('mobile capture map identifies live Flood and inspects a contested tile without spending',async page=>{
    const fixture=await seed(page,{friendly:true,contested:true}),{x,y}=fixture.neutral;
    assert.equal(fixture.objective.contested,false);
    const before=await stats(page),digest=await battleDigest(page);
    await page.locator('#mission-briefing-button').tap();await frame(page);
    assert.match(await page.locator('#capture-zone-status').innerText(),/Contested/i);
    const grid=page.locator('#capture-zone-grid');
    const cells=await grid.locator('button[data-x][data-y]').evaluateAll(buttons=>buttons.map(b=>[Number(b.dataset.x),Number(b.dataset.y)]));
    assert.deepEqual(cells,Array.from({length:9},(_,i)=>[x+i%3-1,y+Math.floor(i/3)-1]));
    assert.ok(await page.locator('#menu').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth+1),'the mobile briefing fits horizontally');
    const flood=grid.getByRole('button',{name:new RegExp(`Column ${x}, row ${y+1}\\b`,'i')});
    assert.match(await flood.getAttribute('aria-label'),/Flood/i);
    await flood.tap();
    const item=await checkZoneTarget(page,{x:x-1,y},before,digest);
    assert.equal(item.flood.health,10);
    await tapPoint(page,{x,y});
    const center=await checkZoneTarget(page,{x,y},before,digest);
    assert.equal(center.node,'neutral');
    assert.equal(await page.locator('#scout-target').isVisible(),false,'the original target is cleared on the next tap');
    return{tiles:cells.length,liveContested:true,touchInspect:true,followUpTap:true,battleUnchanged:true};
   },{viewport:{width:390,height:844}});

   await scenario('capture map keyboard navigation ignores detached controls and excludes other objectives',async page=>{
    await seed(page);await openZone(page,/Unoccupied/i);
    const fixture=await seed(page,{friendly:true}),{x,y}=fixture.neutral;
    const before=await stats(page),digest=await battleDigest(page);
    const cells=await openZone(page,/Ready/i),stale=await cells.first().elementHandle();
    await page.locator('#menu-close').click();await openZone(page,/Ready/i);
    await stale.evaluate(button=>{if(button.isConnected)throw Error('Expected a replaced briefing');button.click();});
    await frame(page);assert.equal(await page.locator('#menu').isVisible(),true);
    assert.deepEqual((await stats(page)).cursor,before.cursor);
    const friendly=page.locator('#capture-zone-grid').getByRole('button',{name:new RegExp(`Column ${x+2}, row ${y+1}\\b`,'i')});
    await friendly.focus();await page.keyboard.press('Enter');
    const item=await checkZoneTarget(page,{x:x+1,y},before,digest);
    assert.equal(item.defense.type,'barrier');
    for(const config of [{level:2},{custom:true}]){
     const other=await seed(page,config);
     assert.equal(other.objective.type,config.custom?'survive':'destroy');
     await page.locator('#mission-briefing-button').click();await frame(page);
     assert.equal(await page.locator('#menu').isVisible(),true);
     assert.equal(await page.locator('#capture-zone').isVisible(),false);
    }
    return{unoccupied:true,ready:true,keyboardInspect:true,detachedIgnored:true,nonCaptureMissions:2,battleUnchanged:true};
   });

   await scenario('tile reports retain terrain Flood defenders soldiers nodes and four distinct path results',async page=>{
    const fixture=await seed(page,{probe:true});const before=await battleDigest(page);await inspect(page);await jump(page,{x:20,y:20});const item=await report(page,{x:20,y:20});
    assert.equal(item.terrain,'grass');assert.equal(item.elevation,10);assert.equal(item.flood.health,23);assert.equal(item.flood.maxHealth,40);assert.equal(item.flood.depth,18);assert.equal(item.flood.surface,28);assert.equal(item.defense.type,'bolt');assert.equal(item.defense.hp,80);assert.equal(item.defense.maxHp,100);assert.deepEqual(item.soldiers,{alive:2,injured:1});
    assert.equal(item.paths.length,4);assert.equal(item.openPaths,1);assert.equal(item.totalPaths,4);for(const entry of item.paths){assert.equal(entry.open,entry.direction==='west');assert.equal(typeof entry.reason,'string');assert.ok(entry.reason);}
    assert.equal(await page.locator('#inspection-paths > *').count(),4);const pathText=(await page.locator('#inspection-paths').textContent()).toLowerCase();for(const direction of ['west','east','north','south'])assert.ok(pathText.includes(direction));
    await focus(page,'home');const home=await report(page,fixture.core);assert.equal(home.node,'home');assert.deepEqual(home.nodeHealth,{hp:1000,maxHp:1000});
    await focus(page,'source');const source=await report(page,fixture.flood);assert.equal(source.node,'source');assert.equal(source.nodeHealth.hp,640,'source HP is not replaced by the tile health of1000');
    await focus(page,'objective');const objective=await report(page,fixture.neutral);assert.equal(objective.node,'neutral');assert.equal(objective.objective.type,'capture');assert.equal(objective.objective.holdRequired,30);assert.equal(await battleDigest(page),before);return{floodAndDefenseSimultaneously:true,aliveSoldiers:2,injuredSoldiers:1,orthogonalRows:4,sourceNodeHp:640,battleUnchanged:true};
   });

   await scenario('landmarks use regional legacy and custom survival positions instead of fixed coordinates',async page=>{
    const catalog=await page.evaluate(async()=>{const game=await import('./src/engine.js');const nodes=[];for(let level=1;level<=100;level++){const state=game.createLevel(level);nodes.push({level,core:state.core,source:{x:state.flood.x,y:state.flood.y},neutral:state.neutral,objective:state.objective.type});}return nodes;});assert.equal(catalog.length,100);
    let actualUiMaps=0;for(const level of [1,11,21,31,41,51,61,71,81,91]){
     const fixture=await seed(page,{level});await inspect(page);for(const [kind,point]of [['home',fixture.core],['objective',fixture.neutral],['source',fixture.flood]]){await focus(page,kind);await report(page,point);}actualUiMaps++;
    }
    const legacy=await seed(page,{level:91,legacy:true});await inspect(page);await focus(page,'objective');await report(page,legacy.neutral);assert.equal(legacy.neutral.x,43);
    const custom=await seed(page,{custom:true,region:7});await inspect(page);await focus(page,'objective');const objective=await report(page,custom.core);assert.equal(custom.objective.type,'survive');assert.equal(objective.node,'home');assert.equal(objective.objective.type,'survive');await focus(page,'source');await report(page,custom.flood);
    return{catalogMapsChecked:catalog.length,regionalUiMaps:actualUiMaps,preservedLegacyCoordinates:true,customSurvivalObjectiveIsHome:true};
   });

   await scenario('a thousand hover and landmark inputs retain latest bounded work and reject obsolete menu and run intents',async page=>{
    const fixture=await seed(page);await inspect(page);await focus(page,'home');await frame(page);const before=await battleDigest(page);
    const hover=await page.evaluate(async()=>{
     const main=await import('./src/main.js'),tools=await import('./src/camera.js'),before=main.getRuntimeStats(),canvas=document.querySelector('#battlefield'),b=canvas.getBoundingClientRect(),camera=tools.createCamera(200,100);tools.configureCamera(camera,200,100,b.width,b.height);Object.assign(camera,before.camera);
     let last;for(let index=0;index<1000;index++){const local={x:b.width*.45+(index%10),y:b.height*.45+(index%7)},event=new PointerEvent('pointermove',{bubbles:true,pointerId:91,pointerType:'mouse',isPrimary:true,buttons:0,clientX:b.left+local.x,clientY:b.top+local.y});canvas.dispatchEvent(event);last={x:event.clientX-b.left,y:event.clientY-b.top};}
     const delivered=tools.screenToWorld(camera,last),after=main.getRuntimeStats();return{moves:after.pointer.moves-before.pointer.moves,refreshes:after.inspection.refreshes-before.inspection.refreshes,target:{x:Math.floor(delivered.x),y:Math.floor(delivered.y)}};
    });assert.equal(hover.moves,1000);assert.ok(hover.refreshes<=1);await frame(page);await report(page,hover.target);
    const burst=await page.evaluate(async()=>{const main=await import('./src/main.js'),before=main.getRuntimeStats();for(let index=0;index<1000;index++)document.querySelector(index%2?'#focus-source':'#focus-home').click();const after=main.getRuntimeStats();return{requests:after.inspection.focusRequests-before.inspection.focusRequests,flushes:after.inspection.focusFlushes-before.inspection.focusFlushes,coalesced:after.inspection.focusCoalesced-before.inspection.focusCoalesced,maxPending:after.inspection.maxPending};});
    assert.equal(burst.requests,1000);assert.equal(burst.flushes,0);assert.ok(burst.coalesced>=999);assert.equal(burst.maxPending,1);await frame(page);await report(page,fixture.flood);assert.equal(await battleDigest(page),before);
    const menuCanceled=await page.evaluate(async()=>{const main=await import('./src/main.js'),before=main.getRuntimeStats();document.querySelector('#focus-home').click();document.querySelector('#menu-button').click();return{cursor:before.cursor,flushes:before.inspection.focusFlushes};});await frame(page);assert.deepEqual((await stats(page)).cursor,menuCanceled.cursor);assert.equal((await stats(page)).inspection.focusFlushes,menuCanceled.flushes);
    await page.locator('#menu-content').getByRole('button',{name:'Continue current level',exact:true}).click();await frame(page);
    const replaced=await page.evaluate(async()=>{const main=await import('./src/main.js'),before=main.getRuntimeStats();document.querySelector('#focus-source').click();document.querySelector('#menu-button').click();[...document.querySelectorAll('#menu-content button')].find(button=>button.textContent==='Main campaign').click();return{epoch:before.runEpoch,flushes:before.inspection.focusFlushes};});await frame(page);await idle(page);const after=await stats(page);assert.equal(after.runEpoch,replaced.epoch+1);assert.equal(after.inspection.focusFlushes,replaced.flushes);await assertFreshCursor(page,await saved(page));return{hoverMoves:hover.moves,latestHover: hover.target,...burst,menuCanceled:true,runCanceled:true};
   });

   await scenario('normal building pan and reviewed terrain editing keep their established behavior',async page=>{
    await seed(page,{rich:true,coins:10_000});await pause(page,false);await inspect(page);await jump(page,{x:24,y:20});await report(page,{x:24,y:20});await page.locator('.tower-card[data-type="bolt"]').click();await frame(page);assert.equal((await stats(page)).inspection.enabled,false,'choosing construction exits inspection');
    assert.deepEqual((await stats(page)).cursor,{x:24,y:20},'changing mode preserves the current cursor');const buildLabel=await page.locator('#battlefield').getAttribute('aria-label');assert.match(buildLabel,/Enter selects/i);assert.doesNotMatch(buildLabel,/Inspection mode/i,'same-cursor mode changes refresh accessible action guidance');
    await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);await idle(page);assert.equal((await saved(page)).coins,9930);assert.ok((await saved(page)).towers.some(t=>t.x===24&&t.y===20&&t.type==='bolt'));
    await inspect(page);await page.locator('#pan-button').click();await frame(page);assert.equal((await stats(page)).inspection.enabled,false,'Pan switches out of inspection');assert.equal(await page.locator('#pan-button').getAttribute('aria-pressed'),'true');assert.match(await page.locator('#battlefield').getAttribute('aria-label'),/Pan view\. Arrow keys move the camera/);await page.locator('#pan-button').click();await frame(page);assert.match(await page.locator('#battlefield').getAttribute('aria-label'),/Enter selects/);
    await jump(page,{x:22,y:20});await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);await page.locator('#terrain-select').click();await jump(page,{x:25,y:20});await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);
    await page.locator('#terrain-review').click();await page.waitForFunction(()=>!document.querySelector('#terrain-confirmation').hidden&&!document.querySelector('#terrain-confirm').disabled);await page.locator('#terrain-confirm').click();await frame(page);await idle(page);const state=await saved(page);assert.equal(state.tiles[20*200+25].elevation,10);assert.equal(state.coins,9900);return{normalBuildCost:70,panStillPreventsBuilding:true,reviewedTerrainCost:30,terrainHeight:10};
   });

   await scenario('active objective reports update and manual saves reload with inspection disabled',async page=>{
    const fixture=await seed(page,{wave:true,friendly:true});await inspect(page);await focus(page,'objective');await pause(page,false);
    await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.inspection.report?.objective?.holdTime>0.2;});await pause(page);const observed=await report(page,fixture.neutral);assert.ok(observed.objective.holdTime>0);const expected=await saved(page);assert.ok(expected.elapsed>0);assert.ok(expected.coins>fixture.coins);assert.equal(Object.hasOwn(expected,'inspection'),false);
    await menu(page,'Save & load · 10 slots');await page.waitForFunction(()=>document.querySelectorAll('.save-list article').length===10);await page.locator('.save-list article').nth(2).getByRole('button',{name:'Save',exact:true}).click();await idle(page);await waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return!!(await store.loadSlot(2));}finally{await store.close();}});
    await page.locator('.save-list article').nth(2).getByRole('button',{name:'Load',exact:true}).click();await page.locator('#menu-content').getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);await idle(page);assert.equal((await stats(page)).inspection.enabled,false);await assertFreshCursor(page,await saved(page));
    await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);assert.equal((await stats(page)).inspection.enabled,false);assert.equal((await stats(page)).paused,true);await inspect(page);await focus(page,'objective');const restored=await report(page,fixture.neutral),slot=await saved(page,2);assert.equal(restored.objective.holdTime,slot.objective.holdTime);assert.equal((await saved(page)).coins,slot.coins);
    const before=await stats(page),digest=await battleDigest(page),cells=await openZone(page,/Holding/i);
    await cells.nth(4).click();
    const center=await checkZoneTarget(page,{x:fixture.neutral.x,y:fixture.neutral.y},before,digest);
    assert.equal(center.node,'neutral');assert.equal(center.objective.holdTime,slot.objective.holdTime);
    return{activeHoldTime:observed.objective.holdTime,manualSlot:3,slotCount:10,reportReconstructed:true,inspectionChoiceIsEphemeral:true,holdingRecovered:true};
   });

   await scenario('bundled inspection and landmarks work after offline reload without changing the battle',async(page,context)=>{
    const fixture=await seed(page,{probe:true,offline:true});await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(r=>r.url)))).flat();return urls.some(url=>url.endsWith('/src/inspection.js'));});
    const before=await battleDigest(page);await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);assert.equal((await stats(page)).inspection.enabled,false);await inspect(page);await focus(page,'source');const source=await report(page,fixture.flood);assert.equal(source.nodeHealth.hp,640);await jump(page,{x:20,y:20});const item=await report(page,{x:20,y:20});assert.equal(item.flood.depth,18);assert.equal(await battleDigest(page),before);return{offlineReload:true,inspectionModuleCached:true,actualSourceHp:source.nodeHealth.hp,battleUnchanged:true};
   },{offline:true});
  }
  assert.equal(results.length,baseline?1:23);await fs.writeFile(path.join(output,baseline?'baseline.json':'results.json'),JSON.stringify({browser:await browser.version(),root,baseline,results},null,2)+'\n');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
