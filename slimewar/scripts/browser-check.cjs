const {waitForAsync}=require('./await-browser.cjs');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'release','browser'),site=path.join(root,'release','site');
const settleUI=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
async function run(){
  const server=http.createServer(async(req,res)=>{
    try{
      const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      const bundled=pathname.startsWith('/bundled/'),base=bundled?site:root;
      const relative=bundled?pathname.slice('/bundled'.length):pathname;
      const filename=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
      if(!filename.startsWith(base+path.sep))return res.writeHead(403).end();
      const bytes=await fs.readFile(filename);
      res.setHeader('Content-Type',mime[path.extname(filename)]||'application/octet-stream');
      res.end(bytes);
    }catch{res.writeHead(404).end();}
  });
  let browser;
  try{
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    await fs.mkdir(out,{recursive:true});const results=[];
    for(const viewport of[{width:390,height:844},{width:844,height:390},{width:1440,height:900}]){
      const context=await browser.newContext({viewport,hasTouch:true,deviceScaleFactor:2});
      try{
        const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(15000);
        await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'networkidle'});
        await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Continue current level',exact:true}).isDisabled(),true);
        await page.getByRole('button',{name:'Main campaign',exact:true}).tap();
        await page.waitForFunction(()=>!document.querySelector('#menu').open);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
        const snapshot=()=>page.evaluate(async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return await store.loadAuto();}finally{store.close();}});
        let state=await snapshot();assert.equal(state.tiles.length,20000);assert.equal(state.core.hp,1000);
        assert.equal(state.tiles[state.core.y*200+state.core.x].elevation,100);
        await page.locator('#overview-button').tap();await page.locator('#battlefield').scrollIntoViewIfNeeded();
        let box=await page.locator('#battlefield').boundingBox();await page.locator('#battlefield').tap({position:{x:box.width/2,y:box.height/2}});
        assert.equal((await snapshot()).towers.length,0,'overview tap focuses without building');
        await page.locator('#view-settings summary').tap();await page.locator('#jump-column').fill('6');await page.locator('#jump-row').fill('6');await page.locator('#jump-button').tap();
        await page.locator('#view-settings summary').tap();
        // Jump sets the keyboard cursor; Enter acts through the actual controller.
        await page.locator('#battlefield').focus();await page.keyboard.press('Enter');
        await waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return(await store.loadAuto())?.towers.length===1;}finally{store.close();}});
        state=await snapshot();assert.equal(state.coins,30);assert.deepEqual([state.towers[0].x,state.towers[0].y],[5,5]);
        await page.locator('#battlefield').screenshot({path:path.join(out,`battlefield-${viewport.width}x${viewport.height}.png`)});
        await page.locator('#start-button').tap();await page.waitForTimeout(350);await page.locator('#pause-button').tap();
        state=await snapshot();const elapsed=state.elapsed;await page.waitForTimeout(300);assert.equal((await snapshot()).elapsed,elapsed);
        await page.locator('#save-button').tap();await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().tap();
        await waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return(await store.listSlots())[0].exists;}finally{store.close();}});
        await page.locator('#menu-back').tap();await page.getByRole('button',{name:'Options',exact:true}).tap();
        const quality=page.getByRole('combobox',{name:'Battlefield resolution'});assert.equal(await quality.locator('option').count(),8);
        await quality.selectOption('360');await page.getByRole('button',{name:'Accessibility accommodations',exact:true}).tap();
        await page.getByLabel('Reduce motion',{exact:true}).check();
        await page.locator('#menu-back').tap();await page.getByRole('button',{name:'Cheat codes',exact:true}).tap();
        await page.getByLabel('Enable cheats',{exact:true}).check();await page.getByRole('button',{name:/SEEDBANK/}).tap();
        await page.locator('#menu-close').tap();await page.locator('#pause-button').tap();
        await page.locator('.tower-card[data-type="terraform"]').tap();
        await page.locator('#view-settings summary').tap();await page.locator('#jump-column').fill('200');await page.locator('#jump-row').fill('100');await page.locator('#jump-button').tap();await page.locator('#view-settings summary').tap();
        await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await page.keyboard.press('Enter');
        await page.locator('#terrain-select').tap();await page.locator('#battlefield').focus();await page.keyboard.press('ArrowUp');await page.keyboard.press('Enter');
        await page.locator('#terrain-delta').fill('20');await page.locator('#terrain-review').tap();
        assert.match(await page.locator('#terrain-preview').innerText(),/Total 60 resources/);await page.locator('#terrain-confirm').tap();
        await waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return(await store.loadAuto())?.tiles[98*200+199].elevation===20;}finally{store.close();}});
        await page.reload({waitUntil:'networkidle'});state=await snapshot();assert.equal(state.tiles[98*200+199].elevation,20);assert.equal(await page.locator('#pause-overlay').isVisible(),true);
        const backend=await page.evaluate(async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return store.backend;}finally{store.close();}});assert.equal(backend,'indexedDB');
        await page.screenshot({path:path.join(out,`${viewport.width}x${viewport.height}.png`),fullPage:true});
        const rendering=await page.evaluate(async()=>(await import('./src/main.js')).getViewStats());assert.ok(rendering.visitedTiles<1000,'detail view must cull the large map');assert.deepEqual(errors,[]);results.push({viewport,backend,rendering,checks:['campaign','20000 tiles','overview','placement','pause','manual save','options','accessibility','cheats','far-edge terrain edit','auto-resume']});console.log(`PASS fresh rebuild ${viewport.width}x${viewport.height}`);
      }finally{await context.close();}
    }
    // Real keyboard events must reach native controls instead of global game shortcuts.
    const keyboardContext=await browser.newContext({viewport:{width:1024,height:900}});
    try{
      const page=await keyboardContext.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'networkidle'});
      await page.getByRole('button',{name:'Main campaign',exact:true}).focus();await page.keyboard.press('Enter');await settleUI(page);
      await page.waitForFunction(()=>!document.querySelector('#menu').open);
      assert.match(await page.locator('#flood-value').textContent(),/source depth/,'the Flood liquid state is exposed in gameplay');
      await page.locator('.tower-card[data-type="frost"]').focus();await page.keyboard.press('Space');await settleUI(page);
      assert.equal(await page.locator('.tower-card[data-type="frost"]').getAttribute('aria-pressed'),'true','Space activates the focused tower card');
      assert.equal(await page.locator('#pause-overlay').isVisible(),false,'tower activation does not trigger the global pause shortcut');
      await page.keyboard.press('1');await settleUI(page);
      assert.equal(await page.locator('.tower-card[data-type="bolt"]').getAttribute('aria-pressed'),'true','number shortcuts remain available after a button receives focus');
      await page.keyboard.press('2');await settleUI(page);
      await page.locator('#pause-button').focus();await page.keyboard.press('Space');await settleUI(page);
      assert.equal(await page.locator('#pause-button').getAttribute('aria-pressed'),'true','Space activates native Pause');
      await page.locator('#resume-button').focus();await page.keyboard.press('Space');await settleUI(page);
      assert.equal(await page.locator('#pause-button').getAttribute('aria-pressed'),'false','Space activates native Resume');
      await page.locator('#view-settings summary').focus();await page.keyboard.press('Space');await settleUI(page);
      assert.equal(await page.locator('#view-settings').evaluate(element=>element.open),true,'Space retains native summary behavior');
      await page.locator('#jump-column').fill('6');await page.locator('#jump-column').focus();await page.keyboard.press('7');await settleUI(page);
      assert.equal(await page.locator('.tower-card[data-type="frost"]').getAttribute('aria-pressed'),'true','typing in a numeric field does not select tower seven');
      await page.locator('#view-settings summary').focus();await page.keyboard.press('Space');await settleUI(page);
      await page.locator('#battlefield').focus();await page.keyboard.press('Space');await settleUI(page);
      assert.equal(await page.locator('#pause-button').getAttribute('aria-pressed'),'true','Space on the battlefield still pauses');
      await page.keyboard.press('ArrowRight');await settleUI(page);
      assert.match(await page.locator('#battlefield').getAttribute('aria-label'),/neighboring soldier paths open; maximum step 10/);
      await page.locator('#resume-button').focus();await page.keyboard.press('Enter');await settleUI(page);
      assert.equal(await page.locator('#pause-button').getAttribute('aria-pressed'),'false','Enter retains native Resume activation');
      await page.locator('#menu-button').focus();await page.keyboard.press('Enter');await settleUI(page);
      await page.getByRole('button',{name:'Cheat codes',exact:true}).focus();await page.keyboard.press('Enter');await settleUI(page);
      await page.getByLabel('Enable cheats',{exact:true}).focus();await page.keyboard.press('Space');await settleUI(page);
      await page.getByLabel('Cheat code',{exact:true}).fill('mc7');
      assert.equal(await page.locator('#cheat-code').inputValue(),'mc7','menu text inputs retain their own keys');
      assert.equal(await page.getByRole('heading',{name:'Bend the rules.',exact:true}).isVisible(),true,'menu typing does not navigate away');
      assert.deepEqual(errors,[]);
      results.push({viewport:{width:1024,height:900},checks:['native Space tower selection','native Pause/Resume/summary keyboard activation','editing fields keep keys','battlefield Space pause','native Enter Menu/Resume activation'],deviceExecution:false});
      console.log('PASS native keyboard controls and battlefield shortcuts');
    }finally{await keyboardContext.close();}
    const labContext=await browser.newContext({viewport:{width:390,height:844}});
    try{
      const page=await labContext.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/water-lab.html`,{waitUntil:'networkidle'});
      const snapshot=()=>page.evaluate(async()=>(await import('./src/water-lab.js')).getWaterLabState());
      const steps=count=>page.evaluate(count=>{for(let i=0;i<count;i++)document.querySelector('#lab-step').click();},count);
      assert.equal((await snapshot()).time,0);await steps(8);
      const floating=await snapshot();assert.ok(floating.submergedFraction>0&&floating.submergedFraction<1);
      await page.locator('#lab-scenario').selectOption('sink');await steps(24);
      const sunk=await snapshot();assert.ok(Math.abs(sunk.submergedFraction-1)<1e-9);assert.ok(Math.abs(sunk.body.y+sunk.body.height-8)<1e-7);
      await page.locator('#lab-scenario').selectOption('current');await steps(8);
      assert.ok((await snapshot()).body.x>3.3,'the current carries the neutral-density body');
      await page.locator('#lab-run').click();await page.waitForTimeout(200);
      await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-pause')));
      assert.equal(await page.locator('#lab-run').textContent(),'Run simulation');
      const stopped=(await snapshot()).time;await page.waitForTimeout(200);assert.equal((await snapshot()).time,stopped);
      await page.locator('#lab-density').fill('0');await page.locator('#lab-density').press('Tab');
      assert.equal(await page.locator('#lab-step').isDisabled(),true,'invalid parameters cannot run the test scene');
      assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.screenshot({path:path.join(out,'water-lab-390x844.png'),fullPage:true});
      results.push({checks:['water test scene float/sink/current','bounds and readable measurements','native pause stops test scene','invalid parameters rejected'],deviceExecution:false});
      console.log('PASS water physics development scene');
    }finally{await labContext.close();}
    const recoveryContext=await browser.newContext({viewport:{width:390,height:844}});
    try{
      const page=await recoveryContext.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'networkidle'});
      await page.evaluate(async()=>{
        const state=(await import('./src/engine.js')).createLevel(2);state.phase='wave';state.events=[null,{type:42}];
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{await store.saveAuto(state);}finally{store.close();}
      });
      await page.reload({waitUntil:'networkidle'});await page.locator('#resume-button').waitFor();
      await page.locator('#resume-button').click();
      await waitForAsync(page,async()=>{const runtime=(await import('./src/main.js')).getRuntimeStats();return !runtime.paused&&runtime.phase==='wave'&&runtime.elapsed>0;});
      await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-pause')));
      await page.locator('#pause-overlay').waitFor({state:'visible'});
      assert.equal(await page.locator('#pause-overlay').isVisible(),true);assert.deepEqual(errors,[]);
      results.push({checks:['malformed stored effects cannot stop recovery rendering','restored combat resumes and pauses'],deviceExecution:false});
      console.log('PASS malformed transient save effects are discarded on recovery');
    }finally{await recoveryContext.close();}
    // Exercise the packaged origin and host lifecycle contract in a browser.
    // This checks JS behavior, not Android Activity or physical-device execution.
    const nativeContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
    try{
      const requests=[],errors=[],nativeOrigin='https://appassets.androidplatform.net',assetPrefix='/assets/site/';
      let delayStorageModule=false;
      await nativeContext.route('**/*',async route=>{
        const url=new URL(route.request().url());requests.push(url.href);
        if(url.origin!==nativeOrigin||!url.pathname.startsWith(assetPrefix))return route.fulfill({status:403,body:'Unexpected packaged request'});
        if(delayStorageModule&&url.pathname.endsWith('/src/storage.js'))await new Promise(resolve=>setTimeout(resolve,350));
        const relative=decodeURIComponent(url.pathname.slice(assetPrefix.length))||'index.html',filename=path.resolve(root,relative);
        if(!filename.startsWith(root+path.sep))return route.fulfill({status:403,body:'Invalid asset path'});
        try{return await route.fulfill({status:200,contentType:mime[path.extname(filename)]||'application/octet-stream',body:await fs.readFile(filename)});}catch{return route.fulfill({status:404,body:'Missing asset'});}
      });
      const page=await nativeContext.newPage();page.on('pageerror',error=>errors.push(error.message));
      await page.goto(nativeOrigin+assetPrefix,{waitUntil:'networkidle'});
      await page.getByRole('button',{name:'Main campaign',exact:true}).tap();
      const emergency=()=>page.evaluate(async()=>{const record=JSON.parse(localStorage.getItem('slimewar-emergency'));return record?(await import('./src/storage.js')).decodeState(record.snapshot):null;});
      const pausedSnapshot=()=>waitForAsync(page,async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return(await store.loadAuto())?.session?.paused===true;}finally{store.close();}});
      await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-pause')));
      assert.equal((await emergency()).session.paused,true,'native pause writes a synchronous paused checkpoint');
      await pausedSnapshot();await page.reload({waitUntil:'networkidle'});
      assert.equal(await page.locator('#pause-overlay').isVisible(),true,'build-phase recovery starts paused');
      await page.locator('#resume-button').tap();await page.locator('#start-button').tap();await page.waitForTimeout(300);
      await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-pause')));
      const paused=await emergency();assert.equal(paused.phase,'wave');assert.equal(paused.session.paused,true);
      await page.waitForTimeout(400);await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-pause')));
      const stillPaused=await emergency();assert.equal(stillPaused.elapsed,paused.elapsed);assert.equal(stillPaused.coins,paused.coins);assert.equal(stillPaused.flood.expansionPoints,paused.flood.expansionPoints);
      await pausedSnapshot();
      // Deliver a host pause before the controller can load its storage module.
      // Durable state is real IndexedDB; only module transport is delayed.
      await page.evaluate(()=>localStorage.removeItem('slimewar-emergency'));
      await page.addInitScript(()=>{window.__slimewarNativePaused=true;window.dispatchEvent(new Event('slimewar:native-pause'));});
      delayStorageModule=true;await page.reload({waitUntil:'networkidle'});delayStorageModule=false;
      assert.equal(await page.locator('#pause-overlay').isVisible(),true,'pending native pause survives delayed storage bootstrap');
      const earlyPause=await emergency();
      assert.ok(earlyPause,'early pause creates a new synchronous recovery record after initialization');
      assert.equal(earlyPause.elapsed,paused.elapsed);assert.equal(earlyPause.session.paused,true);
      await page.locator('#resume-button').tap();await page.waitForTimeout(300);
      await page.evaluate(()=>window.dispatchEvent(new Event('slimewar:native-back')));
      await page.getByRole('heading',{name:'Hold the Flood.',exact:true}).waitFor();
      const back=await emergency();assert.equal(back.session.paused,true);assert.ok(back.elapsed>paused.elapsed,'only explicit Resume advances combat');
      assert.equal(await page.locator('#menu').evaluate(element=>element.open),true);
      assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).length),0,'packaged assets do not install a service worker');
      assert.equal(requests.some(url=>new URL(url).pathname.endsWith('/sw.js')),false);assert.deepEqual(errors,[]);
      results.push({host:'simulated Android asset origin',checks:['synchronous native-pause emergency snapshot','build-phase paused recovery','combat freezes until explicit resume','early native pause survives delayed storage bootstrap','native-back opens main menu and saves','packaged origin skips service worker'],deviceExecution:false});
      console.log('PASS packaged-origin JavaScript lifecycle contract (simulated host events)');
    }finally{await nativeContext.close();}
    const durableContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
    try{
      const page=await durableContext.newPage();await page.goto(`http://127.0.0.1:${server.address().port}/bundled/`,{waitUntil:'networkidle'});
      const stress=await page.evaluate(async()=>{
        const {createLevel,placeTower}=await import('./src/engine.js');const {openSaveStore,encodeState}=await import('./src/storage.js');const store=await openSaveStore();
        try{
          const state=createLevel(100);state.coins=1000;placeTower(state,'barracks',5,5);
          for(let index=0;index<state.tiles.length;index++){state.tiles[index].elevation=(index%201)*10-1000;state.tiles[index].slime=(index%31)/10;}
          const bytes=JSON.stringify(encodeState(state)).length;
          for(let index=0;index<10;index++)await store.saveSlot(index,state);
          const slots=await store.listSlots();const loaded=await store.loadSlot(9);
          return{backend:store.backend,slots:slots.filter(slot=>slot.exists).length,tiles:loaded.tiles.length,lastHeight:loaded.tiles[19999].elevation,bytesPerSnapshot:bytes};
        }finally{await store.close();}
      });
      assert.equal(stress.backend,'indexedDB');assert.equal(stress.slots,10);assert.equal(stress.tiles,20000);assert.ok(stress.bytesPerSnapshot*10>5*1024*1024,'stress exceeds localStorage budget');
      await page.reload({waitUntil:'networkidle'});
      const reopened=await page.evaluate(async()=>{const store=await(await import('./src/storage.js')).openSaveStore();try{return{slots:(await store.listSlots()).filter(s=>s.exists).length,height:(await store.loadSlot(9)).tiles[19999].elevation};}finally{await store.close();}});
      assert.equal(reopened.slots,10);assert.equal(reopened.height,stress.lastHeight);
      await page.getByRole('button',{name:'Main campaign',exact:true}).tap();
      await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
      await durableContext.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});
      await page.locator('#menu-button').waitFor();assert.equal(await page.locator('#menu').evaluate(element=>element.open),false);
      results.push({stress,checks:['ten fragmented saves exceed localStorage size but persist in IndexedDB','slot data survives reload','offline cached launch and automatic resume']});
      console.log('PASS ten heavy IndexedDB saves and offline resume');
    }finally{await durableContext.close();}
    await fs.writeFile(path.join(out,'results.json'),JSON.stringify({browser:browser.version(),results},null,2)+'\n');
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error.stack);process.exitCode=1;});
