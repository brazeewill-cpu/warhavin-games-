/** Real-browser defense roster acceptance using isolated, actual IndexedDB saves.
 * Fixtures accelerate setup; no mutable production-state hooks are installed. */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'intelligence-browser');
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};

async function run() {
  const server = http.createServer(async (request,response) => {
    try {
      const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      if(pathname==='/fixture-seed.html')return response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Defense roster fixture setup</title>');
      const bundled=pathname.startsWith('/bundled/'),base=bundled?path.join(root,'release','site'):root;
      const relative=bundled?pathname.slice('/bundled'.length):pathname;
      const filename=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
      if(!filename.startsWith(base+path.sep))return response.writeHead(403).end();
      response.setHeader('Content-Type',types[path.extname(filename)]||'application/octet-stream');
      response.setHeader('Cache-Control','no-store');response.end(await fs.readFile(filename));
    }catch{response.writeHead(404).end();}
  });
  const results=[];let browser;
  try {
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const origin=`http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output,{recursive:true});
    const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const stats=page=>page.evaluate(async()=>(await import('./src/main.js')).getRuntimeStats());
    const idle=page=>waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats().autosave;return !s.pending&&!s.inFlight&&!s.queuedResets;});
    const saved=page=>page.evaluate(async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{return await s.loadAuto();}finally{await s.close();}});
    const raw=page=>page.evaluate(()=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('slimewar-rebuild-v1',1);request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{const database=request.result,tx=database.transaction('records','readonly');let value=null;const read=tx.objectStore('records').get('auto');read.onsuccess=()=>{value=read.result?.value??null;};tx.oncomplete=()=>{database.close();resolve(value);};tx.onabort=tx.onerror=()=>{database.close();reject(tx.error||Error('Fixture read failed'));};};
    }));
    const digest=page=>page.evaluate(async()=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{const state=await store.loadAuto();if(!state)return null;const {session,checkpointAt,events,...battle}=state;const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(battle)));return Array.from(new Uint8Array(bytes),value=>value.toString(16).padStart(2,'0')).join('');}
      finally{await store.close();}
    });
    const noOverflow=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
    async function roster(page){
      if(await page.locator('#menu').evaluate(menu=>menu.open))await page.getByRole('button',{name:'Defense roster',exact:true}).click();
      else await page.locator('#defense-roster-button').click();
      await page.getByRole('heading',{name:'Defense roster',exact:true}).waitFor();await frame(page);
    }
    async function seed(page,config={}){
      // Navigate off the old app before replacing its data; pagehide cannot race
      // the next fixture or leave a newer emergency timestamp over that fixture.
      await page.goto(origin+'/fixture-seed.html');
      const fixture=await page.evaluate(async config=>{
        const game=await import('/src/engine.js'),transport=await import('/src/storage.js');
        const state=game.createLevel(2);state.coins=1_000_000;
        for(const tile of state.tiles)if(tile.slime===0)tile.terrain='grass';
        const reserved=new Set([state.core,state.flood,state.neutral].filter(Boolean).map(point=>point.y*state.width+point.x));
        const locations=state.tiles.filter(tile=>tile.terrain==='grass'&&!tile.slime&&!reserved.has(tile.y*state.width+tile.x));
        const requested=config.large?Array(2000).fill('bolt'):['bolt','barrier','barracks','relay','medic','foundry','terraform'];
        for(let index=0;index<requested.length;index++){
          const tile=locations[index],result=game.placeTower(state,requested[index],tile.x,tile.y);
          if(!result.ok)throw Error('Invalid roster fixture: '+result.reason);
        }
        if(config.large){for(let index=0;index<state.towers.length;index++)if(index%10===0)state.towers[index].hp/=2;}
        else{
          state.towers[0].hp=50;state.towers[1].powered=false;state.towers[3].powered=true;state.towers[4].hp=32.5;
          const barracks=state.towers[2];barracks.rallyTarget={x:barracks.x,y:barracks.y};
          for(const soldier of state.soldiers){
            Object.assign(soldier,{alive:soldier.slot<2,deployed:soldier.slot<3,hp:soldier.slot<2?100:0,deploymentRemaining:soldier.slot>=3?soldier.slot*5:0,respawnRemaining:soldier.slot===2?77:0});
          }
        }
        state.events=[];
        if(!game.validateState(state))throw Error('Invalid roster snapshot');
        const fixture={count:state.towers.length,towers:state.towers.map(({id,type,x,y,hp,maxHp})=>({id,type,x,y,hp,maxHp})),coins:state.coins};
        const store=await transport.openSaveStore();
        try{
          await store.writeSettings({quality:360,audio:false});await store.saveSlot(0,game.createLevel(7));
          if(config.corrupt){game.startWave(state);state.elapsed=state.flood.nextGrowthAt=2**58;}
          await store.saveAuto(state);
        }finally{await store.close();}
        localStorage.removeItem('slimewar-emergency');return fixture;
      },config);
      await page.goto(origin+(config.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await frame(page);await idle(page);return fixture;
    }
    async function scenario(name,action,options={}){
      const context=await browser.newContext({viewport:options.viewport||{width:1280,height:900},serviceWorkers:options.offline?'allow':'block'});let page;const errors=[];
      try{
        await context.addInitScript(()=>{window.__intelligenceUnhandled=[];window.addEventListener('unhandledrejection',event=>window.__intelligenceUnhandled.push(String(event.reason)));});
        page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin+(options.offline?'/bundled/':'/'),{waitUntil:'networkidle'});await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        const detail=await action(page,context);await noOverflow(page);assert.deepEqual(errors,[],'no unhandled browser exceptions');assert.deepEqual(await page.evaluate(()=>window.__intelligenceUnhandled),[],'no rejected browser operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});console.log(`PASS ${name}`);
      }catch(error){console.error('FAILED SCENARIO',name,JSON.stringify(await page?.evaluate(async()=>({menu:document.querySelector('#menu-content')?.textContent,notice:document.querySelector('#notification')?.textContent,stats:(await import('./src/main.js')).getRuntimeStats()})).catch(()=>null),null,2));throw error;}
      finally{await context.close();}
    }

    await scenario('mobile roster reports supply and squads without advancing a paused battle',async page=>{
      const fixture=await seed(page),before=await digest(page);await roster(page);
      const summary=await page.locator('#roster-summary').textContent();
      assert.match(summary,/7 defenses · 2 damaged · 1 without supply/);assert.match(summary,/100\.0 income \/ second · 22 fixed demand \/ second · 78\.0 net before repairs/);assert.match(summary,/2 soldiers alive · 23 deploying or respawning/);
      assert.equal(await page.locator('#roster-list [data-defense-id]').count(),7);
      const barracks=fixture.towers.find(tower=>tower.type==='barracks'),card=page.locator(`[data-defense-id="${barracks.id}"]`);
      assert.match(await card.textContent(),/2 alive · 22 deploying.*1 respawning/);assert.match(await card.textContent(),/Rally: column/);
      await noOverflow(page);await page.screenshot({path:path.join(output,'roster-390x844.png'),fullPage:true});
      await card.getByRole('button',{name:`Inspect Grove barracks #${barracks.id}`,exact:true}).click();await frame(page);await idle(page);
      const runtime=await stats(page);assert.equal(runtime.paused,true);assert.equal(runtime.selectedTower.id,barracks.id);assert.equal(runtime.resources,fixture.coins);assert.equal(await digest(page),before,'inspection changes no simulation data');
      assert.equal(await page.locator('#menu').evaluate(menu=>menu.open),false);
      const projection=await page.evaluate(async point=>{
        const runtime=(await import('./src/main.js')).getRuntimeStats(),cameraTools=await import('./src/camera.js'),bounds=document.querySelector('#battlefield').getBoundingClientRect(),camera=cameraTools.createCamera(200,100);cameraTools.configureCamera(camera,200,100,bounds.width,bounds.height);Object.assign(camera,runtime.camera);return{screen:cameraTools.worldToScreen(camera,{x:point.x+.5,y:point.y+.5}),width:bounds.width,height:bounds.height};
      },barracks);
      assert.ok(projection.screen.x>=0&&projection.screen.x<=projection.width&&projection.screen.y>=0&&projection.screen.y<=projection.height,'inspection focuses the selected defender in the map');
      return{defenses:7,fixedDemandPerSecond:22,netBeforeRepairs:78,soldiersAlive:2,waiting:23,inspectionLeavesBattlePaused:true};
    },{viewport:{width:390,height:844}});

    await scenario('two thousand defenses retain bounded pages and coalesce a thousand filter inputs',async page=>{
      await seed(page,{large:true});await roster(page);assert.equal(await page.locator('#roster-list article').count(),64);assert.match(await page.locator('#roster-results').textContent(),/of 2000 defenses/);
      const before=await stats(page);await page.locator('#roster-search').evaluate(input=>{input.focus();for(let index=0;index<1000;index++){input.value=index===999?'Sprout':'unused'+index;input.dispatchEvent(new Event('input',{bubbles:true}));}});await frame(page);
      const after=await stats(page);assert.equal(after.roster.filterRequests-before.roster.filterRequests,1000);assert.equal(after.roster.filterFlushes-before.roster.filterFlushes,1);assert.equal(after.roster.renders-before.roster.renders,1);assert.equal(after.roster.captures,before.roster.captures);assert.equal(after.roster.maxRows,64);
      assert.equal(await page.locator('#roster-search').evaluate(input=>document.activeElement===input),true,'filter input keeps keyboard focus');
      await page.locator('#roster-next').click();await frame(page);assert.match(await page.locator('#roster-results').textContent(),/Showing 65–128/);
      await page.locator('#roster-next').evaluate(button=>{for(let index=0;index<100;index++)button.click();});await frame(page);assert.equal(await page.locator('#roster-list article').count(),16);assert.match(await page.locator('#roster-results').textContent(),/Page 32 \/ 32/);
      await page.locator('#roster-search').fill('');await page.locator('#roster-status').selectOption('damaged');await frame(page);assert.match(await page.locator('#roster-results').textContent(),/of 200 defenses/);assert.equal(await page.locator('#roster-list article').count(),64);
      await page.locator('#roster-search').fill('no such defender');await frame(page);assert.equal(await page.locator('#roster-list article').count(),0);assert.match(await page.locator('#roster-results').textContent(),/No defenses match/);
      return{defenses:2000,maximumRows:64,filterEvents:1000,filterFlushes:1,lastPageRows:16};
    });

    await scenario('detached roster controls cannot select a defender in a newer run',async page=>{
      await seed(page);await roster(page);const obsolete=await page.locator('#roster-list button').first().elementHandle();
      await page.locator('#roster-search').evaluate(input=>{input.value='Grove';input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#menu-back').click();});
      await page.getByRole('button',{name:'Main campaign',exact:true}).click();await frame(page);await idle(page);const before=await stats(page),fingerprint=await digest(page);
      await obsolete.evaluate(button=>button.click());await frame(page);assert.equal((await stats(page)).runEpoch,before.runEpoch);assert.equal((await stats(page)).selectedTower,null);assert.equal(await digest(page),fingerprint);assert.equal(before.mode,'campaign');await obsolete.dispose();
      return{staleSelectionRejected:true,queuedFilterCanceled:true,newRunUnchanged:true};
    });

    await scenario('malformed finite growth clocks preserve the rejected autosave and allow manual recovery',async page=>{
      await seed(page,{corrupt:true});const original=await raw(page);
      await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Continue current level',exact:true}).isDisabled(),true);assert.equal((await stats(page)).faulted,false);
      await frame(page);await idle(page);assert.deepEqual(await raw(page),original,'rejected autosave is not silently replaced at startup');
      await page.getByRole('button',{name:'Save & load · 10 slots',exact:true}).click();await page.locator('#menu').getByRole('button',{name:'Load',exact:true}).first().click();await page.getByRole('button',{name:'Confirm',exact:true}).click();await frame(page);await idle(page);
      assert.equal((await stats(page)).level,7);assert.equal((await stats(page)).paused,true);assert.equal((await stats(page)).faulted,false);assert.equal((await saved(page)).level,7);
      const slot=await page.evaluate(async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return await store.loadSlot(0);}finally{await store.close();}});assert.equal(slot.level,7);
      return{corruptElapsed:2**58,rejectedWithoutHang:true,originalPreservedBeforeExplicitLoad:true,recoveredManualLevel:7};
    });

    await scenario('roster filters names coordinates statuses and health without losing native focus',async page=>{
      const fixture=await seed(page);await roster(page);const bolt=fixture.towers[0],medic=fixture.towers.find(tower=>tower.type==='medic');
      await page.locator('#roster-status').selectOption('damaged');await page.locator('#roster-sort').selectOption('health');await frame(page);assert.equal(await page.locator('#roster-list article').count(),2);assert.equal(await page.locator('#roster-list article').first().getAttribute('data-defense-id'),String(medic.id));
      await page.locator('#roster-status').selectOption('all');await page.locator('#roster-type').selectOption('barracks');await frame(page);assert.equal(await page.locator('#roster-list article').count(),1);assert.match(await page.locator('#roster-list').textContent(),/Grove barracks/);
      await page.locator('#roster-type').selectOption('all');await page.locator('#roster-status').selectOption('unpowered');await frame(page);assert.equal(await page.locator('#roster-list article').count(),1);assert.match(await page.locator('#roster-list').textContent(),/Root barrier/);
      await page.locator('#roster-status').selectOption('squads');await frame(page);assert.equal(await page.locator('#roster-list article').count(),1);
      await page.locator('#roster-status').selectOption('all');await page.locator('#roster-search').fill(`column ${bolt.x+1}, row ${bolt.y+1}`);await frame(page);assert.equal(await page.locator('#roster-list article').count(),1);assert.equal(await page.locator('#roster-list article').getAttribute('data-defense-id'),String(bolt.id));
      await page.locator('#roster-search').fill(`#${medic.id}`);await frame(page);assert.equal(await page.locator('#roster-list article').count(),1);assert.equal(await page.locator('#roster-list article').getAttribute('data-defense-id'),String(medic.id));assert.equal(await page.locator('#roster-search').evaluate(input=>document.activeElement===input),true);
      await page.locator('#roster-search').fill('');await page.locator('#roster-sort').selectOption('type');await frame(page);assert.match(await page.locator('#roster-list article').first().textContent(),/Barrier foundry/);await noOverflow(page);
      return{statusFilters:4,typeFilter:true,healthSort:true,coordinateAndIdQueries:true,keyboardFocusRetained:true};
    },{viewport:{width:390,height:844}});

    await scenario('bundled defense reports and map inspection remain usable offline after reload',async(page,context)=>{
      const fixture=await seed(page,{offline:true});await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await waitForAsync(page,async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();return urls.some(url=>url.endsWith('/src/intelligence.js'));});
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);assert.equal((await stats(page)).paused,true);await roster(page);assert.equal(await page.locator('#roster-list article').count(),7);assert.match(await page.locator('#roster-summary').textContent(),/22 fixed demand/);
      await page.screenshot({path:path.join(output,'offline-roster-390x844.png'),fullPage:true});
      await page.locator('#roster-list article').first().getByRole('button').click();await frame(page);assert.equal((await stats(page)).selectedTower.id,fixture.towers[0].id);assert.equal((await stats(page)).paused,true);
      await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);await roster(page);assert.equal(await page.locator('#roster-list article').count(),7);
      return{offline:true,rosterDefenses:7,inspectionAndReload:true};
    },{offline:true,viewport:{width:390,height:844}});

    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),results},null,2)+'\n');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
