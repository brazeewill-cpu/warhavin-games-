/** Live home supply, resource quotes and campaign gates in real Chromium.
 * Uses isolated origins/contexts and real IndexedDB. No mutable runtime hook.
 */
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const {waitForAsync}=require('./await-browser.cjs');
const root=path.resolve(process.env.SLIMEWAR_ROOT||path.join(__dirname,'..'));
const output=path.resolve(process.env.SUPPLY_BROWSER_OUTPUT||path.join(__dirname,'..','release','supply-browser'));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};

async function run(){
 const server=http.createServer(async(request,response)=>{
  try{
   const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
   if(pathname==='/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Supply fixture setup</title>');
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
  const frames=(page,count=60)=>page.evaluate(count=>new Promise(resolve=>{let delivered=0;const next=()=>++delivered===count?resolve():requestAnimationFrame(next);requestAnimationFrame(next);}),count);
  const stats=page=>page.evaluate(async()=>(await import('./src/main.js')).getRuntimeStats());
  const idle=page=>waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return ['autosave','preferences','slotLoads'].every(key=>!r[key]?.pending&&!r[key]?.inFlight&&!r[key]?.queuedResets);});
  const saved=(page,slot=null)=>page.evaluate(async slot=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return slot===null?await store.loadAuto():await store.loadSlot(slot);}finally{await store.close();}},slot);
  const profile=page=>page.evaluate(async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return{progress:await store.readProgress(),settings:await store.readSettings(),otherSlot:await store.loadSlot(0)};}finally{await store.close();}});
  const battleDigest=page=>page.evaluate(async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{const state=await store.loadAuto(),{checkpointAt,session,events,...battle}=state,bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');}finally{await store.close();}});
  async function pause(page,value=true){if((await stats(page)).paused!==value)await page.locator('#pause-button').click();await frame(page);await idle(page);}
  async function menu(page,name){if(!await page.locator('#menu').evaluate(element=>element.open))await page.locator('#menu-button').click();await page.locator('#menu-content').getByRole('button',{name,exact:true}).click();await frame(page);}
  async function home(page){
   await page.locator('#base-tab').click();
   await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.supply?.visible&&!!r.supply.report&&!document.querySelector('#base-panel').hidden&&!document.querySelector('#supply-panel').hidden;});
   await frame(page);
  }
  async function report(page){
   await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.supply?.visible&&!!r.supply.report&&!!document.querySelector('#supply-income').textContent&&!!document.querySelector('#node-upgrade-quote').textContent;});
   const r=await stats(page);assert.equal(r.supply.visible,true);assert.equal(await page.locator('#supply-panel').isVisible(),true);
   for(const id of ['supply-income','supply-upkeep','supply-balance','supply-state','node-upgrade-quote'])assert.ok((await page.locator('#'+id).textContent()).trim(),`${id} has readable content`);
   return r.supply.report;
  }
  async function selectNode(page,id){
   await page.locator('#node-list button').filter({hasText:new RegExp(`^Node ${id} ·`)}).click();
   await waitForAsync(page,async()=>{
    const selected=document.querySelector('#node-list [aria-pressed="true"]'),id=Number(selected?.textContent.match(/^Node (\d+)/)?.[1]),r=(await import('./src/main.js')).getRuntimeStats();
    return Number.isInteger(id)&&r.supply?.report?.selectedNode?.id===id&&r.supply.report.quote.id===id;
   });
   assert.equal((await report(page)).selectedNode.id,id);
  }
  async function jump(page,point){await page.locator('#view-settings').evaluate(details=>{details.open=true;});await page.locator('#jump-column').fill(String(point.x+1));await page.locator('#jump-row').fill(String(point.y+1));await page.locator('#jump-button').click();await page.locator('#view-settings').evaluate(details=>{details.open=false;});await frame(page);}
  async function seed(page,config={}){
   await idle(page);await page.goto(origin+'/fixture-seed.html');
   const fixture=await page.evaluate(async config=>{
    const game=await import('/src/engine.js'),water=await import('/src/flood.js'),state=game.createLevel(config.level||1,config.mode||'campaign',24681357);
    state.coins=100_000;
    for(let y=17;y<=24;y++)for(let x=17;x<=31;x++){const tile=state.tiles[y*state.width+x];Object.assign(tile,{terrain:'grass',elevation:0,slime:0,slow:0});water.clearFloodDepth(state,tile);}
    const placed=[];
    const build=(type,x,y)=>{const result=game.placeTower(state,type,x,y);if(!result.ok)throw Error(result.reason);placed.push(result.tower);return result.tower;};
    if(config.preset==='mixed'){
     build('barrier',20,20).powered=false;build('barrier',21,20).powered=true;
     build('relay',22,20).powered=false;build('relay',23,20).powered=true;delete build('relay',24,20).powered;
     build('medic',25,20);const foundry=build('foundry',26,20);if(!game.craftBarrierCharge(state,foundry.id,1).ok)throw Error('Cannot craft fixture ward');const ward=game.deployBarrierCharge(state,foundry.id,27,20);if(!ward.ok)throw Error(ward.reason);placed.push(ward.tower);
     const dead=build('relay',28,20);dead.hp=0;dead.powered=false;
    }else if(config.preset==='active'){
     build('barrier',20,20).powered=true;build('relay',21,20).powered=true;
     if(config.mender){build('medic',23,20);build('bolt',24,20).hp=50;}
    }
    else if(config.preset==='review'){for(let x=18;x<26;x++)build('relay',x,18);}
    else if(config.preset==='upgrade-forecast'){
     for(let x=18;x<27;x++)build('relay',x,18);
     build('barrier',18,19);build('barrier',19,19);
     state.defeatCredits=8;
     for(let count=0;count<8;count++){
      const upgraded=game.upgradeResourceNode(state,1);
      if(!upgraded.ok)throw Error(upgraded.reason);
     }
    }
    else if(config.preset==='refund'){build('bolt',20,20).spent=Number.MAX_VALUE;}
    if(config.preset==='overflow'){state.resourceNodes[0].output=Number.MAX_VALUE;state.resourceNodes[1].output=Number.MAX_VALUE;}
    state.defeatCredits=config.credits??2;
    if(config.unlimited){state.cheats.enabled=true;state.cheats.infiniteResources=true;}
    if(config.wave){state.cheats.enabled=true;state.cheats.freezeFlood=true;state.cheats.invincible=true;const result=game.startWave(state);if(!result.ok)throw Error(result.reason);}
    if(config.terminal){
     if(!['won','lost'].includes(config.terminal))throw Error('Unsupported terminal supply fixture');
     state.phase=config.terminal;state.session={speed:1,paused:true};
     if(config.terminal==='won'){state.winReason='source';state.flood.hp=0;const source=state.tiles[state.flood.y*state.width+state.flood.x];source.slime=0;water.clearFloodDepth(state,source);}
     else state.core.hp=0;
    }
    state.coins=config.preset==='refund'?Number.MAX_VALUE:config.coins??1000;state.events=[];
    if(!game.validateState(state))throw Error('Invalid supply fixture');
    const store=await(await import('/src/storage.js')).openSaveStore();try{
     await store.writeSettings({quality:360,audio:false,announcements:false,highContrast:!!config.highContrast,planBuild:false});
     await store.writeProgress({completed:config.completed||[]});await store.saveSlot(0,game.createLevel(7));await store.saveAuto(state);
    }finally{await store.close();}
    localStorage.removeItem('slimewar-emergency');
    return{coins:state.coins,credits:state.defeatCredits,mode:state.mode,level:state.level,placed:placed.map(t=>({id:t.id,type:t.type,x:t.x,y:t.y})),core:{...state.core}};
   },config);
   await page.goto(origin+(config.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await frame(page);await idle(page);return fixture;
  }
  async function scenario(name,action,options={}){
   const viewport=options.viewport||{width:1280,height:900},context=await browser.newContext({viewport,hasTouch:viewport.width<500,serviceWorkers:options.offline?'allow':'block'});let page;const errors=[];
   try{
    await context.addInitScript(()=>{window.__supplyUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__supplyUnhandled.push(String(event.reason)));});
    page=await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.locator('#menu-content').getByRole('button',{name:'Main campaign',exact:true}).waitFor();
    const detail=await action(page,context);assert.deepEqual(errors,[],'no uncaught browser exceptions');assert.deepEqual(await page.evaluate(()=>window.__supplyUnhandled),[],'no rejected browser operations');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'supply content has no horizontal page overflow');
    results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
   }catch(error){console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({runtime:(await import('./src/main.js')).getRuntimeStats(),supply:document.querySelector('#supply-panel')?.textContent,quote:document.querySelector('#node-upgrade-quote')?.textContent,menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent})).catch(()=>null),null,2));throw error;}
   finally{await context.close();}
  }

  await scenario('mobile home supply reports actual fixed demand net balance and stored flags',async page=>{
   await seed(page,{preset:'mixed',credits:3});const before=await battleDigest(page);await home(page);const item=await report(page);
   assert.equal(item.income,100);assert.equal(item.fixedUpkeep,56);assert.equal(item.netBeforeRepairs,44);assert.equal(item.barriers,2);assert.equal(item.relays,3);assert.equal(item.medics,1);assert.equal(item.outages,2);assert.equal(item.barrierOutages,1);assert.equal(item.relayOutages,1);assert.equal(item.unknownSupply,1);
   assert.equal(item.incomeCapped,false);assert.equal(item.unlimitedResources,false);assert.match(item.repairNote,/0\.4/);assert.match(item.lastSupplyCheck,/construction|last active update/i);
   assert.match(await page.locator('#supply-income').textContent(),/100/);assert.match(await page.locator('#supply-upkeep').textContent(),/56/);assert.match(await page.locator('#supply-balance').textContent(),/44/);
   const copied=await page.evaluate(async()=>{const main=await import('./src/main.js'),first=main.getRuntimeStats().supply.report;first.income=0;first.quote.nextOutput=0;return main.getRuntimeStats().supply.report;});assert.equal(copied.income,100);assert.equal(copied.quote.nextOutput,12);assert.equal(await battleDigest(page),before);
   await page.locator('#supply-panel').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'mobile-home-supply-390x844.png'),fullPage:true});return{income:100,fixedUpkeep:56,netBeforeRepairs:44,outages:2,unknownSupply:1,wardAndDeadRelayExcluded:true,copiedDiagnostics:true};
  },{viewport:{width:390,height:844}});

  await scenario('selected node quotes and normal upgrades and additions use one credit without spending bank',async page=>{
   const fixture=await seed(page,{credits:2});await pause(page,false);await home(page);let item=await report(page);assert.equal(item.quote.id,1);assert.equal(item.quote.creditCost,1);assert.equal(item.quote.currentOutput,10);assert.equal(item.quote.nextOutput,12);assert.equal(item.quote.currentIncome,100);assert.equal(item.quote.nextIncome,102);assert.equal(item.quote.ok,true);
   await page.locator('#upgrade-node').click();await frame(page);await idle(page);let state=await saved(page);assert.equal(state.resourceNodes[0].output,12);assert.equal(state.defeatCredits,1);assert.equal(state.coins,fixture.coins);item=await report(page);assert.equal(item.income,102);assert.equal(item.quote.currentOutput,12);assert.equal(item.quote.nextOutput,14.399999999999999);
   await page.locator('#add-node').click();await frame(page);await idle(page);state=await saved(page);assert.equal(state.resourceNodes.length,11);assert.equal(state.defeatCredits,0);assert.equal(state.coins,fixture.coins);item=await report(page);assert.equal(item.income,112);assert.equal(item.quote.ok,false);assert.equal(await page.locator('#upgrade-node').isDisabled(),true);
   const selectionBefore=await battleDigest(page);await selectNode(page,2);item=await report(page);assert.equal(item.quote.currentOutput,10);assert.equal(item.quote.nextOutput,12);assert.equal(item.quote.currentIncome,112);assert.equal(item.quote.nextIncome,114);assert.equal(await battleDigest(page),selectionBefore,'changing the selected node spends nothing');

   const reviewFixture=await seed(page,{preset:'review',credits:1});
   await pause(page,false);
   await page.locator('#defenses-tab').click();
   await page.locator('#build-planning').check();
   await page.locator('.tower-card[data-type="barrier"]').click();
   const draft={type:'barrier',x:22,y:20};
   const alternate={x:23,y:20};
   await jump(page,draft);
   await page.locator('#battlefield').press('Enter');await frame(page);await idle(page);
   const reviewState=await saved(page),beforeReview=await battleDigest(page);
   const status=page.locator('#build-plan-status'),confirm=page.locator('#build-plan-confirm');
   const review=page.getByRole('button',{name:'Review home supply',exact:true});
   assert.deepEqual((await stats(page)).planning.proposal,draft);
   assert.match(await status.textContent(),/4\.0 → -6\.0 resources per active second\./);
   assert.match(await status.textContent(),/Projected shortfall of 6\.0 resources per active second\./);
   assert.equal(await confirm.isEnabled(),true,'a projected deficit does not change the upfront purchase guard');
   assert.equal(await review.isVisible(),true,'the staged barrier can open home supply review');
   await review.click();await frame(page);
   const initialSupply=await report(page);
   assert.equal(initialSupply.fixedUpkeep,96);
   assert.equal(initialSupply.netBeforeRepairs,4);
   assert.equal(initialSupply.bank,reviewFixture.coins);
   const homeForecast=page.locator('#supply-draft-forecast');
   const returnToDraft=page.getByRole('button',{name:'Return to draft',exact:true});
   assert.equal(await homeForecast.isVisible(),true);
   assert.equal(await returnToDraft.getAttribute('aria-describedby'),'supply-draft-forecast');
   assert.match(await homeForecast.textContent(),/^Root barrier\. Full-supply balance before repairs\. 4\.0 → -6\.0 resources per active second\. Projected shortfall of 6\.0 resources per active second\./);
   assert.equal(await confirm.isHidden(),true);
   assert.deepEqual((await stats(page)).planning.proposal,draft);
   assert.equal(await battleDigest(page),beforeReview,'opening the home view preserves the full saved battle');

   await confirm.evaluate(button=>button.click());
   await jump(page,alternate);
   await page.locator('#battlefield').press('Enter');await frame(page);await idle(page);
   assert.deepEqual((await stats(page)).planning.proposal,draft,'map activation cannot retarget a draft under review');
   assert.equal(await battleDigest(page),beforeReview,'a hidden confirmation cannot buy the draft');

   await page.locator('#add-node').click();await frame(page);await idle(page);
   const amended=await saved(page),improvedSupply=await report(page);
   const supplyReviewCreditSpend=reviewFixture.credits-amended.defeatCredits;
   assert.equal(supplyReviewCreditSpend,1);
   assert.equal(amended.coins,reviewFixture.coins);
   assert.deepEqual(amended.towers,reviewState.towers);
   assert.equal(amended.resourceNodes.length,11);
   assert.deepEqual(amended.resourceNodes.slice(0,-1),reviewState.resourceNodes);
   assert.equal(amended.resourceNodes.at(-1).output,10);
   assert.equal(improvedSupply.fixedUpkeep,96);
   assert.equal(improvedSupply.netBeforeRepairs,14);
   assert.match(await homeForecast.textContent(),/^Root barrier\. Full-supply balance before repairs\. 14\.0 → 4\.0 resources per active second\./);
   assert.doesNotMatch(await homeForecast.textContent(),/Projected shortfall/);
   const fundedDraft=await battleDigest(page);

   await returnToDraft.evaluate(button=>{
    button.addEventListener('click',()=>{
     if(document.querySelector('#supply-draft-forecast').textContent)throw new Error('Returning must clear the Home forecast in the same event.');
     document.querySelector('#build-plan-confirm').click();
    },{once:true});
   });
   await returnToDraft.click();await frame(page);await idle(page);
   assert.equal(await status.isVisible(),true);
   assert.equal(await homeForecast.isHidden(),true);
   assert.equal(await homeForecast.textContent(),'');
   assert.deepEqual((await stats(page)).planning.proposal,draft);
   assert.match(await status.textContent(),/14\.0 → 4\.0 resources per active second\./);
   assert.doesNotMatch(await status.textContent(),/Projected shortfall/);
   assert.equal(await battleDigest(page),fundedDraft,'a confirmation in the return click cannot buy an unrendered draft');
   await confirm.click();await frame(page);await idle(page);
   const built=await saved(page),defense=built.towers.at(-1);
   const supplyReviewBuildSpend=reviewFixture.coins-built.coins;
   assert.equal(supplyReviewBuildSpend,100);
   assert.deepEqual({type:defense.type,x:defense.x,y:defense.y,spent:defense.spent},{...draft,spent:100});
   assert.equal((await stats(page)).planning.proposal,null);
   await page.locator('.tower-card[data-type="barrier"]').click();
   await jump(page,alternate);
   await page.locator('#battlefield').press('Enter');await frame(page);
   assert.deepEqual((await stats(page)).planning.proposal,{type:'barrier',...alternate});
   await home(page);
   assert.equal((await stats(page)).planning.proposal,null,'the ordinary Home tab keeps its existing draft-clearing behavior');
   assert.equal(await page.getByRole('button',{name:'Return to draft',exact:true}).isHidden(),true);
   assert.equal(await homeForecast.isHidden(),true);
   assert.equal((await report(page)).netBeforeRepairs,4);
   return{initialQuote:[10,12],upgradedIncome:102,addedNodeIncome:112,creditsSpent:2,bankUnchanged:true,zeroCreditPreview:true,
    supplyReviewKeptDraft:true,supplyReviewFencedHiddenConfirmAndMap:true,supplyReviewShowsLiveDraftForecast:true,supplyReviewCreditSpend,
    supplyReviewBalances:[[initialSupply.netBeforeRepairs,initialSupply.netBeforeRepairs-10],[improvedSupply.netBeforeRepairs,improvedSupply.netBeforeRepairs-10]],
    supplyReviewBuildSpend,supplyReviewOrdinaryHomeClearsDraft:true};
  });

  await scenario('draft node upgrade forecast stays read-only until a live purchase',async page=>{
   const fixture=await seed(page,{preset:'upgrade-forecast',credits:1});
   await pause(page,false);
   await page.locator('#defenses-tab').tap();
   await page.locator('#build-planning').check();
   await page.locator('.tower-card[data-type="barrier"]').tap();
   const draft={type:'barrier',x:22,y:20};
   await jump(page,draft);
   await page.locator('#battlefield').press('Enter');await frame(page);await idle(page);
   await pause(page,true);
   const initial=await saved(page),beforePreview=await battleDigest(page);
   await page.getByRole('button',{name:'Review home supply',exact:true}).tap();await frame(page);
   const upgrade=page.locator('#upgrade-node'),quoteText=page.locator('#node-upgrade-quote');
   const homeForecast=page.locator('#supply-draft-forecast');
   const returnToDraft=page.getByRole('button',{name:'Return to draft',exact:true});

   const checkForecast=async(id,expectedBefore,expectedAfter)=>{
    await selectNode(page,id);
    const quote=await quoteText.textContent();
    assert.match(quote,/Draft balance/i);
    assert.match(quote,/before repairs/i);
    assert.ok(quote.includes(`from ${expectedBefore} to ${expectedAfter} resources per active second`),quote);
   };
   assert.equal((await stats(page)).paused,true);
   assert.equal((await report(page)).fixedUpkeep,128);
   assert.equal(await upgrade.getAttribute('aria-describedby'),'node-upgrade-quote');
   assert.equal(await upgrade.isDisabled(),true);
   await checkForecast(2,'-5.0','-3.0');
   await checkForecast(1,'-5.0','3.6');
   assert.equal(await battleDigest(page),beforePreview,'reading either forecast preserves the entire saved battle');
   assert.deepEqual((await stats(page)).planning.proposal,draft);
   assert.equal((await report(page)).credits,fixture.credits);
   assert.equal((await report(page)).bank,fixture.coins);

   await pause(page,false);
   assert.equal(await upgrade.isEnabled(),true);
   await upgrade.tap();await frame(page);await idle(page);
   const upgraded=await saved(page),live=await report(page);
   const [priorNode]=initial.resourceNodes;
   assert.equal(upgraded.defeatCredits,0);
   assert.equal(upgraded.coins,fixture.coins);
   assert.deepEqual(upgraded.towers,initial.towers);
   assert.deepEqual(upgraded.resourceNodes,[{...priorNode,level:priorNode.level+1,output:priorNode.output*1.2},...initial.resourceNodes.slice(1)]);
   assert.equal(live.credits,0);
   assert.equal(live.quote.ok,false);
   assert.equal(await upgrade.isDisabled(),true);
   assert.match(await homeForecast.textContent(),/13\.6 → 3\.6 resources per active second/);
   const afterUpgrade=await battleDigest(page);
   await checkForecast(2,'3.6','5.6');
   assert.equal(await battleDigest(page),afterUpgrade,'the zero-credit preview spends nothing');
   assert.deepEqual((await stats(page)).planning.proposal,draft);

   await returnToDraft.tap();await frame(page);
   assert.equal(await homeForecast.isHidden(),true);
   await page.locator('#build-plan-confirm').tap();await frame(page);await idle(page);
   const built=await saved(page),last=built.towers.at(-1);
   assert.equal(built.coins,fixture.coins-100);
   assert.equal(built.defeatCredits,0);
   assert.equal(built.towers.length,initial.towers.length+1);
   assert.deepEqual({type:last.type,x:last.x,y:last.y,spent:last.spent},{...draft,spent:100});
   assert.equal((await stats(page)).planning.proposal,null);
   await home(page);await report(page);
   assert.doesNotMatch(await quoteText.textContent(),/Draft balance/i);
   return{pausedPreview:true,readOnlyPreview:true,nodeSelectionChangesProjection:true,previewCanClearDeficit:true,
    oneCreditSpent:true,bankUnchangedByUpgrade:true,zeroCreditForecast:true,draftPaidOnce:true};
  },{viewport:{width:390,height:844}});

  await scenario('compare adding or upgrading a node before funding the draft',async page=>{
   const fixture=await seed(page,{preset:'review',credits:1});
   await pause(page,false);
   await page.locator('#defenses-tab').tap();
   await page.locator('#build-planning').check();
   await page.locator('.tower-card[data-type="barrier"]').tap();
   const draft={type:'barrier',x:22,y:20};
   await jump(page,draft);
   await page.locator('#battlefield').press('Enter');await frame(page);
   await pause(page);
   const initial=await saved(page),before=await battleDigest(page);
   await page.getByRole('button',{name:'Review home supply',exact:true}).tap();await frame(page);
   const quote=page.locator('#node-upgrade-quote');
   const add=page.locator('#add-node'),upgrade=page.locator('#upgrade-node');
   const checkForecast=async(current,upgraded,added)=>{
    const content=await quote.textContent();
    assert.ok(content.includes(`Draft balance before repairs would change from ${current} to ${upgraded} resources per active second.`),content);
    assert.ok(content.includes(`Adding a node for one credit would put the draft at ${added} resources per active second before repairs.`),content);
    return [current,upgraded,added].map(Number);
   };
   const pausedSupply=await report(page);
   assert.equal(pausedSupply.credits,1);
   assert.equal(pausedSupply.bank,fixture.coins);
   assert.equal(await add.isDisabled(),true);
   assert.equal(await upgrade.isDisabled(),true);
   const supplyChoiceBeforePurchase=await checkForecast('-6.0','-4.0','4.0');
   assert.deepEqual((await stats(page)).planning.proposal,draft);
   assert.equal(await battleDigest(page),before,'comparing supply options while paused changes no saved battle state');

   await pause(page,false);
   assert.equal(await add.isEnabled(),true);
   await add.tap();await frame(page);await idle(page);
   const amended=await saved(page),funded=await report(page);
   const supplyChoiceCreditsSpent=initial.defeatCredits-amended.defeatCredits;
   const supplyChoiceAdditionBankSpend=initial.coins-amended.coins;
   assert.equal(supplyChoiceCreditsSpent,1);
   assert.equal(supplyChoiceAdditionBankSpend,0);
   assert.equal(amended.resourceNodes.length,initial.resourceNodes.length+1);
   assert.deepEqual(amended.resourceNodes.slice(0,-1),initial.resourceNodes);
   assert.equal(amended.resourceNodes.at(-1).output,10);
   assert.deepEqual(amended.towers,initial.towers);
   assert.equal(funded.credits,0);
   assert.equal(await add.isDisabled(),true);
   assert.equal(await upgrade.isDisabled(),true);
   const after=await battleDigest(page);
   const supplyChoiceAfterAddition=await checkForecast('4.0','6.0','14.0');
   assert.equal(await battleDigest(page),after,'the zero-credit comparison changes no saved battle state');
   assert.deepEqual((await stats(page)).planning.proposal,draft);

   await page.getByRole('button',{name:'Return to draft',exact:true}).tap();await frame(page);
   await page.locator('#build-plan-confirm').tap();await frame(page);await idle(page);
   const built=await saved(page),last=built.towers.at(-1);
   const supplyChoiceBuildSpend=amended.coins-built.coins;
   assert.equal(supplyChoiceBuildSpend,100);
   assert.equal(built.defeatCredits,0);
   assert.equal(built.towers.length,initial.towers.length+1);
   assert.deepEqual({type:last.type,x:last.x,y:last.y,spent:last.spent},{...draft,spent:100});
   assert.equal((await stats(page)).planning.proposal,null);
   await home(page);await report(page);
   assert.doesNotMatch(await quote.textContent(),/Adding a node for one credit would put the draft/);
   return{supplyChoiceBeforePurchase,supplyChoiceAfterAddition,supplyChoicePausedPreviewReadOnly:true,
    supplyChoiceZeroCreditPreviewReadOnly:true,supplyChoiceCreditsSpent,supplyChoiceAdditionBankSpend,supplyChoiceBuildSpend};
  },{viewport:{width:390,height:844}});

  await scenario('home supply updates during active play and pause freezes bank and capture work',async page=>{
   await seed(page,{preset:'active',wave:true});await home(page);assert.equal((await stats(page)).paused,true);const before=await stats(page);await pause(page,false);assert.equal((await stats(page)).paused,false,'opening home supplies does not pause combat');
   await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.elapsed>=1&&r.supply.captures>0;});await frames(page,60);await pause(page);const after=await stats(page),state=await saved(page),item=await report(page);
   assert.ok(after.elapsed>before.elapsed);assert.ok(after.resources>before.resources);assert.ok(after.supply.captures>before.supply.captures);assert.equal(item.income,100);assert.equal(item.fixedUpkeep,22);assert.equal(item.netBeforeRepairs,78);assert.equal(item.outages,0);assert.equal(state.coins,after.resources);assert.equal(state.elapsed,after.elapsed);assert.equal(Object.hasOwn(state,'supply'),false);
   await frame(page);const paused=await stats(page),digest=await battleDigest(page);await frames(page,90);const stable=await stats(page);assert.equal(stable.elapsed,paused.elapsed);assert.equal(stable.resources,paused.resources);assert.equal(stable.supply.captures,paused.supply.captures);assert.equal(await battleDigest(page),digest);

   async function bankRate(expected){
    const start=await stats(page);
    await frames(page,30);
    const end=await stats(page),elapsed=end.elapsed-start.elapsed;
    assert.ok(elapsed>0,'the bank sample spans active simulation time');
    const rate=(end.resources-start.resources)/elapsed;
    assert.ok(Math.abs(rate-expected)<1e-6,`expected ${expected} resources per active second, got ${rate}`);
    return Math.round(rate);
   }
   const previewUpkeepRates={},draftBankRates=[],confirmedFixedDemand=[],confirmedBankRates=[],previewFullSupplyBalances=[];
   let currentDemand=item.fixedUpkeep;
   await page.locator('#defenses-tab').click();
   await page.locator('#build-planning').check();
   await frame(page);await pause(page,false);
   for(const {type,x,y,cost,upkeep} of [
    {type:'barrier',x:22,y:20,cost:100,upkeep:10},
    {type:'relay',x:23,y:20,cost:170,upkeep:12},
   ]){
    await page.locator('#defenses-tab').click();
    await page.locator(`.tower-card[data-type="${type}"]`).click();
    await jump(page,{x,y});
    await page.locator('#battlefield').focus();
    const beforeDraft=await stats(page),currentBalance=item.income-currentDemand,projectedBalance=currentBalance-upkeep;
    await page.keyboard.press('Enter');await frame(page);
    const proposal={type,x,y};
    const staged=await stats(page);
    assert.deepEqual(staged.planning.proposal,proposal);
    const ordinaryGain=(staged.elapsed-beforeDraft.elapsed)*currentBalance;
    assert.ok(Math.abs(staged.resources-beforeDraft.resources-ordinaryGain)<1e-6,'projecting supply does not spend resources');
    const preview=await page.locator('#build-plan-status').textContent();
    assert.ok(preview.includes(`${cost} resources to build · ${upkeep} per active second`),`${type} preview gives the separate build cost and upkeep`);
    const forecast=`Full-supply balance before repairs. ${currentBalance.toFixed(1)} → ${projectedBalance.toFixed(1)} resources per active second.`;
    assert.ok(preview.includes(forecast),`${type} preview gives the current and projected full-supply balance`);
    previewFullSupplyBalances.push([currentBalance,projectedBalance]);
    previewUpkeepRates[type]=upkeep;
    draftBankRates.push(await bankRate(currentBalance));
    assert.deepEqual((await stats(page)).planning.proposal,proposal,'the unpaid draft is still outstanding during the bank sample');

    await page.locator('#build-plan-confirm').click();await frame(page);await idle(page);
    assert.equal((await stats(page)).planning.proposal,null);
    const defense=(await saved(page)).towers.at(-1);
    assert.deepEqual({type:defense.type,x:defense.x,y:defense.y,spent:defense.spent},{...proposal,spent:cost});
    await home(page);
    const funded=await report(page);
    assert.equal(funded.fixedUpkeep,currentDemand+upkeep,'the live supply report adds the exact previewed upkeep');
    assert.equal(funded.netBeforeRepairs,projectedBalance,'the live full-supply balance matches the preview');
    assert.equal(funded.outages,0);
    assert.equal(await page.locator('#supply-upkeep').textContent(),`${funded.fixedUpkeep.toFixed(1)} / active second`);
    confirmedFixedDemand.push(funded.fixedUpkeep);
    confirmedBankRates.push(await bankRate(projectedBalance));
    currentDemand=funded.fixedUpkeep;
   }
   await pause(page);
   const terminalStates=[];
   for(const phase of ['won','lost']){
    await seed(page,{mode:'tutorial',terminal:phase});
    await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return ['won','lost'].includes(r.phase)&&r.completion.status==='saved'&&document.querySelector('#menu').open;});
    await page.locator('#menu-close').click();await frame(page);await home(page);await report(page);
    const ended=await stats(page),text=await page.locator('#supply-state').textContent();assert.equal(ended.phase,phase);assert.equal(ended.paused,true);assert.match(text,/This mission has ended/i);assert.doesNotMatch(text,/Resume/i,'ended missions do not ask the player to resume supply');
    assert.match(await page.locator('#node-upgrade-quote').textContent(),/This mission has ended/i);assert.equal(await page.locator('#upgrade-node').isDisabled(),true);assert.deepEqual((await profile(page)).progress,{completed:[]});terminalStates.push(phase);
   }
   return{gross:100,fixedDemand:22,fullSupplyBalance:78,activeUpdates:true,pausedCaptures:0,gameStateSchemaUnchanged:true,terminalStates,terminalCopyAccurate:true,
    previewUpkeepRates,draftBankRates,confirmedFixedDemand,confirmedBankRates,draftsDoNotChargeUpkeep:true,
    previewFullSupplyBalances,previewBalancesMatchConfirmedBankRates:true,forecastDraftsDoNotSpend:true};
  });

  await scenario('recycling at the bank limit remains saveable and capped unlimited figures stay explicit',async page=>{
   await seed(page,{preset:'refund'});await pause(page,false);await jump(page,{x:20,y:20});await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);assert.equal((await stats(page)).selectedTower.type,'bolt');await page.locator('#sell-button').click();await frame(page);await idle(page);
   let state=await saved(page);assert.equal(state.coins,Number.MAX_VALUE);assert.equal(state.towers.length,0);assert.equal((await stats(page)).faulted,false);assert.equal(await page.evaluate(async()=>{const game=await import('./src/engine.js'),store=await(await import('./src/storage.js')).openSaveStore();try{return game.validateState(await store.loadAuto());}finally{await store.close();}}),true);
   await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);await home(page);assert.equal((await report(page)).bank,Number.MAX_VALUE);
   await seed(page,{preset:'overflow',credits:1,unlimited:true});await pause(page,false);await home(page);const before=await battleDigest(page),item=await report(page);assert.equal(item.incomeKnown,true);assert.equal(item.incomeCapped,true);assert.equal(item.income,Number.MAX_VALUE);assert.equal(item.netCapped,true);assert.equal(item.unlimitedResources,true);assert.equal(item.quote.productionLimited,true);assert.equal(item.quote.ok,false);assert.equal(await page.locator('#upgrade-node').isDisabled(),true);
   const text=await page.locator('#supply-panel').textContent();assert.match(text,/at least|lower bound|≥/i);assert.match(await page.locator('#supply-state').textContent(),/unlimited/i);assert.equal(await battleDigest(page),before);
   await page.locator('#defenses-tab').click();await page.locator('#build-planning').check();
   await page.locator('.tower-card[data-type="barrier"]').click();await jump(page,{x:22,y:20});
   await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);await idle(page);
   assert.deepEqual((await stats(page)).planning.proposal,{type:'barrier',x:22,y:20});
   const forecast=await page.locator('#build-plan-status').textContent();
   assert.match(forecast,/Full-supply balance before repairs\. At least [^→]+ → At least .+? resources per active second\./);
   assert.match(forecast,/Unlimited resources waive upkeep\./);
   assert.equal(await battleDigest(page),before,'reviewing the capped forecast does not change the battle');
   return{bankSaturates:Number.MAX_VALUE,refundSavedAndReloaded:true,productionOverflowBlocked:true,cappedFiguresExplicit:true,unlimitedModeExplained:true,
    cappedDraftShowsLowerBounds:true,unlimitedDraftExplainsUpkeepWaiver:true,cappedDraftPreservesBattle:true};
  });

  await scenario('a thousand upgrade attempts retain ten funded effects and hidden supply work stays idle',async page=>{
   const fixture=await seed(page,{credits:10});await pause(page,false);await home(page);await frame(page);await idle(page);
   const burst=await page.evaluate(async()=>{const main=await import('./src/main.js'),before=main.getRuntimeStats(),button=document.querySelector('#upgrade-node');for(let index=0;index<1000;index++)button.click();const after=main.getRuntimeStats();return{requests:after.autosave.requests-before.autosave.requests,coalesced:after.autosave.coalesced-before.autosave.coalesced,captures:after.autosave.captures-before.autosave.captures,supplyCaptures:after.supply.captures-before.supply.captures,uiRenders:after.ui.renders-before.ui.renders,maxPending:after.autosave.maxPending,maxInFlight:after.autosave.maxInFlight};});
   assert.equal(burst.requests,10);assert.ok(burst.coalesced>=8);assert.ok(burst.captures<=1);assert.equal(burst.supplyCaptures,0);assert.ok(burst.uiRenders<=1);assert.equal(burst.maxPending,1);assert.equal(burst.maxInFlight,1);await frame(page);await idle(page);
   const state=await saved(page);let expected=10;for(let index=0;index<10;index++)expected*=1.2;assert.equal(state.resourceNodes[0].output,expected);assert.equal(state.resourceNodes[0].level,11);assert.equal(state.defeatCredits,0);assert.equal(state.coins,fixture.coins);assert.equal((await report(page)).quote.ok,false);
   await pause(page);await frame(page);await idle(page);let before=await stats(page);await frames(page,60);assert.equal((await stats(page)).supply.captures,before.supply.captures);
   await page.locator('#defenses-tab').click();await frame(page);await pause(page,false);await page.locator('#start-button').click();await frame(page);before=await stats(page);await frames(page,90);const after=await stats(page);assert.equal(after.supply.visible,false);assert.equal(after.supply.captures,before.supply.captures,'hidden live home panel performs no supply captures');assert.ok(after.elapsed>before.elapsed);await pause(page);return{attempts:1000,fundedUpgrades:10,...burst,hiddenActiveCaptures:0,pausedCaptures:0};
  });

  await scenario('native node upgrade intent cannot transfer to a new selection and paused quotes remain readable',async page=>{
   await seed(page,{credits:3});await pause(page,false);await home(page);await selectNode(page,1);await page.locator('#upgrade-node').focus();await page.keyboard.down('Space');
   await page.locator('#node-list').evaluate(list=>[...list.querySelectorAll('button')].find(button=>/^Node 2 ·/.test(button.textContent)).click());await page.keyboard.up('Space');await frame(page);await idle(page);let state=await saved(page);assert.equal(state.defeatCredits,3);assert.equal(state.resourceNodes[0].output,10);assert.equal(state.resourceNodes[1].output,10);assert.equal((await report(page)).selectedNode.id,2);
   await page.locator('#upgrade-node').focus();await page.keyboard.press('Space');await frame(page);await idle(page);state=await saved(page);assert.equal(state.defeatCredits,2);assert.equal(state.resourceNodes[0].output,10);assert.equal(state.resourceNodes[1].output,12);
   await pause(page);const item=await report(page);assert.equal(item.quote.currentOutput,12);assert.equal(await page.locator('#upgrade-node').isDisabled(),true);assert.equal(await page.locator('#add-node').isDisabled(),true);assert.equal((await stats(page)).paused,true);return{heldSpaceDidNotRetarget:true,nativeSpaceUpgrade:true,selectedNode:2,pausedPreviewRetained:true};
  });

  await scenario('legacy tutorial checkpoints cannot grant campaign access while loaded campaign and replay continuity remain',async page=>{
   const modes=[];
   for(const mode of ['tutorial','campaign','replay']){
    await seed(page,{level:71,mode,completed:[]});await menu(page,'Campaign atlas');await page.locator('[data-chapter="8"]').click();await frame(page);const card=page.locator('#atlas-missions [data-level="71"]');assert.match(await card.locator('.mission-status').textContent(),mode==='tutorial'?/Locked/:/Available/);await card.getByRole('button',{name:'Briefing for level 71',exact:true}).click();const start=page.getByRole('button',{name:'Start level 71',exact:true});await start.waitFor();assert.equal(await start.isEnabled(),mode!=='tutorial');modes.push({mode,level71Enabled:await start.isEnabled()});
   }
   await seed(page,{level:71,mode:'tutorial',completed:[1,2,4]});await menu(page,'Campaign atlas');await page.locator('[data-chapter="1"]').click();await frame(page);for(const [level,pattern]of [[1,/Completed/],[2,/Completed/],[3,/Available/],[4,/Completed/],[5,/Locked/]])assert.match(await page.locator(`#atlas-missions [data-level="${level}"] .mission-status`).textContent(),pattern);
   assert.deepEqual((await profile(page)).progress,{completed:[1,2,4]});assert.equal((await stats(page)).mode,'tutorial');return{legacyLevel:71,modes,normalFirstGap:3,completedReplayAccessPreserved:true,progressUnchanged:true};
  });

  await scenario('unrepresentable upkeep stays offline after resuming and reloading a legacy reserve',async page=>{
   const fixture=await seed(page,{preset:'active',wave:true,mender:true,coins:2**58});
   await home(page);
   const initial=await stats(page),opening=await report(page);
   assert.equal(initial.phase,'wave');assert.equal(initial.paused,true);
   assert.equal(opening.bank,fixture.coins);assert.equal(opening.unlimitedResources,false);assert.equal(opening.outages,0);

   await pause(page,false);
   await waitForAsync(page,async()=>{const r=(await import('./src/main.js')).getRuntimeStats();return r.elapsed>=.25;});
   await pause(page);
   const stopped=await stats(page),checkpoint=await saved(page),supply=await report(page);
   assert.ok(stopped.elapsed>initial.elapsed);assert.equal(checkpoint.elapsed,stopped.elapsed);assert.equal(checkpoint.coins,fixture.coins);
   assert.equal(checkpoint.session.paused,true);assert.equal(supply.bank,fixture.coins);assert.equal(supply.fixedUpkeep,22);
   const defense=type=>checkpoint.towers.find(tower=>tower.type===type);
   assert.equal(defense('barrier').powered,false);assert.equal(defense('relay').powered,false);
   assert.ok(defense('medic').cooldown>0,'the Mender attempted a repair');assert.equal(defense('bolt').hp,50);
   assert.equal(supply.barrierOutages,1);assert.equal(supply.relayOutages,1);
   assert.match(await page.locator('#supply-state').textContent(),/^2 barriers or relays marked unsupplied\./);

   const digest=await battleDigest(page);
   await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);await home(page);
   const restored=await stats(page);
   assert.equal(restored.phase,'wave');assert.equal(restored.paused,true);assert.equal(restored.elapsed,stopped.elapsed);
   assert.deepEqual(await report(page),supply);assert.equal(await battleDigest(page),digest);
   return{legacyReservePreserved:true,barrierOffline:true,relayOffline:true,phantomRepairPrevented:true,pausedCheckpointRetained:true};
  },{viewport:{width:390,height:844}});

  await scenario('bundled home supplies survive manual slot loading and offline reload without changing profile',async(page,context)=>{
   await seed(page,{offline:true,highContrast:true,credits:2,completed:[1,3]});await home(page);const expected=await report(page),beforeProfile=await profile(page);await menu(page,'Save & load · 10 slots');await page.waitForFunction(()=>document.querySelectorAll('.save-list article').length===10);await page.locator('.save-list article').nth(2).getByRole('button',{name:'Save',exact:true}).click();
   await waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return(await store.loadSlot(2))?.defeatCredits===2;}finally{await store.close();}});
   await page.locator('.save-list article').nth(2).getByRole('button',{name:'Load',exact:true}).click();await page.locator('#menu-content').getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);await idle(page);await home(page);assert.deepEqual(await report(page),expected);assert.equal((await stats(page)).paused,true);
   await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();return urls.some(url=>url.endsWith('/src/supply.js'));});
   await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);await home(page);assert.deepEqual(await report(page),expected);assert.deepEqual(await profile(page),beforeProfile);const state=await saved(page);assert.equal(Object.hasOwn(state,'supply'),false);assert.equal((await saved(page,2)).defeatCredits,2);return{manualSlot:3,totalSlots:10,offlineSupplyAsset:true,profileAndOtherSlotPreserved:true,pausedReload:true,noNewGameStateField:true};
  },{offline:true});

  assert.equal(results.length,11);await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),root,results},null,2)+'\n');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
