/** Real-browser acceptance for regions, new defenses, tactical orders and recovery.
 * Test fixtures write through the real IndexedDB store; the application exposes
 * no mutable state or fault-injection API for these checks.
 */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const registerFoundryScenario = require('./foundry-browser.cjs');
const registerCacheRecovery = require('./cache-recovery-browser.cjs');
const root = path.resolve(__dirname, '..');
const upgradesOnly = process.argv.includes('--tower-upgrades');
const output = path.join(root, 'release', upgradesOnly ? 'upgrade-browser' : 'expansion-browser');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.json':'application/json', '.webmanifest':'application/manifest+json' };
const waveFramePattern = [10,20,30,40];

async function run() {
  const serverFixtures = new Map();
  let serveBundleAtRoot=false;
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const fixture = serverFixtures.get(pathname);
      if (fixture) {
        fixture.requests++;
        if(fixture.wait)await fixture.wait;
        return response.writeHead(fixture.status, {'Cache-Control':'no-store','Content-Type':fixture.type || 'text/plain', ...fixture.headers})
          .end(fixture.body ?? 'Temporary acceptance fixture response.');
      }
      if (pathname === '/fixture-seed.html') {
        response.setHeader('Content-Type','text/html');
        return response.end('<!doctype html><title>Acceptance fixture setup</title>');
      }
      const bundleScope=['/bundled/','/bundled-peer/'].find(scope=>pathname.startsWith(scope));
      const bundled=!!bundleScope||serveBundleAtRoot;
      const base = bundled ? path.join(root, 'release', 'site') : root;
      const relative=bundleScope?pathname.slice(bundleScope.length-1):pathname;
      const filename = path.resolve(base, '.' + (relative === '/' ? '/index.html' : relative));
      if (!filename.startsWith(base + path.sep)) return response.writeHead(403).end();
      response.setHeader('Content-Type', types[path.extname(filename)] || 'application/octet-stream');
      response.setHeader('Cache-Control', 'no-store');
      response.end(await fs.readFile(filename));
    } catch { response.writeHead(404).end(); }
  });
  let browser;
  const results = [];
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox'] });
    const origin = `http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output, { recursive:true });
    const frame = page => page.evaluate(async () => {
      if(window.__advanceScoutingFrames){
        // Module startup may still be restoring IndexedDB after navigation settles.
        await import('./src/main.js');
        window.__advanceScoutingFrames(2,0);return;
      }
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const advanceScoutingFrames = (page,count) => page.evaluate(count=>window.__advanceScoutingFrames(count,100),count);
    const advanceMixedFrames = (page,count,pattern=waveFramePattern) => page.evaluate(({count,pattern})=>{
      for(let index=0;index<count;index++)window.__advanceScoutingFrames(1,pattern[index%pattern.length]);
    },{count,pattern});
    const stats = page => page.evaluate(async () => (await import('./src/main.js')).getRuntimeStats());
    const saved = (page,slot=null) => page.evaluate(async slot => {
      const store = await (await import('./src/storage.js')).openSaveStore();
      try { return await (slot===null?store.loadAuto():store.loadSlot(slot)); } finally { await store.close(); }
    },slot);
    const idle = page => waitForAsync(page, async () => {
      const s = (await import('./src/main.js')).getRuntimeStats().autosave;
      return s.pending === 0 && s.inFlight === 0 && !s.queuedResets;
    });
    const noOverflow = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal page overflow');
    async function scenario(name, action, options={}) {
      if(upgradesOnly && !name.includes('upgrade') && !name.startsWith('authentic 0.4'))return;
      const context = await browser.newContext({ viewport:options.viewport || {width:1440,height:900}, hasTouch:!!options.touch, serviceWorkers:options.offline ? 'allow' : 'block' });
      const errors = [];
      let page;
      try {
        await context.addInitScript(() => { window.__expansionUnhandled=[];window.addEventListener('unhandledrejection', event => window.__expansionUnhandled.push(String(event.reason))); });
        if(options.controlledClock)await context.addInitScript(()=>{
          // Drive the ordinary game frame loop without charging UI interaction time to the wave.
          const callbacks=new Map();let nextId=0,clock=100;
          window.requestAnimationFrame=callback=>{const id=++nextId;callbacks.set(id,callback);return id;};
          window.cancelAnimationFrame=id=>callbacks.delete(id);
          window.__advanceScoutingFrames=(count,stepMs)=>{
            for(let frame=0;frame<count;frame++){
              clock+=stepMs;
              const pending=[...callbacks.keys()];
              if(!pending.length)throw Error('Scouting requires an active game frame loop.');
              for(const id of pending){const callback=callbacks.get(id);callbacks.delete(id);if(callback)callback(clock);}
            }
          };
        });
        page = await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + (options.offline ? '/bundled/' : '/'), {waitUntil:'networkidle'});
        await page.getByRole('button', {name:'Main campaign',exact:true}).waitFor();
        const detail = await action(page, context);
        await noOverflow(page);
        assert.deepEqual(errors, [], 'no unhandled browser exceptions');
        assert.deepEqual(await page.evaluate(() => window.__expansionUnhandled), [], 'no unhandled rejected operations');
        results.push({name,status:'PASS',detail,deviceExecution:false});
        console.log(`PASS ${name}`);
      } catch (error) {
        console.error('FAILED SCENARIO', name, JSON.stringify(await page?.evaluate(async () => ({
          stats:(await import('./src/main.js')).getRuntimeStats(),
          menu:document.querySelector('#menu-content')?.textContent,
          notice:document.querySelector('#notification')?.textContent,
        })).catch(() => null), null, 2));
        throw error;
      } finally { await context.close(); }
    }
    async function seedProgress(page, completed) {
      await page.evaluate(async completed => {
        const store = await (await import('./src/storage.js')).openSaveStore();
        try { await store.writeProgress({completed}); } finally { await store.close(); }
      }, completed);
      await page.reload({waitUntil:'networkidle'});
      await page.getByRole('button', {name:'Main campaign',exact:true}).waitFor();
    }
    async function jump(page, x, y) {
      await page.locator('#view-settings').evaluate(element => { element.open=true; });
      await page.locator('#jump-column').fill(String(x+1));await page.locator('#jump-row').fill(String(y+1));await page.locator('#jump-button').click();
      await page.locator('#view-settings').evaluate(element => { element.open=false; });
      await page.locator('#battlefield').scrollIntoViewIfNeeded();await frame(page);
    }
    async function selectAt(page, x, y) {
      await jump(page,x,y);await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);
    }

    async function seedBriefing(page,{level,mode='campaign',seed=73491,coins=100,expedition,largeText=false,planBuild=false,assault,waveSpeed,captureSeconds}) {
      await page.goto(origin+'/fixture-seed.html',{waitUntil:'networkidle'});
      const fixture=await page.evaluate(async({level,mode,seed,coins,expedition,largeText,planBuild,assault,waveSpeed,waveFramePattern,captureSeconds})=>{
        const game=await import('./src/engine.js');
        const state=expedition?game.createExpedition(expedition,seed):game.createLevel(level,mode,seed);
        state.coins=coins;
        if(waveSpeed){
          if(!game.startWave(state).ok||!game.usePurge(state,state.flood.x,state.flood.y).ok)throw Error('Could not start the wave rollover fixture.');
          // Seed the first 24 active seconds with ordinary engine ticks. The browser
          // delivers the final second around actual pause, save and restore controls.
          const cycles=240/waveSpeed;
          for(let cycle=0;cycle<cycles;cycle++){
            for(const milliseconds of waveFramePattern)game.tick(state,milliseconds/1000*waveSpeed);
          }
          if(!game.validateState(state))throw Error('Invalid wave rollover fixture.');
        }
        if(captureSeconds!==undefined){
          if(!game.placeTower(state,'bolt',5,3).ok||!game.startWave(state).ok)throw Error('Could not start the capture fixture.');
          game.tick(state,captureSeconds);
          if(!game.validateState(state)||state.phase!=='wave'||!state.objective.captured||state.objective.contested)throw Error('Invalid capture fixture.');
        }
        let assaultSites;
        if(assault){
          const {bolt,mortar}=game.TOWER_TYPES;
          const distance=tile=>Math.hypot(tile.x-state.flood.x,tile.y-state.flood.y);
          if(!game.startWave(state).ok)throw Error('Could not start the assault fixture.');
          game.tick(state,assault==='home'?30:20);
          // Spend a real pulse on the Flood beside home, away from the source.
          const kills=state.kills;
          if(!game.usePurge(state,state.core.x,state.core.y-1).ok||state.kills<=kills)throw Error('The home pulse must clear nearby Flood.');
          const cannonSites=state.tiles.filter(tile=>tile.terrain==='grass'&&distance(tile)>0&&distance(tile)<=bolt.range);
          const outerSites=state.tiles.filter(tile=>distance(tile)>bolt.range&&distance(tile)<=mortar.range);
          const usableMortar=tile=>game.quoteTowerPlacement(state,'mortar',tile.x,tile.y).ok;
          if(assault==='home'){
            for(const tile of outerSites.filter(usableMortar)){
              if(!game.placeTower(state,'barrier',tile.x,tile.y).ok)throw Error('Could not occupy a clear mortar pad.');
            }
          }
          assaultSites={
            cannonSites:cannonSites.length,wetCannonSites:cannonSites.filter(tile=>tile.slime>0).length,
            clearMortarSites:outerSites.filter(usableMortar).length,
          };
        }
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{
          if(store.backend!=='indexedDB')throw Error('Mission scouting requires real IndexedDB');
          await store.writeSettings({quality:360,audio:false,announcements:false,planBuild,largeText});
          await store.writeProgress({completed:Array.from({length:mode==='replay'?level:level-1},(_,index)=>index+1)});
          await store.saveAuto(state);localStorage.removeItem('slimewar-emergency');
        }finally{await store.close();}
        return assaultSites;
      },{level,mode,seed,coins,expedition,largeText,planBuild,assault,waveSpeed,waveFramePattern,captureSeconds});
      await page.goto(origin+'/',{waitUntil:'networkidle'});await frame(page);await idle(page);
      return fixture;
    }

    async function openBriefing(page,action='Scout a cannon position') {
      await page.locator('#mission-briefing-button').click();
      await page.getByRole('heading',{name:'Mission briefing',exact:true}).waitFor();await idle(page);
      return page.getByRole('button',{name:action,exact:true});
    }

    async function battlefieldTilePosition(page,point) {
      const canvas=page.locator('#battlefield');await canvas.scrollIntoViewIfNeeded();await frame(page);
      const box=await canvas.boundingBox(),{camera}=await stats(page);
      assert.ok(box,'the battlefield has a visible touch surface');
      const x=box.x+box.width/2+(point.x+.5-camera.x)*camera.zoom;
      const y=box.y+box.height/2+(point.y+.5-camera.y)*camera.zoom;
      const viewport=page.viewportSize();
      assert.ok(x>=0&&x<viewport.width&&y>=0&&y<viewport.height,'the focused tile is visible on the phone');
      return{x,y};
    }

    async function tapBattlefieldTile(page,point) {
      const {x,y}=await battlefieldTilePosition(page,point);
      await page.touchscreen.tap(x,y);await frame(page);
    }

    const planPresentation=(page,point,ward=false)=>page.evaluate(async ({point,ward})=>{
      const {getRuntimeStats,getViewStats}=await import('./src/main.js');
      const {camera,elapsed,resources,ui}=getRuntimeStats();
      const canvas=document.querySelector('#battlefield');
      const bounds=canvas.getBoundingClientRect();
      const x=bounds.width/2+(point.x+.5-camera.x)*camera.zoom;
      const y=bounds.height/2+(point.y+.5-camera.y)*camera.zoom;
      const scaleX=canvas.width/bounds.width,scaleY=canvas.height/bounds.height;
      const pixels=canvas.getContext('2d').getImageData(
        Math.floor((x-camera.zoom)*scaleX),Math.floor((y-camera.zoom)*scaleY),
        Math.ceil(2*camera.zoom*scaleX),Math.ceil(2*camera.zoom*scaleY),
      ).data;
      let readyPixels=0,blockedPixels=0;
      for(let i=0;i<pixels.length;i+=4){
        const red=pixels[i],green=pixels[i+1],blue=pixels[i+2];
        if(red===24&&green===91&&blue===83)readyPixels++; // #185b53, ready outline
        if(red===125&&green===41&&blue===56)blockedPixels++; // #7d2938, blocked outline
      }
      return{
        elapsed,resources,hudBank:document.querySelector('#resources-value').textContent,hudRenders:ui.renders,
        quotes:ward?ui.wardPreviewQuotes:ui.towerPlanQuotes,
        visible:getViewStats()[ward?'wardPreviewVisible':'buildPlanVisible'],
        disabled:document.querySelector('#build-plan-confirm').disabled,
        status:document.querySelector('#build-plan-status').textContent,
        wardStatus:ward?document.querySelector('#ward-preview-status').textContent:null,readyPixels,blockedPixels,
      };
    },{point,ward});

    async function assertScoutPreview(page,point,label) {
      const overlay=page.locator('#pause-overlay'),target=page.locator('#scout-target');
      const guidance=page.locator('#scout-guidance');
      const resume=page.locator('#resume-button');
      assert.equal(await overlay.isVisible(),true);
      assert.match(await overlay.getAttribute('class'),/\bscout-preview\b/);
      assert.equal(await target.isVisible(),true);
      const text=await target.textContent();
      assert.match(text,label);
      assert.match(text,new RegExp(`\\bcolumn\\s+${point.x+1}\\b`,'i'));
      assert.match(text,new RegExp(`\\brow\\s+${point.y+1}\\b`,'i'));
      assert.equal(await guidance.isVisible(),true);
      assert.match(await guidance.textContent(),/\bResume\b/);
      assert.doesNotMatch(await page.locator('#notification').getAttribute('class'),/\bvisible\b/);
      assert.equal(await page.locator('#battlefield').getAttribute('aria-describedby'),'scout-target scout-guidance');
      assert.equal(await resume.isVisible(),true);
      assert.equal(await resume.isEnabled(),true);
      assert.equal(await resume.textContent(),'Resume defense');

      const position=await battlefieldTilePosition(page,point);
      const clear=await overlay.evaluate((overlay,{x,y})=>{
        const canvas=document.querySelector('#battlefield');
        return overlay.getBoundingClientRect().top>=canvas.getBoundingClientRect().bottom-.5
          &&document.elementFromPoint(x,y)===canvas;
      },position);
      assert.equal(clear,true,'the pause controls are below the canvas and the target tile is unobstructed');
      await target.scrollIntoViewIfNeeded();
      const readable=await target.evaluate(readout=>{
        const bounds=readout.getBoundingClientRect();
        return bounds.left>=0&&bounds.right<=innerWidth&&bounds.top>=0&&bounds.bottom<=innerHeight;
      });
      assert.equal(readable,true,'the full target readout fits on the phone viewport');
    }

    async function assertOrdinaryPause(page) {
      const overlay=page.locator('#pause-overlay');
      assert.equal(await overlay.isVisible(),true);
      assert.doesNotMatch(await overlay.getAttribute('class'),/\bscout-preview\b/);
      assert.equal(await page.locator('#scout-target').isVisible(),false);
      assert.equal(await page.locator('#scout-guidance').isVisible(),false);
      const overCanvas=await overlay.evaluate(element=>element.getBoundingClientRect().top<document.querySelector('#battlefield').getBoundingClientRect().bottom);
      assert.equal(overCanvas,true,'ordinary pause still overlays the battlefield');
    }

    const checkpointContents = ({checkpointAt,...contents})=>contents;
    function assertNear(value,expected,label){
      assert.ok(Math.abs(value-expected)<1e-7,`${label} expected ${expected}, got ${value}`);
    }
    async function startWaveRollover(page,speed){
      await seedBriefing(page,{level:2,seed:4,waveSpeed:speed});
      if(speed===2)await page.locator('#speed-button').tap();
      await frame(page);await idle(page);
      const starting=await saved(page);
      assert.deepEqual(starting.session,{speed,paused:true});
      assertNear(starting.elapsed,24,'fixture elapsed');
      assertNear(starting.purgeCooldown,1,'initial pulse cooldown');
      const finalFrame=waveFramePattern.at(-1),framesToBoundary=40/speed;

      await page.locator('#resume-button').tap();await frame(page);
      await advanceMixedFrames(page,framesToBoundary-1);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const before=await saved(page),remaining=finalFrame/1000*speed;
      assert.equal(before.level,2);assert.equal(before.phase,'wave');assert.equal(before.wave,1);
      assert.deepEqual(before.session,{speed,paused:true});
      assertNear(before.elapsed,25-remaining,'paused elapsed');
      assertNear(before.waveTime,25-remaining,'paused wave time');
      assertNear(before.coins,100+(25-remaining)*100,'paused income');
      assertNear(before.purgeCooldown,remaining,'paused pulse cooldown');
      await advanceMixedFrames(page,12);await idle(page);
      assert.deepEqual(await saved(page),before,'delivering paused frames leaves the durable checkpoint untouched');
      const frozen=await stats(page);
      assert.equal(frozen.paused,true);assert.equal(frozen.elapsed,before.elapsed);assert.equal(frozen.resources,before.coins);
      return {before,finalFrame,framesToBoundary};
    }

    async function finishWaveRollover(page,speed,restoration,{before,finalFrame,framesToBoundary}){
      const restored=await saved(page);
      assert.deepEqual(checkpointContents(restored),checkpointContents(before),'restore preserves the entire paused battle');
      assert.deepEqual(restored.session,{speed,paused:true});
      await advanceMixedFrames(page,8);await idle(page);
      assert.deepEqual(await saved(page),restored,'restored pause freezes the next ticks');

      await page.locator('#resume-button').tap();await frame(page);
      await advanceMixedFrames(page,1,[finalFrame]);
      const pulse=page.locator('#pulse-button');
      assert.equal(await pulse.isEnabled(),true,'the live pulse control becomes ready on the rollover frame');
      assert.equal(await pulse.textContent(),'Nature’s pulse');
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const rolled=await saved(page);
      assert.equal(rolled.phase,'wave');assert.equal(rolled.wave,2);
      assertNear(rolled.elapsed,25,'rollover elapsed');
      assertNear(rolled.waveTime,0,'rollover wave time');
      assertNear(rolled.waveRemaining,25,'time until next rollover');
      assertNear(rolled.coins,2600,'rollover income');
      assert.equal(rolled.purgeCooldown,0,'the durable checkpoint records a ready pulse at exactly 25 active seconds');
      assert.deepEqual(rolled.session,{speed,paused:true});
      assert.equal((await stats(page)).faulted,false);

      await page.locator('#resume-button').tap();await frame(page);
      assert.equal(await pulse.textContent(),'Nature’s pulse');assert.equal(await pulse.isEnabled(),true);
      const source={x:rolled.flood.x,y:rolled.flood.y};
      await jump(page,source.x,source.y);
      await pulse.tap();await frame(page);
      await tapBattlefieldTile(page,source);
      const nextFrames=[13,29,31],nextSeconds=nextFrames.reduce((sum,ms)=>sum+ms,0)/1000*speed;
      await advanceMixedFrames(page,nextFrames.length,nextFrames);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const continued=await saved(page),runtime=await stats(page);
      assert.equal(continued.wave,2);assert.equal(continued.level,2);assert.equal(continued.flood.hp,1000);
      assertNear(continued.elapsed,25+nextSeconds,'continued elapsed');
      assertNear(continued.coins,2600+nextSeconds*100,'continued income');
      assertNear(continued.purgeCooldown,25-nextSeconds,'second cast cooldown');
      assert.deepEqual(runtime.campaignHistory.completed,[1]);assert.equal(runtime.campaignHistory.available,true);
      assert.equal(runtime.faulted,false);assert.equal(runtime.paused,true);
      return {
        level:2,speed,restoration,framePatternMilliseconds:waveFramePattern,framesToBoundary,
        pausedTimersUnchanged:true,restoredCheckpointExact:true,completionRecordUnchanged:true,
        boundaryWave:rolled.wave,boundaryElapsed:rolled.elapsed,boundaryCoins:rolled.coins,boundaryCooldown:rolled.purgeCooldown,
        boundaryPulseReadyBeforePause:true,pulseActivatedAfterRollover:true,nextTickElapsed:continued.elapsed,
      };
    }

    async function prepareCaptureRestore(page,speed){
      await seedBriefing(page,{level:1,seed:4,captureSeconds:speed===1?28.9:29.9});
      let wholeSecondHoldLabel;
      if(speed===1){
        await page.locator('#resume-button').tap();await frame(page);
        await advanceMixedFrames(page,3,[20,30,50]);
        await page.locator('#pause-button').tap();await frame(page);await idle(page);
        const whole=await saved(page);
        assertNear(whole.objective.holdTime,29,'exact held second');
        wholeSecondHoldLabel=await page.locator('#objective-value').textContent();
        assert.equal(wholeSecondHoldLabel,'29 / 30 seconds · Holding','floating-point residue cannot hide a completed held second');
        await page.locator('#resume-button').tap();await frame(page);
        await advanceScoutingFrames(page,9);
        await page.locator('#pause-button').tap();await frame(page);await idle(page);
      }else{
        await page.locator('#speed-button').tap();await frame(page);await idle(page);
      }
      const before=await saved(page);
      assert.equal(before.phase,'wave');assert.deepEqual(before.session,{speed,paused:true});
      assertNear(before.elapsed,29.9,'paused elapsed');
      assertNear(before.objective.holdTime,29.9,'paused capture hold');
      assertNear(before.coins,3020,'paused income');
      assert.deepEqual({held:before.objective.captured,contested:before.objective.contested,home:before.core.hp,source:before.flood.hp},
        {held:true,contested:false,home:1000,source:1000});
      assert.notEqual(before.usedCheats,true);assert.equal(before.cheats.enabled,false);
      assert.equal(before.towers.length,1);assert.equal(before.towers[0].spent,70);
      await advanceMixedFrames(page,12);await idle(page);
      assert.deepEqual(await saved(page),before,'paused time and income leave the saved capture unchanged');
      assert.deepEqual((await stats(page)).campaignHistory.completed,[]);
      return {before,wholeSecondHoldLabel};
    }

    async function finishCaptureRestore(page,speed,restoration,before){
      await assertOrdinaryPause(page);
      const restored=await saved(page);
      assert.deepEqual(checkpointContents(restored),checkpointContents(before),'the restored battle preserves the entire paused hold');
      assert.deepEqual(restored.session,{speed,paused:true});
      await advanceMixedFrames(page,8);await idle(page);
      assert.deepEqual(await saved(page),restored,'the restored capture waits for resume');
      const initial=(await stats(page)).campaignHistory;
      assert.deepEqual(initial.completed,[]);

      await page.locator('#resume-button').tap();await frame(page);
      await advanceMixedFrames(page,1,[100/speed]);
      await page.getByRole('heading',{name:'Grove secured.',exact:true}).waitFor();
      const next=page.getByRole('button',{name:'Next campaign level',exact:true});
      await next.waitFor();await idle(page);
      const finished=await stats(page),report=finished.debrief.report;
      assert.equal(finished.phase,'won');assert.equal(finished.completion.status,'saved');
      assert.deepEqual(finished.campaignHistory.completed,[1]);
      assert.equal(finished.campaignHistory.revision,initial.revision+1,'the victory adopts campaign progress once');
      assert.deepEqual(report.objective,{type:'capture',holdTime:30,holdRequired:30,captured:true,contested:false,endless:false});
      assert.equal(report.outcome,'won');assertNear(report.elapsed,30,'victory elapsed');
      assertNear(report.resources.bank,3030,'victory income');
      assert.match(await page.locator('#debrief-objective').textContent(),/30(?:\.0)? \/ 30(?:\.0)? active seconds/);
      const activeTimeLabel=await page.locator('#debrief-metrics div').filter({has:page.getByText('Active time',{exact:true})}).locator('dd').textContent();
      assert.equal(activeTimeLabel,'0:30','the capture debrief displays 30 completed active seconds');
      const resourceBankLabel=await page.locator('#debrief-metrics div').filter({has:page.getByText('Resources remaining',{exact:true})}).locator('dd').textContent();
      assert.equal(resourceBankLabel,'3,030 points','the capture debrief displays all whole resources earned');
      assert.match(await page.locator('#result-next-level').textContent(),/Level 002/);

      await next.tap();await frame(page);await idle(page);
      const checkpoint=await saved(page),progress=await page.evaluate(async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{return(await store.readCampaignProgress()).progress;}finally{await store.close();}
      });
      assert.equal(checkpoint.level,2);assert.equal(checkpoint.phase,'build');
      assert.deepEqual(progress.completed,[1]);
      assert.equal((await stats(page)).campaignHistory.revision,finished.campaignHistory.revision);
      return{
        level:1,speed,restoration,pausedHold:restored.objective.holdTime,
        pausedTimersUnchanged:true,restoredCheckpointExact:true,activeTimeLabel,resourceBankLabel,rawElapsed:report.elapsed,holdRequired:report.objective.holdRequired,
        held:report.objective.holdTime,finalCoins:report.resources.bank,completed:progress.completed,
        singleProgressUpdate:true,nextLevel:checkpoint.level,nextCheckpointDurable:true,
      };
    }

    const openingCannon={x:5,y:3};
    const cannonCard=page=>page.locator('.tower-card[data-type="bolt"]');
    async function prepareResourceThreshold(page,{speed,pattern,rounds,price,observeShortfall}){
      await seedBriefing(page,{level:1,seed:4});
      await page.locator('#resume-button').tap();await frame(page);
      await cannonCard(page).tap();
      await jump(page,openingCannon.x,openingCannon.y);
      await tapBattlefieldTile(page,openingCannon);
      await idle(page);
      const built=await saved(page);
      assert.equal(built.coins,30);
      assert.deepEqual(built.towers.map(({type,x,y,level,spent})=>({type,x,y,level,spent})),[{type:'bolt',...openingCannon,level:1,spent:70}]);

      if(speed===2)await page.locator('#speed-button').tap();
      await page.locator('#start-button').tap();await frame(page);
      const frameCount=pattern.length*rounds;
      if(observeShortfall){
        // At 100 points per active second, the last point takes 10 active milliseconds.
        const lastPointMilliseconds=10/speed;
        await advanceMixedFrames(page,frameCount-1,pattern);
        await advanceMixedFrames(page,1,[pattern.at(-1)-lastPointMilliseconds]);
        await observeShortfall();
        await advanceMixedFrames(page,1,[lastPointMilliseconds]);
      }else await advanceMixedFrames(page,frameCount,pattern);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const before=await saved(page);
      const elapsed=pattern.reduce((total,milliseconds)=>total+milliseconds,0)*rounds*speed/1000;
      assert.equal(before.phase,'wave');
      assert.deepEqual(before.session,{speed,paused:true});
      assertNear(before.elapsed,elapsed,'elapsed at resource threshold');
      assert.equal(30+100*elapsed,price,'the frame pattern earns exactly enough from starting nodes');
      assert.ok(before.coins<price,`the saved bank reproduces the precision gap at ${price}: ${before.coins}`);
      assertNear(before.coins,price,'raw bank after ordinary node income');
      return before;
    }

    async function startScoutingWave(page) {
      const opening=await stats(page);assert.equal(opening.phase,'build');assert.equal(opening.paused,true);
      await page.locator('#pause-button').click();await page.locator('#start-button').click();
      // Process Start before delivering frames that represent active time.
      await frame(page);
      await advanceScoutingFrames(page,5);
      const active=await stats(page);
      assert.equal(active.phase,'wave');assert.equal(active.paused,false);
      assert.ok(Math.abs(active.elapsed-.5)<1e-6);assert.ok(active.resources>=140);
    }

    async function scoutAndBuild(page,scout,{level,mode,objective,radius}) {
      const before=await saved(page),runtime=await stats(page);
      assert.equal(runtime.mode,mode);assert.equal(runtime.level,level);assert.equal(runtime.paused,true);
      assert.equal(before.objective.type,objective);assert.equal(before.towers.length,0);assert.equal(before.coins,100);
      assert.equal(runtime.campaignHistory.available,true);
      assert.equal(runtime.campaignHistory.completed.length,mode==='replay'?level:level-1);
      const target=objective==='capture'?before.neutral:before.flood;
      await scout.click();
      await page.locator('#menu').waitFor({state:'hidden'});await frame(page);await idle(page);
      const after=await stats(page),point=after.cursor;
      assert.ok(point&&Math.hypot(point.x-target.x,point.y-target.y)<=radius,'cursor stays within the current objective range');
      assert.notDeepEqual(point,{x:target.x,y:target.y},'the target node itself is reserved');
      assert.equal(after.paused,true);assert.equal(after.resources,before.coins);assert.equal(after.elapsed,before.elapsed);
      assert.equal(after.runEpoch,runtime.runEpoch);assert.equal(after.planning.proposal,null);
      assert.equal(await page.locator('.tower-card[data-type="bolt"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#pan-button').getAttribute('aria-pressed'),'false');
      assert.equal(await page.locator('#battlefield').evaluate(canvas=>document.activeElement===canvas),true);
      await assertScoutPreview(page,point,/cannon/i);
      const candidate=await page.evaluate(async point=>{
        const game=await import('./src/engine.js'),{camera}=(await import('./src/main.js')).getRuntimeStats();
        const bounds=document.querySelector('#battlefield').getBoundingClientRect();
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{
          const state=await store.loadAuto();
          const inView=Math.abs(point.x+.5-camera.x)*camera.zoom<bounds.width/2&&Math.abs(point.y+.5-camera.y)*camera.zoom<bounds.height/2;
          return{quote:game.quoteTowerPlacement(state,'bolt',point.x,point.y),inView};
        }finally{await store.close();}
      },point);
      assert.equal(candidate.quote.ok,true);assert.equal(candidate.quote.cost,70);assert.equal(candidate.inView,true);

      await page.keyboard.press('Enter');await frame(page);await idle(page);
      assert.deepEqual(await saved(page),before,'scouting and Enter while paused leave the whole checkpoint untouched');
      await page.locator('#resume-button').click();await frame(page);
      assert.equal((await stats(page)).paused,false);
      await page.locator('#battlefield').focus();await page.keyboard.press('Enter');await frame(page);await idle(page);
      const built=await saved(page);
      assert.equal(built.towers.length,1);assert.equal(built.towers[0].type,'bolt');assert.equal(built.towers[0].spent,70);
      assert.deepEqual({x:built.towers[0].x,y:built.towers[0].y},point);assert.equal(built.coins,30);
      assert.deepEqual(built.objective,before.objective);
      return{level,mode,objective,scouted:point,objectiveDistance:Math.hypot(point.x-target.x,point.y-target.y),legalCannonQuote:true,scoutKeptPaused:true,scoutPreservedCheckpoint:true,explicitBuildCost:70,pausedScoutCanvasClear:true,pausedScoutTargetReadout:true};
    }

    for (const viewport of [{width:390,height:844},{width:1440,height:900}]) {
      await scenario(`campaign atlas, regional mission and field guide ${viewport.width}x${viewport.height}`, async page => {
        await seedProgress(page, Array.from({length:10},(_,i)=>i+1));
        await page.getByRole('button',{name:'Campaign atlas',exact:true}).click();
        await page.getByRole('heading',{name:'Campaign atlas',exact:true}).waitFor();
        assert.equal(await page.locator('[data-chapter]').count(),10);
        await page.locator('[data-chapter="2"]').click();
        assert.equal(await page.locator('#atlas-missions [data-level]').count(),10);
        await page.getByRole('button',{name:'Briefing for level 12',exact:true}).click();
        await page.getByRole('heading',{name:'Mission 012',exact:true}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Start level 12',exact:true}).isDisabled(),true,'unbeaten future missions remain locked');
        await page.getByRole('button',{name:'Back to campaign atlas',exact:true}).click();
        await page.getByRole('button',{name:'Briefing for level 11',exact:true}).click();
        assert.equal(await page.getByRole('button',{name:'Start level 11',exact:true}).isEnabled(),true);
        const profile = await page.evaluate(async () => (await import('./src/campaign.js')).getMission(11));
        await page.getByRole('button',{name:'Start level 11',exact:true}).click();await frame(page);await idle(page);
        const state=await saved(page), runtime=await stats(page);
        assert.equal(state.level,11);assert.equal(state.tiles.length,20000);assert.equal(state.mission.id,profile.id);
        assert.deepEqual({x:state.core.x,y:state.core.y},profile.home);assert.deepEqual({x:state.flood.x,y:state.flood.y},profile.flood);
        assert.notDeepEqual(profile.home,{x:5,y:8},'a later region uses a new encounter placement');
        assert.ok(Math.abs(runtime.camera.x-state.core.x)<15&&Math.abs(runtime.camera.y-state.core.y)<15,'the initial camera follows the regional home');
        assert.match(await page.locator('#mission-region').textContent(),new RegExp(profile.regionName));
        assert.equal(await page.locator('.tower-card').count(),10);
        await page.locator('#mission-briefing-button').click();
        await page.getByRole('heading',{name:'Mission briefing',exact:true}).waitFor();
        const briefing=await page.locator('#menu-content').textContent();assert.ok(briefing.includes(profile.title)&&briefing.includes(profile.regionName));assert.match(briefing,/80 seconds/);
        await page.locator('#menu-back').click();await page.getByRole('button',{name:'Field guide',exact:true}).click();
        await page.getByRole('heading',{name:'Field guide',exact:true}).waitFor();
        assert.equal(await page.locator('[data-guide-type]').count(),10);
        for(const type of ['arc','medic','relay'])assert.ok((await page.locator(`[data-guide-type="${type}"]`).textContent()).length>80);
        await noOverflow(page);await page.screenshot({path:path.join(output,`field-guide-${viewport.width}x${viewport.height}.png`),fullPage:true});
        await page.locator('#menu-close').click();await frame(page);
        await page.screenshot({path:path.join(output,`region-${viewport.width}x${viewport.height}.png`),fullPage:true});
        return {viewport,chapters:10,chapterMissions:10,lockedLevel:12,launchedLevel:11,region:profile.regionName,defenses:10};
      },{viewport});
    }

    await scenario('mobile regional camera frames all four encounter orientations', async page => {
      const encounters=[];
      for(const level of [11,12,13,14]){
        // Leave the previous app before seeding. Its lifecycle checkpoint must
        // not overwrite the next fixture or win the emergency-record timestamp.
        await page.goto(origin+'/fixture-seed.html',{waitUntil:'networkidle'});
        await page.evaluate(async level=>{
          const state=(await import('./src/engine.js')).createLevel(level);
          const store=await(await import('./src/storage.js')).openSaveStore();
          try{await store.saveAuto(state);localStorage.removeItem('slimewar-emergency');}finally{await store.close();}
        },level);
        await page.goto(origin+'/',{waitUntil:'networkidle'});await frame(page);await idle(page);
        await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
        assert.equal((await stats(page)).paused,true,'each stored encounter reloads paused');
        await page.locator('#battlefield').scrollIntoViewIfNeeded();await frame(page);
        const encounter=await page.evaluate(async()=>{
          const runtime=(await import('./src/main.js')).getRuntimeStats();
          const {createCamera,configureCamera,worldToScreen}=await import('./src/camera.js');
          const store=await(await import('./src/storage.js')).openSaveStore();
          try{
            const state=await store.loadAuto(),bounds=document.querySelector('#battlefield').getBoundingClientRect();
            const camera=createCamera(state.width,state.height);
            configureCamera(camera,state.width,state.height,bounds.width,bounds.height);Object.assign(camera,runtime.camera);
            const nodes=[['home',state.core],['source',state.flood],['neutral',state.neutral]].filter(([,point])=>point).map(([kind,point])=>({kind,world:{x:point.x+.5,y:point.y+.5},screen:worldToScreen(camera,{x:point.x+.5,y:point.y+.5})}));
            return {level:state.level,orientation:(await import('./src/campaign.js')).getMission(state.level).orientation,viewport:innerWidth,width:bounds.width,height:bounds.height,zoom:camera.zoom,nodes};
          }finally{await store.close();}
        });
        assert.equal(encounter.level,level);assert.equal(encounter.viewport,390);
        assert.equal(encounter.nodes.length,level%2?3:2);
        for(const node of encounter.nodes){
          const margin=encounter.zoom,tolerance=1e-6;
          assert.ok(node.screen.x>=margin-tolerance&&node.screen.x<=encounter.width-margin+tolerance,`level ${level} ${node.kind} has a full tile of horizontal camera margin`);
          assert.ok(node.screen.y>=margin-tolerance&&node.screen.y<=encounter.height-margin+tolerance,`level ${level} ${node.kind} has a full tile of vertical camera margin`);
        }
        await noOverflow(page);assert.deepEqual(await page.evaluate(()=>window.__expansionUnhandled),[]);
        encounters.push(encounter);
        // Explicitly resume the build phase only to remove the pause overlay in
        // evidence; the measured load above was paused, and combat has not begun.
        await page.locator('#pause-button').click();await frame(page);await idle(page);
        await page.locator('#battlefield').screenshot({path:path.join(output,`mobile-encounter-${level}.png`)});
      }
      assert.equal(new Set(encounters.map(item=>item.orientation)).size,4,'all rotated encounter directions are exercised');
      return {viewport:{width:390,height:844},marginTiles:1,encounters};
    },{viewport:{width:390,height:844}});

    await scenario('level 99 campaign briefing scouts a legal capture cannon without spending',async page=>{
      await seedBriefing(page,{level:99,seed:0xffffffff});
      await page.locator('#pan-button').click();
      assert.equal(await page.locator('#pan-button').getAttribute('aria-pressed'),'true');
      await assertOrdinaryPause(page);
      const scout=await openBriefing(page),briefing=await page.locator('#menu-content').textContent();
      assert.match(briefing,/520 active seconds/);
      assert.match(briefing,/inside the 1\.5-tile ring and keep Flood outside it/);
      assert.equal(await page.getByRole('button',{name:/^(Scout a mortar position|Show pulse target)$/}).count(),0);
      return{...await scoutAndBuild(page,scout,{level:99,mode:'campaign',objective:'capture',radius:1.5}),holdSeconds:520,clearedPanMode:true};
    },{viewport:{width:390,height:844}});

    await scenario('level 100 replay briefing scouts a legal source cannon and handles a shortfall',async page=>{
      await seedBriefing(page,{level:100,mode:'replay',seed:0,coins:69});
      const unfunded=await openBriefing(page),poor=await saved(page);
      assert.match(await page.locator('#assault-guidance').textContent(),/cannon needs 1 more resource\./);
      assert.equal(await unfunded.getAttribute('data-recommended'),'true');
      await unfunded.click();await frame(page);
      assert.equal(await page.locator('#menu').evaluate(menu=>menu.open),false,'a shortfall still permits cannon scouting');
      const runtime=await stats(page),point=runtime.cursor;
      assert.equal(runtime.paused,true);
      assert.ok(Math.hypot(point.x-poor.flood.x,point.y-poor.flood.y)<=3.05);
      await assertScoutPreview(page,point,/cannon/i);
      assert.match(await page.locator('#scout-guidance').textContent(),/earn 1 more resource\./);
      await page.keyboard.press('Enter');await frame(page);await idle(page);
      assert.deepEqual(await saved(page),poor,'scouting a shortfall leaves the run untouched');

      await seedBriefing(page,{level:100,mode:'replay',seed:0});
      const scout=await openBriefing(page),briefing=await page.locator('#menu-content').textContent();
      assert.match(briefing,/Destroy the 1,000-HP Flood source/);
      assert.match(briefing,/within cannon range of the core, then choose Flood source first under Target priority/);
      const result=await scoutAndBuild(page,scout,{level:100,mode:'replay',objective:'destroy',radius:3.05});
      await page.keyboard.press('Enter');await frame(page);
      await page.getByLabel('Target priority',{exact:true}).selectOption('source');await idle(page);
      const targeted=await saved(page);
      assert.equal(targeted.towers[0].targetPriority,'source');assert.equal(targeted.coins,30);

      await seedBriefing(page,{level:2,expedition:'breach-first-meadow'});
      const expeditionScout=await openBriefing(page);
      assert.equal((await stats(page)).mode,'expedition');
      assert.equal(await expeditionScout.count(),0,'scouting is specific to campaign and replay briefings');
      assert.equal(await page.getByRole('button',{name:/^(Scout a mortar position|Show pulse target)$/}).count(),0);
      return{...result,sourceHp:1000,sourcePriorityPersisted:true,unaffordableFunds:69,unfundedScoutPreservedSave:true,expeditionScoutAbsent:true};
    });

    await scenario('level 100 phone mortar scouting waits for a deliberate placement funded by active play',async page=>{
      await seedBriefing(page,{level:100,seed:0});
      const opening=await saved(page);
      assert.equal(opening.coins,100);assert.equal(opening.elapsed,0);assert.equal(opening.towers.length,0);
      const unfundedScout=await openBriefing(page,'Scout a mortar position'),unfunded=await saved(page);
      await unfundedScout.tap();await page.locator('#menu').waitFor({state:'hidden'});await frame(page);
      assert.match(await page.locator('#scout-guidance').textContent(),/\b40 more resources\b/);
      assert.equal((await stats(page)).paused,true);
      assert.equal(await page.locator('.tower-card[data-type="mortar"]').getAttribute('aria-pressed'),'true');
      await assertScoutPreview(page,(await stats(page)).cursor,/mortar/i);
      assert.deepEqual(await saved(page),unfunded,'a shortfall still allows read-only scouting');
      await startScoutingWave(page);
      const scout=await openBriefing(page,'Scout a mortar position'),before=await saved(page);
      assert.equal(before.phase,'wave');assert.ok(before.coins>=140);
      assert.ok(Math.abs(before.coins-100-before.elapsed*100)<1e-6,'the extra resources came from ordinary wave income');
      await scout.tap();await page.locator('#menu').waitFor({state:'hidden'});await frame(page);
      const runtime=await stats(page),point=runtime.cursor;
      assert.equal(runtime.paused,true);assert.equal(runtime.resources,before.coins);assert.equal(runtime.elapsed,before.elapsed);
      assert.equal(await page.locator('.tower-card[data-type="mortar"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#battlefield').evaluate(canvas=>canvas===document.activeElement),true);
      assert.ok(point);
      const range=Math.hypot(point.x-before.flood.x,point.y-before.flood.y),tile=before.tiles[point.y*before.width+point.x];
      assert.ok(range>3.05&&range<=4.1,'mortar scouting finds a position beyond cannon range');
      assert.equal(tile.terrain,'grass');assert.equal(tile.slime,0);

      await assertScoutPreview(page,point,/mortar/i);
      await tapBattlefieldTile(page,point);
      await page.locator('#battlefield').focus();
      await advanceScoutingFrames(page,10);
      await page.keyboard.press('Enter');await frame(page);await idle(page);
      const paused=await stats(page);
      assert.equal(paused.paused,true);assert.equal(paused.elapsed,before.elapsed);assert.equal(paused.resources,before.coins);
      assert.deepEqual(await saved(page),before,'paused touch and Enter leave the persisted wave unchanged');
      await page.locator('#resume-button').tap();await frame(page);await advanceScoutingFrames(page,20);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      const delayed=await saved(page),placementDelay=delayed.elapsed-before.elapsed;
      assert.ok(Math.abs(placementDelay-2)<1e-6,'the Flood advances for two active seconds while the player returns to the mortar site');
      assert.equal(delayed.tiles[point.y*delayed.width+point.x].slime,0,'the scouted mortar position stays clear through the delay');
      await page.locator('#pause-button').click();await frame(page);
      await tapBattlefieldTile(page,point);
      await tapBattlefieldTile(page,point);
      assert.equal((await stats(page)).selectedTower?.type,'mortar','a deliberate touch places and selects the funded mortar');
      await page.getByLabel('Target priority',{exact:true}).selectOption('source');
      await advanceScoutingFrames(page,4);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      const built=await saved(page);
      assert.equal(built.towers.length,1);
      const [mortar]=built.towers;
      assert.deepEqual({x:mortar.x,y:mortar.y,type:mortar.type,spent:mortar.spent,priority:mortar.targetPriority},{...point,type:'mortar',spent:140,priority:'source'});
      assert.ok(Math.abs(built.coins-100-built.elapsed*100+140)<1e-6,'only one mortar purchase was charged');
      assert.ok(built.flood.hp<1000);assert.equal(built.session.paused,true);
      return{
        level:100,mortarSite:point,mortarDistance:range,openingFunds:100,reportedShortfall:40,earnedFunds:before.coins-100,
        pausedScoutReadOnly:true,activePlacementDelaySeconds:2,touchPlacementCost:140,sourcePriorityPersisted:true,sourceHpAfterMortar:built.flood.hp,
        pausedScoutCanvasClear:true,pausedScoutTargetReadout:true,pausedScoutTapReadOnly:true,normalPauseRestored:true,scoutViewport:page.viewportSize(),
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    for(const viewport of [{width:320,height:568},{width:640,height:360},{width:568,height:320}]){
      await scenario(`fast pulse preview stays readable at ${viewport.width}x${viewport.height}`,async page=>{
        await seedBriefing(page,{level:100,largeText:true});
        await startScoutingWave(page);
        await page.locator('#speed-button').tap();await frame(page);
        const before=await stats(page);
        await page.locator('#pulse-button').tap();await frame(page);
        await advanceScoutingFrames(page,3);
        const active=await stats(page);
        assert.ok(Math.abs(active.elapsed-before.elapsed-.6)<1e-6);
        const layout=await page.evaluate(()=>{
          const bounds=id=>document.querySelector(id).getBoundingClientRect();
          const map=bounds('#battlefield'),caption=bounds('#pulse-preview-status');
          const notice=document.querySelector('#notification');
          return {bar:bounds('.battle-bar').bottom,mapTop:map.top,mapBottom:map.bottom,
            captionTop:caption.top,captionBottom:caption.bottom,text:document.querySelector('#pulse-preview-status').textContent,
            limit:getComputedStyle(notice).opacity==='0'?innerHeight:bounds('#notification').top};
        });
        assert.ok(layout.mapTop>=layout.bar-1&&layout.captionTop>=layout.mapBottom&&layout.captionBottom<=layout.limit+1,JSON.stringify(layout));
        assert.match(layout.text,/25s.*Hold to preview/);
        assert.ok(layout.mapBottom-layout.mapTop>=110);
        assert.equal(await page.locator('#battlefield').getAttribute('aria-describedby'),'pulse-preview-status');
        await page.keyboard.press('ArrowRight');await frame(page);
        assert.equal(await page.locator('#pulse-button').getAttribute('aria-pressed'),'true');
        await page.keyboard.press('Enter');
        // Read the four-second result before waiting for IndexedDB on slow hosts.
        const result=await page.evaluate(()=>{
          window.__advanceScoutingFrames(2,0);
          const notice=document.querySelector('#notification');
          return {text:notice.textContent,opacity:getComputedStyle(notice).opacity};
        });
        assert.match(result.text,/Pulse hit no Flood/);
        assert.equal(result.opacity,'1');
        assert.equal(await page.locator('body.aiming-pulse').count(),0);
        assert.equal(await page.locator('#pulse-preview-status').isVisible(),false);
        await idle(page);
        assert.equal((await saved(page)).purgeCooldown,25);
        return layout;
      },{viewport,touch:true,controlledClock:true});
    }

    await scenario('rotating during a held pulse keeps the map visible without casting',async(page,context)=>{
      await seedBriefing(page,{level:100,largeText:true});
      await startScoutingWave(page);
      const pulse=page.locator('#pulse-button'),canvas=page.locator('#battlefield');
      await pulse.tap();await frame(page);
      const rect=await canvas.boundingBox(),touch=await context.newCDPSession(page);
      const layouts=[];
      async function rotate(width,height,onMap=true){
        await page.evaluate(()=>{window.rotationReady=false;window.addEventListener('resize',()=>{window.rotationReady=true;},{once:true});});
        await page.setViewportSize({width,height});
        await page.waitForFunction(()=>window.rotationReady,null,{polling:20});await frame(page);
        if(!onMap){
          assert.equal(await page.evaluate(()=>document.activeElement.id),'defenses-tab');
          assert.ok(await page.locator('#commands').evaluate(node=>node.getBoundingClientRect().top<innerHeight));
          return;
        }
        const layout=await page.evaluate(()=>{
          const bounds=id=>document.querySelector(id).getBoundingClientRect();
          return {focus:document.activeElement.tagName+document.activeElement.id,bar:bounds('.battle-bar').bottom,top:bounds('#battlefield').top,
            bottom:bounds('#pulse-preview-status').bottom,height:innerHeight};
        });
        assert.ok(layout.top>=layout.bar-1&&layout.bottom<=height+1,JSON.stringify(layout));
        layouts.push(layout);
      }
      try{
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width/2,y:rect.y+rect.height/2}]});
        await frame(page);
        const target=(await stats(page)).cursor;
        await rotate(568,320);
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await frame(page);
        assert.deepEqual((await stats(page)).cursor,target);
        assert.equal(await pulse.getAttribute('aria-pressed'),'true');
        await rotate(320,568);
      }finally{await touch.detach();}
      await page.locator('#view-orders').tap();await frame(page);
      await rotate(568,320,false);
      await pulse.tap();await frame(page);await idle(page);
      assert.equal(await pulse.getAttribute('aria-pressed'),'false');
      assert.equal(await page.locator('#pulse-preview-status').isVisible(),false);
      assert.equal((await saved(page)).purgeCooldown,0);
      return {layouts};
    },{viewport:{width:320,height:568},touch:true,controlledClock:true});

    await scenario('level 100 phone pulse scouting only focuses before explicit clearing and cooldown',async page=>{
      await seedBriefing(page,{level:100,seed:73491,largeText:true});await startScoutingWave(page);
      assert.equal(await page.locator('body').evaluate(body=>body.classList.contains('large-text')),true);
      const scout=await openBriefing(page,'Show pulse target'),before=await saved(page);
      assert.equal(before.purgeCooldown,0);assert.equal(before.flood.hp,1000);assert.equal(before.towers.length,0);
      await scout.tap();await page.locator('#menu').waitFor({state:'hidden'});await frame(page);
      const runtime=await stats(page),point=runtime.cursor,pulse=page.locator('#pulse-button'),pan=page.locator('#pan-button');
      assert.equal(runtime.paused,true);assert.equal(runtime.elapsed,before.elapsed);assert.equal(runtime.resources,before.coins);
      assert.equal(await page.locator('#battlefield').evaluate(canvas=>canvas===document.activeElement),true);
      assert.equal(await pulse.isDisabled(),true);
      assert.equal(await pulse.getAttribute('aria-pressed'),'false');
      assert.ok(point);
      const source=before.flood,sourceIndex=source.y*before.width+source.x;
      assert.deepEqual(point,{x:source.x,y:source.y});
      const targets=before.tiles.filter((tile,index)=>index!==sourceIndex&&tile.slime>0&&Math.hypot(tile.x-point.x,tile.y-point.y)<=2.2);
      assert.ok(targets.length>0,'the target covers wet cells around the defended source');
      // Check the first layout before any Playwright action can scroll it into view.
      const framed=await page.evaluate(()=>{
        const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
        const bar=bounds('.battle-bar'),map=bounds('#battlefield'),target=bounds('#scout-target');
        const tips=bounds('#scout-guidance'),resume=bounds('#resume-button');
        return map.top>=bar.bottom && target.top>=map.bottom && tips.top>=target.bottom
          && resume.top>=tips.bottom && resume.bottom<=innerHeight && resume.height>=48
          && document.elementFromPoint(resume.x+resume.width/2,resume.y+resume.height/2)?.id==='resume-button';
      });
      assert.ok(framed,'the map, target, instructions and Resume fit without an extra scroll');
      await assertScoutPreview(page,point,/pulse/i);
      await tapBattlefieldTile(page,point);
      await page.locator('#battlefield').focus();
      await advanceScoutingFrames(page,10);
      await page.keyboard.press('Enter');await frame(page);await idle(page);
      const paused=await stats(page);
      assert.equal(paused.paused,true);assert.equal(paused.elapsed,before.elapsed);assert.equal(paused.resources,before.coins);
      assert.deepEqual(await saved(page),before,'paused touch and Enter preserve the existing checkpoint');

      await page.locator('#resume-button').tap();await frame(page);
      await tapBattlefieldTile(page,point);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      const unarmed=await saved(page);
      assert.equal(unarmed.kills,before.kills);assert.equal(unarmed.purgeCooldown,0);assert.equal(unarmed.towers.length,0);
      assert.equal(unarmed.flood.hp,1000,'tapping the preview without arming does not use the pulse');

      await page.locator('#pause-button').click();await frame(page);
      await pan.tap();await frame(page);
      assert.equal(await pan.getAttribute('aria-pressed'),'true');
      assert.equal(await pulse.isEnabled(),true);
      await pulse.tap();await frame(page);
      assert.equal(await pan.getAttribute('aria-pressed'),'false','arming the pulse leaves Pan view');
      assert.equal(await pulse.getAttribute('aria-pressed'),'true');
      assert.equal(await pulse.textContent(),'Cancel pulse targeting');
      assert.equal(await page.locator('#battlefield').evaluate(canvas=>canvas===document.activeElement),true);
      assert.match(await page.locator('#selection-info').textContent(),/Choose a Flood patch/);
      await page.locator('#pause-button').click();await frame(page);
      assert.equal(await pulse.isEnabled(),true,'armed targeting can be canceled while paused');
      await pulse.tap();await frame(page);await idle(page);
      assert.equal(await pulse.getAttribute('aria-pressed'),'false');
      const canceled=await saved(page);
      assert.equal(canceled.purgeCooldown,0);assert.equal(canceled.kills,before.kills);

      await page.locator('#pause-button').click();await frame(page);
      await pulse.tap();await frame(page);
      await tapBattlefieldTile(page,point);
      assert.equal(await pulse.isDisabled(),true);
      assert.equal(await pulse.getAttribute('aria-pressed'),'false');
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      const cleared=await saved(page),clearedInTarget=targets.filter(tile=>cleared.tiles[tile.y*cleared.width+tile.x].slime===0).length;
      assert.ok(cleared.kills-unarmed.kills>=targets.length,'a deliberate pulse clears the observed starting Flood in its radius');
      assert.ok(clearedInTarget>0);
      assert.equal(cleared.flood.hp,1000);assert.equal(cleared.tiles[sourceIndex].slime,1000);
      assert.ok(cleared.purgeCooldown>0&&cleared.purgeCooldown<=25);
      assert.equal(cleared.towers.length,0);assert.ok(Math.abs(cleared.coins-100-cleared.elapsed*100)<1e-6);

      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      const restored=await saved(page);
      assert.equal(restored.session.paused,true);assert.equal(restored.purgeCooldown,cleared.purgeCooldown);
      assert.equal(restored.kills,cleared.kills);assert.deepEqual(restored.tiles,cleared.tiles);
      return{
        level:100,pulseTarget:point,pausedScoutReadOnly:true,unarmedTapDidNotPulse:true,clearedPanMode:true,canceledWhilePaused:true,
        clearedTiles:cleared.kills-unarmed.kills,clearedOriginalTargets:clearedInTarget,coreHpAfterPulse:restored.flood.hp,cooldownPersisted:true,
        pausedScoutCanvasClear:true,pausedScoutTargetReadout:true,pausedScoutTapReadOnly:true,normalPauseRestored:true,largeTextScout:true,scoutViewport:page.viewportSize(),
      };
    },{viewport:{width:320,height:700},touch:true,controlledClock:true});

    await scenario('paused scout guidance follows live cheats without losing a valid target',async page=>{
      const menu=page.locator('#menu'),guide=page.locator('#scout-guidance'),target=page.locator('#scout-target');
      const enable=menu.getByRole('checkbox',{name:'Enable cheats',exact:true});
      const unlimited=menu.getByRole('checkbox',{name:'Unlimited resources',exact:true});
      async function openCheats(){
        await page.locator('#menu-button').tap();
        await menu.getByRole('button',{name:'Cheat codes',exact:true}).tap();
        await menu.getByRole('heading',{name:'Bend the rules.',exact:true}).waitFor();
      }
      async function closeCheats(){
        await menu.getByRole('button',{name:'Close menu',exact:true}).tap();
        await frame(page);await idle(page);
      }
      await seedBriefing(page,{level:100});
      const scout=await openBriefing(page,'Scout a mortar position'),before=await saved(page);
      await scout.tap();await frame(page);
      const point=(await stats(page)).cursor;
      await assertScoutPreview(page,point,/mortar/i);
      const originalTarget=await target.textContent();
      assert.match(await guide.textContent(),/\b40 more resources\b/);

      await openCheats();await enable.check();await unlimited.check();await closeCheats();
      assert.match(await guide.textContent(),/Resume to build/);
      assert.equal(await target.textContent(),originalTarget);
      const unmetered=await saved(page);
      assert.equal(unmetered.cheats.infiniteResources,true);
      assert.equal(unmetered.coins,100,'unlimited resources does not add to the stored balance');

      await openCheats();await enable.uncheck();await closeCheats();
      assert.match(await guide.textContent(),/\b40 more resources\b/);
      const metered=await saved(page);
      assert.equal(metered.cheats.enabled,false);assert.equal(metered.cheats.infiniteResources,true);

      await openCheats();await enable.check();await unlimited.uncheck();
      await menu.getByRole('textbox',{name:'Cheat code',exact:true}).fill('INVALID');
      await menu.getByRole('button',{name:'Activate',exact:true}).tap();await frame(page);
      assert.match(await page.locator('#notification').textContent(),/Unknown code/);
      await closeCheats();
      assert.equal(await target.textContent(),originalTarget);
      assert.match(await guide.textContent(),/\b40 more resources\b/);
      const rejected=await saved(page);
      assert.deepEqual(rejected,{...before,cheats:{...before.cheats,enabled:true},checkpointAt:rejected.checkpointAt});

      await openCheats();await menu.getByRole('button',{name:/^SEEDBANK ·/}).tap();await closeCheats();
      const funded=await saved(page);
      assert.equal(await target.textContent(),originalTarget);
      assert.deepEqual((await stats(page)).cursor,point);
      assert.match(await guide.textContent(),/Resume to build/);
      assert.deepEqual(funded,{...rejected,coins:1100,usedCheats:true,checkpointAt:funded.checkpointAt});

      await page.locator('#battlefield').focus();
      for(let i=0;i<6;i++)await page.keyboard.press('-');
      await frame(page);
      const overview=await stats(page);
      assert.ok(overview.camera.zoom<8,'the scout remains open below the overview threshold');
      assert.deepEqual(overview.cursor,point);
      await page.keyboard.press('Enter');await frame(page);await idle(page);
      const afterEnter=await stats(page);
      assert.equal(afterEnter.paused,true);
      assert.deepEqual(afterEnter.cursor,point);
      assert.deepEqual(afterEnter.camera,overview.camera,'Enter does not recenter a paused scout at overview scale');
      assert.equal(await target.isVisible(),true);assert.equal(await target.textContent(),originalTarget);
      assert.deepEqual(await saved(page),funded,'overview Enter leaves the durable checkpoint intact');

      const pulse=await openBriefing(page,'Show pulse target');await pulse.tap();await frame(page);
      const sourceIndex=funded.flood.y*funded.width+funded.flood.x;
      assert.ok(funded.tiles.some((tile,index)=>index!==sourceIndex&&tile.slime>0));
      await assertScoutPreview(page,(await stats(page)).cursor,/pulse/i);
      await openCheats();await menu.getByRole('button',{name:/^LOWTIDE ·/}).tap();await closeCheats();
      await assertOrdinaryPause(page);
      assert.equal(await page.locator('#battlefield').getAttribute('aria-describedby'),null);
      assert.equal((await stats(page)).paused,true);
      const cleared=await saved(page);
      assert.deepEqual(cleared,{
        ...funded,checkpointAt:cleared.checkpointAt,
        tiles:funded.tiles.map((tile,index)=>index===sourceIndex?tile:{...tile,slime:0}),
        flood:{...funded.flood,depths:{[sourceIndex]:funded.flood.depths[sourceIndex]}},
      });
      return{
        level:100,paused:true,shortfallBefore:40,unlimitedClearedShortfall:true,disabledRestoredShortfall:true,
        seedbankResources:funded.coins,seedbankUpdatedGuidance:true,failedCheatPreservedScout:true,lowtideDismissedPulse:true,
        sourceHp:cleared.flood.hp,cooldown:cleared.purgeCooldown,unchangedElapsed:cleared.elapsed,savesVerified:true,overviewEnterReadOnly:true,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('a held scout touch cannot stage a plan after keyboard navigation',async(page,context)=>{
      await seedBriefing(page,{level:100,coins:140,planBuild:true});
      const scout=await openBriefing(page,'Scout a mortar position'),before=await saved(page);
      await scout.tap();await frame(page);
      const opening=await stats(page),point=opening.cursor;
      assert.equal(opening.planning.enabled,true);
      assert.equal(opening.planning.proposal,null);
      await assertScoutPreview(page,point,/mortar/i);
      assert.equal(await page.locator('#battlefield').evaluate(canvas=>canvas===document.activeElement),true);
      const touch=await battlefieldTilePosition(page,point);
      const client=await context.newCDPSession(page);
      try{
        await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch]});
        assert.equal((await stats(page)).pointer.activePointers,1,'the native touch is still down');
        await page.keyboard.press('ArrowRight');
        const moved=await stats(page);
        assert.deepEqual(moved.cursor,{x:point.x+1,y:point.y});
        await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await client.detach();}
      await frame(page);await idle(page);await assertOrdinaryPause(page);
      const released=await stats(page);
      assert.equal(released.paused,true);
      assert.equal(released.pointer.activePointers,0);
      assert.equal(released.planning.proposal,null,'a touch held across scout dismissal cannot become a build preview');
      assert.deepEqual(await saved(page),before,'the rejected contact leaves the durable checkpoint intact');

      await tapBattlefieldTile(page,point);
      const fresh=await stats(page),confirm=page.locator('#build-plan-confirm');
      assert.deepEqual(fresh.planning.proposal,{type:'mortar',...point});
      assert.equal(await confirm.isDisabled(),true);
      assert.deepEqual(await saved(page),before,'a paused proposal preserves the durable checkpoint');
      await page.locator('#resume-button').tap();await frame(page);
      assert.equal(await confirm.isEnabled(),true);
      await confirm.tap();await frame(page);await idle(page);
      const built=await saved(page);
      assert.equal(built.coins,0);assert.equal(built.towers.length,1);
      const [{type,x,y,spent}]=built.towers;
      assert.deepEqual({type,x,y,spent},{type:'mortar',...point,spent:140});
      assert.equal(await confirm.isDisabled(),true,'the successful purchase consumes the proposal');
      return{
        level:100,heldTouchRejected:true,freshTouchProposed:true,pausedConfirmBlocked:true,
        explicitBuildCost:spent,towerCount:built.towers.length,scoutPoint:point,confirmedPoint:{x,y},savedCoins:built.coins,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('level 100 flooded cannon sites recommend a funded mortar during pulse recharge',async page=>{
      const sites=await seedBriefing(page,{level:100,seed:4,planBuild:true,assault:'mortar'});
      assert.equal(sites.cannonSites,25);assert.equal(sites.wetCannonSites,sites.cannonSites);
      assert.equal(sites.clearMortarSites,13);
      const scout=await openBriefing(page,'Scout a mortar position'),before=await saved(page);
      assert.equal(before.phase,'wave');assert.ok(Math.abs(before.elapsed-20)<1e-6);
      assert.equal(before.towers.length,0);assert.equal(before.purgeCooldown,25);assert.equal(before.flood.hp,1000);
      assert.match(await page.locator('#assault-armor').textContent(),/absorbs 90% of damage for 5s of active play/);
      assert.ok(Math.abs(before.coins-2100)<1e-6,'ordinary income paid for the available mortar');
      const guidance=page.locator('#assault-guidance');
      assert.equal(await guidance.count(),1,'the assault briefing shows current tactical options');
      assert.match(await guidance.textContent(),/No clear cannon site reaches the core\./);
      assert.match(await guidance.textContent(),/A clear mortar site can reach the core\./);
      assert.match(await guidance.textContent(),/Nature’s pulse recharges in 25 active seconds\./);
      assert.equal(await page.locator('#menu [data-recommended="true"]').count(),1);
      assert.equal(await scout.getAttribute('data-recommended'),'true');
      assert.equal(await page.getByRole('button',{name:'Review home defenses',exact:true}).count(),0);
      await page.screenshot({path:path.join(output,'assault-mortar-recommendation-390.png')});

      await scout.tap();await page.locator('#menu').waitFor({state:'hidden'});await frame(page);
      const runtime=await stats(page),point=runtime.cursor;
      assert.deepEqual(point,{x:100,y:56});assert.equal(runtime.paused,true);
      const distance=Math.hypot(point.x-before.flood.x,point.y-before.flood.y);
      assert.ok(distance>3.05&&distance<=4.1);
      await assertScoutPreview(page,point,/mortar/i);
      assert.match(await page.locator('#scout-guidance').textContent(),/Confirm the draft in Orders to build\./);
      await tapBattlefieldTile(page,point);await advanceScoutingFrames(page,10);await idle(page);
      assert.equal((await stats(page)).planning.proposal,null);
      assert.deepEqual(await saved(page),before,'the paused recommendation leaves the entire wave checkpoint untouched');

      await page.locator('#resume-button').tap();await frame(page);
      await tapBattlefieldTile(page,point);
      const confirm=page.locator('#build-plan-confirm');
      assert.deepEqual((await stats(page)).planning.proposal,{type:'mortar',...point});
      assert.equal(await confirm.isEnabled(),true);
      await confirm.tap();await frame(page);await idle(page);
      const purchased=await saved(page);
      assert.equal(purchased.coins,before.coins-140);assert.equal(purchased.towers.length,1);
      const [mortar]=purchased.towers;
      assert.deepEqual({type:mortar.type,x:mortar.x,y:mortar.y,spent:mortar.spent},{type:'mortar',...point,spent:140});
      await page.locator('#build-planning').uncheck();await frame(page);
      await tapBattlefieldTile(page,point);
      await page.getByLabel('Target priority',{exact:true}).selectOption('source');
      await advanceScoutingFrames(page,4);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const fought=await saved(page);
      assert.equal(fought.towers.length,1);assert.equal(fought.towers[0].targetPriority,'source');
      assert.ok(Math.abs(fought.flood.hp-996.4)<1e-8);assert.equal(fought.core.hp,before.core.hp);
      assert.equal(fought.session.paused,true);
      const targetPreview=page.locator('#target-preview');
      const armorForecast=await targetPreview.textContent();
      assert.match(armorForecast,/Primary hit: 3\.6 damage/);
      assert.match(armorForecast,/Source armor absorbs 90% of damage/);
      await page.locator('#pause-button').tap();await frame(page);
      const untilArmorExpires=Math.round((25-(await stats(page)).elapsed)*10);
      await advanceScoutingFrames(page,untilArmorExpires-1);
      assert.match(await targetPreview.textContent(),/Primary hit: 3\.6 damage/);
      await advanceScoutingFrames(page,1);
      const fullForecast=await targetPreview.textContent();
      assert.match(fullForecast,/Primary hit: 36 damage/);
      assert.doesNotMatch(fullForecast,/Source armor/);
      return{
        level:100,blockedCannon:true,clearFundedMortar:true,pulseRechargeSeconds:25,uniqueRecommendation:true,scoutSavedUnchanged:true,
        explicitBuildCost:mortar.spent,sourcePriorityPersisted:true,sourceHpAfterMortar:fought.flood.hp,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('level 100 blocked assault reviews home until Nature’s pulse recharges',async page=>{
      const sites=await seedBriefing(page,{level:100,seed:4,assault:'home',largeText:true});
      assert.equal(sites.cannonSites,25);assert.equal(sites.wetCannonSites,sites.cannonSites);
      assert.equal(sites.clearMortarSites,0);
      const home=await openBriefing(page,'Review home defenses'),before=await saved(page);
      assert.equal(before.phase,'wave');assert.ok(Math.abs(before.elapsed-30)<1e-6);
      assert.equal(before.purgeCooldown,25);assert.equal(before.flood.hp,1000);assert.equal(before.core.hp,1000);
      assert.equal(before.towers.length,9);assert.ok(before.towers.every(tower=>tower.type==='barrier'&&tower.spent===100));
      const guidance=page.locator('#assault-guidance');
      assert.equal(await guidance.count(),1,'the assault briefing shows why the direct attacks are blocked');
      assert.match(await guidance.textContent(),/No clear cannon site reaches the core\./);
      assert.match(await guidance.textContent(),/No clear mortar site/i);
      assert.match(await guidance.textContent(),/Nature’s pulse recharges in 25 active seconds\./);
      assert.equal(await page.locator('#menu [data-recommended="true"]').count(),1);
      assert.equal(await home.getAttribute('data-recommended'),'true');
      assert.equal(await page.locator('body.large-text').count(),1);
      const recommendationInView=await home.evaluate(button=>{
        const bounds=button.getBoundingClientRect(),dialog=button.closest('dialog').getBoundingClientRect();
        return bounds.width>0&&bounds.height>0
          &&bounds.left>=Math.max(0,dialog.left)&&bounds.right<=Math.min(innerWidth,dialog.right)
          &&bounds.top>=Math.max(0,dialog.top)&&bounds.bottom<=Math.min(innerHeight,dialog.bottom);
      });
      assert.equal(recommendationInView,true,'the recommended action fits in the large-text phone viewport before scrolling');

      await home.tap();await page.locator('#menu').waitFor({state:'hidden'});await frame(page);
      const runtime=await stats(page),point={x:before.core.x,y:before.core.y};
      assert.deepEqual(runtime.cursor,point);assert.equal(runtime.paused,true);assert.equal(runtime.selectedTower,null);
      assert.equal(await page.locator('.tower-card[aria-pressed="true"]').count(),0);
      assert.equal(await page.locator('#battlefield').evaluate(canvas=>document.activeElement===canvas),true);
      await assertScoutPreview(page,point,/Home defenses/);
      await tapBattlefieldTile(page,point);await page.locator('#battlefield').focus();await page.keyboard.press('Enter');
      await advanceScoutingFrames(page,10);await idle(page);
      assert.deepEqual(await saved(page),before,'reviewing defenses does not advance clocks or change saved towers or health');
      assert.equal((await stats(page)).elapsed,before.elapsed);

      await page.locator('#resume-button').tap();await frame(page);
      await page.locator('#pause-button').tap();await frame(page);await assertOrdinaryPause(page);
      await page.locator('#pause-button').tap();await frame(page);
      await advanceScoutingFrames(page,251);
      const pulse=await openBriefing(page,'Show pulse target'),ready=await saved(page);
      assert.ok(Math.abs(ready.elapsed-before.elapsed-25.1)<1e-6,'only active play expired the pulse cooldown');
      assert.equal(ready.purgeCooldown,0);assert.equal(ready.flood.hp,1000);
      assert.match(await guidance.textContent(),/No clear cannon site reaches the core\./);
      assert.match(await guidance.textContent(),/No clear mortar site/i);
      assert.equal(await page.locator('#menu [data-recommended="true"]').count(),1);
      assert.equal(await pulse.getAttribute('data-recommended'),'true');
      assert.equal(await page.getByRole('button',{name:'Review home defenses',exact:true}).count(),0);
      await pulse.tap();await page.locator('#menu').waitFor({state:'hidden'});await frame(page);await idle(page);
      const source={x:ready.flood.x,y:ready.flood.y};
      assert.deepEqual((await stats(page)).cursor,source);
      await assertScoutPreview(page,source,/pulse/i);
      assert.deepEqual(await saved(page),ready,'a ready pulse recommendation still only previews');
      return{
        level:100,blockedCannon:true,blockedMortar:true,pulseRechargeSeconds:25,uniqueRecommendation:true,focusedHome:point,
        homePreviewReadOnly:true,ordinaryPauseRestored:true,readyPulseRecommended:true,largeTextRecommendationInView:true,
        sourceHp:ready.flood.hp,existingBarriers:before.towers.length,
      };
    },{viewport:{width:320,height:700},touch:true,controlledClock:true});

    await scenario('oversized Flood reserve pays exactly once and survives a paused reload',async page=>{
      await page.goto(origin+'/fixture-seed.html');
      const target=await page.evaluate(async()=>{
        const game=await import('./src/engine.js'),{setFloodDepth}=await import('./src/flood.js');
        const {openSaveStore}=await import('./src/storage.js');
        const state=game.createLevel(20,'campaign',4),{x,y}=state.flood;
        const tileAt=(column,row)=>state.tiles[row*state.width+column];
        // Leave the source one expansion target and keep the rest of the map dry.
        for(const tile of state.tiles)if(tile.slime>0)Object.assign(tile,{slime:0,maxSlime:0,slow:0});
        for(let row=y-1;row<=y+1;row++)for(let column=x-1;column<=x+2;column++){
          Object.assign(tileAt(column,row),{terrain:'rock',elevation:0});
        }
        const source=tileAt(x,y);
        Object.assign(source,{terrain:'grass',slime:state.flood.hp,maxSlime:state.flood.hp});
        tileAt(x+1,y).terrain='grass';
        Object.assign(state.flood,{depths:{},expansionPoints:Number.MAX_VALUE,baseGeneration:Number.MAX_VALUE/2});
        setFloodDepth(state,source,100);
        if(!game.startWave(state).ok||!game.validateState(state))throw Error('Invalid live Flood fixture.');
        const store=await openSaveStore();
        try{
          if(store.backend!=='indexedDB')throw Error('Flood reserve recovery requires real IndexedDB.');
          await store.writeSettings({quality:360,audio:false,announcements:false});
          await store.saveAuto(state);
        }finally{await store.close();}
        return{x:x+1,y};
      });
      await page.goto(origin+'/',{waitUntil:'networkidle'});await frame(page);await idle(page);
      const opening=await saved(page);
      assert.equal((await stats(page)).paused,true);
      assert.equal(opening.flood.expansionPoints,Number.MAX_VALUE);
      assert.equal(opening.flood.hp,1_000);
      assert.deepEqual(opening.tiles.filter(tile=>tile.slime>0).map(({x,y})=>({x,y})),[{x:target.x-1,y:target.y}]);

      await page.locator('#resume-button').tap();await frame(page);
      await advanceMixedFrames(page,1,[25]);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const paused=await stats(page),checkpoint=await saved(page);
      assert.equal(paused.phase,'wave');assert.equal(paused.paused,true);
      assert.equal(paused.faulted,false,paused.lastFault||'battle can still be saved');
      assert.equal(paused.autosave.failed,0);
      assertNear(checkpoint.elapsed,.025,'the active checkpoint covers the exact browser frame');
      assert.deepEqual(checkpoint.session,{speed:1,paused:true});
      assert.deepEqual(checkpoint.tiles.filter(tile=>tile.slime>0).map(({x,y})=>({x,y})),[{x:target.x-1,y:target.y},target]);
      assert.equal(checkpoint.flood.expansionPoints,Number.MAX_SAFE_INTEGER-500);

      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      const restored=await stats(page);
      assert.equal(restored.paused,true);assert.equal(restored.faulted,false);assert.equal(restored.autosave.failed,0);
      assert.equal(restored.elapsed,paused.elapsed);
      assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(checkpoint));
      return{expansionPaid:Number.MAX_SAFE_INTEGER-checkpoint.flood.expansionPoints,advancedMilliseconds:25,
        finiteReserve:checkpoint.flood.expansionPoints,singleExpansion:true,pausedCheckpointRetained:true,storageFaults:0};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('mixed 1× frames preserve the wave rollover through automatic reload',async page=>{
      const fixture=await startWaveRollover(page,1);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      return finishWaveRollover(page,1,'automatic',fixture);
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('mixed 2× frames restore the wave rollover from a manual slot',async page=>{
      const fixture=await startWaveRollover(page,2);
      const slot=page.locator('#menu [data-slot-index="0"]');
      await page.locator('#save-button').tap();
      await slot.getByRole('button',{name:'Save',exact:true}).tap();
      await slot.getByRole('button',{name:'Load',exact:true}).waitFor();await idle(page);
      const manual=await saved(page,0);
      assert.deepEqual(checkpointContents(manual),checkpointContents(fixture.before),'the manual slot saves the state before rollover');
      await page.locator('#menu-close').tap();await frame(page);
      await page.locator('#resume-button').tap();await frame(page);
      await advanceMixedFrames(page,3,[31,39,50]);
      await page.locator('#pause-button').tap();await frame(page);
      await page.locator('#speed-button').tap();await frame(page);await idle(page);
      const later=await saved(page);
      assert.deepEqual(later.session,{speed:1,paused:true});
      assert.equal(later.wave,2);assert.ok(later.elapsed>25);

      await page.locator('#save-button').tap();
      await slot.getByRole('button',{name:'Load',exact:true}).tap();
      await page.getByRole('heading',{name:'Load slot 1?',exact:true}).waitFor();
      await page.getByRole('button',{name:'Confirm',exact:true}).tap();
      await page.locator('#menu').waitFor({state:'hidden'});await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      const detail=await finishWaveRollover(page,2,'manual',fixture);
      assert.deepEqual(await saved(page,0),manual,'loading and continuing leave the manual slot intact');
      return {...detail,manualSlot:1,manualSlotUnchanged:true};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('natural capture at 1× completes after automatic reload',async page=>{
      const {before,wholeSecondHoldLabel}=await prepareCaptureRestore(page,1);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      return {...await finishCaptureRestore(page,1,'automatic',before),wholeSecondHoldLabel};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('natural capture at 2× completes after restoring a manual slot',async page=>{
      const {before}=await prepareCaptureRestore(page,2);
      const slot=page.locator('#menu [data-slot-index="0"]');
      await page.locator('#save-button').tap();
      await slot.getByRole('button',{name:'Save',exact:true}).tap();
      await slot.getByRole('button',{name:'Load',exact:true}).waitFor();await idle(page);
      const manual=await saved(page,0);
      assert.deepEqual(checkpointContents(manual),checkpointContents(before));
      await page.locator('#menu-close').tap();await frame(page);
      await page.locator('#speed-button').tap();await frame(page);
      await page.locator('#resume-button').tap();await frame(page);
      await advanceMixedFrames(page,1,[40]);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const later=await saved(page);
      assertNear(later.objective.holdTime,29.94,'advanced hold before manual load');
      assert.deepEqual(later.session,{speed:1,paused:true});

      await page.locator('#save-button').tap();
      await slot.getByRole('button',{name:'Load',exact:true}).tap();
      await page.getByRole('heading',{name:'Load slot 1?',exact:true}).waitFor();
      await page.getByRole('button',{name:'Confirm',exact:true}).tap();
      await page.locator('#menu').waitFor({state:'hidden'});await frame(page);await idle(page);
      const detail=await finishCaptureRestore(page,2,'manual',before);
      assert.deepEqual(await saved(page,0),manual,'victory and campaign continuation leave the manual slot intact');
      return {...detail,manualSlot:1,manualSlotUnchanged:true};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('natural 1× income funds an exact-price cannon after automatic reload',async page=>{
      const pattern=[9,19,31,41],rounds=4,price=70;
      const before=await prepareResourceThreshold(page,{speed:1,pattern,rounds,price});
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      const restored=await saved(page),runtime=await stats(page);
      assert.deepEqual(checkpointContents(restored),checkpointContents(before),'reload preserves the raw balance and entire paused battle');
      assert.equal(runtime.paused,true);assert.equal(runtime.resources,before.coins);
      const bankLabel=await page.locator('#resources-value').textContent();
      assert.equal(bankLabel,'70');
      assert.doesNotMatch(await cannonCard(page).getAttribute('class'),/\bunaffordable\b/);

      const point={x:3,y:2},confirm=page.locator('#build-plan-confirm'),status=page.locator('#build-plan-status');
      await page.getByLabel('Preview before building',{exact:true}).check();
      await cannonCard(page).tap();await jump(page,point.x,point.y);await tapBattlefieldTile(page,point);
      assert.deepEqual((await stats(page)).planning.proposal,{type:'bolt',...point});
      assert.match(await status.textContent(),/70 resources.*Resume before confirming\./);
      assert.equal(await confirm.isDisabled(),true);
      await advanceMixedFrames(page,pattern.length,pattern);await idle(page);
      assert.deepEqual(await saved(page),restored,'the paused preview and frames leave the checkpoint untouched');

      await page.locator('#resume-button').tap();await frame(page);
      assert.match(await status.textContent(),/Ready\. Confirm to build here\./);
      assert.equal(await confirm.isEnabled(),true);
      await confirm.tap();await frame(page);await idle(page);
      const after=await saved(page);
      assert.equal(after.elapsed,before.elapsed);
      assert.equal(after.towers.length,2);assert.deepEqual(after.towers[0],before.towers[0]);
      const {type,x,y,level,spent}=after.towers[1];
      assert.deepEqual({type,x,y,level,spent},{type:'bolt',...point,level:1,spent:price});
      assert.equal(after.coins,0);assert.equal(await page.locator('#resources-value').textContent(),'0');
      assert.equal(await confirm.isDisabled(),true,'confirming once consumes the proposal');
      assert.deepEqual(after.session,{speed:1,paused:false});
      return{
        level:1,speed:1,restoration:'automatic',framePatternMilliseconds:pattern,rounds,
        rawCoinsBefore:before.coins,bankLabel,restoredCheckpointExact:true,affordableCard:true,
        pausedPreviewLegal:true,pausedConfirmBlocked:true,explicitBuildCost:spent,savedCoins:after.coins,towerCount:after.towers.length,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('planned cannon confirmation rechecks the live bank and Flood',async (page,context)=>{
      const blockedTile={x:9,y:2},nearbyMarkerTile={x:8,y:2},builtTile={x:3,y:2},cost=70;
      await seedBriefing(page,{level:1,seed:4,coins:0,planBuild:true});
      await assertOrdinaryPause(page);
      const resume=page.locator('#resume-button'),pause=page.locator('#pause-button');
      const confirm=page.locator('#build-plan-confirm'),status=page.locator('#build-plan-status');
      const suggestion=page.locator('#build-plan-suggestion'),focusSite=page.locator('#focus-build-site');
      const focusDraft=page.locator('#focus-build-draft');
      const canvas=page.locator('#battlefield');
      const planMarkers=()=>page.evaluate(async()=>{
        const{getViewStats}=await import('./src/main.js');
        return getViewStats();
      });
      const nearbyMarker=async()=>(await planMarkers()).suggestedBuildSiteVisible??0;
      const proposal=point=>({type:'bolt',...point});
      const stage=async point=>{
        await jump(page,point.x,point.y);await tapBattlefieldTile(page,point);
        assert.deepEqual((await stats(page)).planning.proposal,proposal(point));
        assert.equal(await confirm.textContent(),'Confirm build');
        assert.ok((await status.textContent()).includes(`Column ${point.x+1}, row ${point.y+1} · ${cost} resources`));
      };
      await resume.tap();await frame(page);
      await page.locator('#start-button').tap();await frame(page);await idle(page);
      const opening=await saved(page);
      assert.equal(opening.phase,'wave');assert.equal(opening.coins,0);assert.equal(opening.towers.length,0);
      await cannonCard(page).tap();await stage(blockedTile);
      assert.match(await status.textContent(),/You need 70 resources\./);
      assert.equal(await confirm.isDisabled(),true);
      assert.equal(await nearbyMarker(),0,'a shortfall has no nearby map marker');
      assert.equal(await focusSite.isHidden(),true,'a shortfall has no nearby site to focus');
      assert.deepEqual(await saved(page),opening,'staging an unaffordable quote preserves the checkpoint');

      await advanceMixedFrames(page,12,[60]);
      assertNear((await stats(page)).resources,72,'ordinary income can fund the displayed cannon');
      assert.match(await status.textContent(),/Ready\. Confirm to build here\./);
      assert.equal(await confirm.isEnabled(),true);
      await advanceMixedFrames(page,20,[60]);
      assert.equal(await confirm.isEnabled(),true,'the site is still clear at 1.92 active seconds');
      await confirm.scrollIntoViewIfNeeded();await frame(page);
      const touch=await confirm.evaluate(button=>{
        const rect=button.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
        if(!button.contains(document.elementFromPoint(x,y)))return null;
        window.__expansionConfirmTouchStarted=false;
        button.addEventListener('pointerdown',event=>{
          window.__expansionConfirmTouchStarted=event.isTrusted&&event.pointerType==='touch';
        },{once:true,passive:true});
        return{x,y};
      });
      assert.ok(touch,'the native confirmation button receives the touch');
      const touchClient=await context.newCDPSession(page);
      let firstFloodFrameQuoteDelta,firstFloodFrameNearbyMarker;
      try{
        await touchClient.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch]});
        assert.equal(await page.evaluate(()=>window.__expansionConfirmTouchStarted),true);
        const beforeFlood=await planPresentation(page,blockedTile);
        assertNear(beforeFlood.elapsed,1.92,'last dry frame');
        assert.equal(beforeFlood.visible,1);
        assert.equal(beforeFlood.disabled,false);
        assert.ok(beforeFlood.readyPixels>0);
        assert.equal(beforeFlood.blockedPixels,0);
        assert.equal(await nearbyMarker(),0,'the dry proposal needs no nearby map marker');

        // Read the status and Canvas after just the expansion frame. No new cell input or HUD refresh may intervene.
        await advanceMixedFrames(page,1,[80]);
        const firstFloodFrame=await planPresentation(page,blockedTile);
        assertNear(firstFloodFrame.elapsed,2,'first wet frame');
        assertNear(firstFloodFrame.resources,200,'income before the next HUD refresh');
        assert.equal(firstFloodFrame.hudBank,beforeFlood.hudBank);
        assert.equal(firstFloodFrame.hudRenders,beforeFlood.hudRenders);
        assert.equal(firstFloodFrame.disabled,true,'the first wet frame disables Confirm');
        assert.match(firstFloodFrame.status,/Choose clear grass outside the Flood\./);
        assert.equal(firstFloodFrame.visible,1);
        assert.ok(firstFloodFrame.blockedPixels>0,'the first wet frame paints the blocked plan outline');
        assert.equal(firstFloodFrame.readyPixels,0);
        firstFloodFrameQuoteDelta=firstFloodFrame.quotes-beforeFlood.quotes;
        assert.equal(firstFloodFrameQuoteDelta,1,'the wet cell is quoted exactly once');
        firstFloodFrameNearbyMarker=await nearbyMarker();
        assert.equal(firstFloodFrameNearbyMarker,1,'the first wet frame shows one nearby map marker');
        assert.equal(await suggestion.textContent(),`Use nearby tile · Column ${nearbyMarkerTile.x+1}, row ${nearbyMarkerTile.y+1}`);
        assert.equal(await suggestion.isEnabled(),true);
        await touchClient.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await touchClient.detach();}
      await frame(page);await idle(page);
      assert.deepEqual((await stats(page)).planning.proposal,proposal(blockedTile));
      assert.match(await status.textContent(),/Choose clear grass outside the Flood\./);
      assert.equal(await confirm.isDisabled(),true);
      await jump(page,40,20);
      const nearbyMarkerOutsideViewport=await nearbyMarker();
      assert.equal(nearbyMarkerOutsideViewport,0,'a distant viewport clips the nearby map marker');
      assert.deepEqual((await stats(page)).planning.proposal,proposal(blockedTile));
      assert.equal(await suggestion.isEnabled(),true,'camera navigation keeps the nearby action available');
      assert.equal(await focusSite.isVisible(),true,'the offscreen suggested tile can be focused');
      await focusSite.tap();await frame(page);
      const focused=await stats(page),nearbyFocusPoint=focused.cursor;
      assert.deepEqual(nearbyFocusPoint,nearbyMarkerTile);
      assertNear(focused.camera.x,nearbyMarkerTile.x+.5,'focus centers the camera at the nearby column');
      assert.equal(await canvas.evaluate(element=>element===document.activeElement),true);
      assert.deepEqual(focused.planning.proposal,proposal(blockedTile),'focusing does not restage the original draft');
      assert.equal(await confirm.isDisabled(),true);
      const nearbyMarkerAfterReturn=await nearbyMarker();
      assert.equal(nearbyMarkerAfterReturn,1,'focusing the nearby site brings its map marker into view');

      const beforeStagedFocus=await saved(page);
      await jump(page,40,20);
      const offscreenPlan=await planMarkers();
      assert.equal(offscreenPlan.buildPlanVisible,0);
      assert.equal(offscreenPlan.suggestedBuildSiteVisible,0);
      assert.equal(await focusDraft.isVisible(),true,'the original draft can be focused from offscreen');
      assert.equal(await focusDraft.textContent(),'Focus staged tile');
      assert.equal(await focusDraft.getAttribute('aria-describedby'),'build-plan-status');
      await focusDraft.tap();await frame(page);await idle(page);
      const originalFocus=await stats(page),stagedFocusPoint=originalFocus.cursor;
      assert.deepEqual(stagedFocusPoint,blockedTile);
      assertNear(originalFocus.camera.x,blockedTile.x+.5,'focus centers the camera at the original staged column');
      assert.equal(await canvas.evaluate(element=>element===document.activeElement),true);
      assert.deepEqual(originalFocus.planning.proposal,proposal(blockedTile));
      assert.equal(originalFocus.elapsed,focused.elapsed);
      assert.equal(originalFocus.resources,focused.resources);
      const stagedMarkers=await planMarkers();
      assert.equal(stagedMarkers.buildPlanVisible,1);
      assert.equal(stagedMarkers.suggestedBuildSiteVisible,1);
      assert.equal(await suggestion.textContent(),`Use nearby tile · Column ${nearbyMarkerTile.x+1}, row ${nearbyMarkerTile.y+1}`);
      assert.equal(await suggestion.isEnabled(),true);
      assert.equal(await confirm.isDisabled(),true);
      assert.deepEqual(await saved(page),beforeStagedFocus,'focusing the staged tile leaves the checkpoint unchanged');

      await pause.tap();await frame(page);await idle(page);
      const blocked=await saved(page);
      assertNear(blocked.elapsed,2,'first Flood expansion after placing the draft');
      assertNear(blocked.coins,200,'the live rejected confirmation leaves all earned resources');
      assert.equal(blocked.towers.length,0);
      assert.ok(blocked.tiles[blockedTile.y*blocked.width+blockedTile.x].slime>0);

      await jump(page,40,20);
      assert.equal(await nearbyMarker(),0);
      assert.equal(await suggestion.isDisabled(),true,'restaging remains disabled while paused');
      assert.equal(await focusSite.isEnabled(),true,'camera-only focus is available while paused');
      await focusSite.tap();await frame(page);
      assert.deepEqual((await stats(page)).cursor,nearbyMarkerTile);
      await assertScoutPreview(page,nearbyMarkerTile,/nearby/i);
      const pausedNearbyFocusMarker=await nearbyMarker();
      assert.equal(pausedNearbyFocusMarker,1);
      await tapBattlefieldTile(page,nearbyMarkerTile);
      await canvas.focus();await page.keyboard.press('Enter');
      await advanceMixedFrames(page,2,[80]);await idle(page);
      const pausedFocus=await stats(page);
      assert.equal(pausedFocus.paused,true);
      assert.deepEqual(pausedFocus.planning.proposal,proposal(blockedTile),'paused touch and Enter leave the original draft');
      assert.deepEqual(await saved(page),blocked,'paused focus and scout inputs leave the checkpoint exact');

      await resume.tap();await frame(page);
      assert.equal(await page.locator('#scout-target').isHidden(),true);
      assert.equal(await confirm.isDisabled(),true);
      await stage(builtTile);
      assert.match(await status.textContent(),/Ready\. Confirm to build here\./);
      assert.equal(await confirm.isEnabled(),true);
      const nearbyMarkerAfterReplacement=await nearbyMarker();
      assert.equal(nearbyMarkerAfterReplacement,0,'a legal replacement removes the old nearby map marker');
      assert.equal(await focusSite.isHidden(),true,'a legal replacement needs no nearby focus');
      await confirm.tap();await frame(page);await idle(page);
      const built=await saved(page);
      assert.equal(built.elapsed,blocked.elapsed);
      assert.equal(built.coins,blocked.coins-cost);
      assertNear(built.coins,130,'one 70-resource cannon leaves 130 in the bank');
      assert.equal(built.towers.length,1);
      const {type,x,y,spent}=built.towers[0];
      assert.deepEqual({type,x,y,spent},{type:'bolt',...builtTile,spent:cost});
      assert.equal((await stats(page)).planning.proposal,null);
      assert.equal(await confirm.isDisabled(),true);
      assert.equal(await focusDraft.isHidden(),true,'committing removes the staged tile focus action');

      // Keep a blocked draft while the Flood advances from the draft to its suggested site.
      const nearbyFloodedSite=nearbyMarkerTile,nearbyReplacementSite={x:8,y:1};
      const nearbyPresentation=(points=[nearbyFloodedSite,nearbyReplacementSite])=>page.evaluate(async points=>{
        const{getRuntimeStats}=await import('./src/main.js');
        const{camera,elapsed,resources,ui,planning}=getRuntimeStats();
        const canvas=document.querySelector('#battlefield'),bounds=canvas.getBoundingClientRect();
        const context=canvas.getContext('2d'),{a,d}=context.getTransform();
        const [oldSite,newSite]=points.map(point=>{
          const x=bounds.width/2+(point.x+.5-camera.x)*camera.zoom;
          const y=bounds.height/2+(point.y+.5-camera.y)*camera.zoom;
          const half=camera.zoom/2-1;
          const left=Math.floor((x-half)*a),top=Math.floor((y-half)*d);
          const right=Math.ceil((x+half)*a),bottom=Math.ceil((y+half)*d);
          const{data}=context.getImageData(left,top,right-left,bottom-top);
          let diamond=0,flood=0;
          for(let index=0;index<data.length;index+=4){
            const r=data[index],g=data[index+1],b=data[index+2];
            if(Math.abs(r-23)<=8&&Math.abs(g-79)<=8&&Math.abs(b-122)<=8)diamond++; // #174f7a stroke
            if(Math.abs(r-160)<=3&&Math.abs(g-202)<=4&&Math.abs(b-85)<=3)flood++; // Flood under the blocked range tint
          }
          return{diamond,flood};
        });
        return{elapsed,resources,hudRenders:ui.renders,hudBank:document.querySelector('#resources-value').textContent,
          proposal:planning.proposal,oldSite,newSite,nearbyLabel:document.querySelector('#build-plan-suggestion').textContent};
      },points);
      const nearbyLabel=point=>`Use nearby tile · Column ${point.x+1}, row ${point.y+1}`;
      await stage(blockedTile);
      await advanceMixedFrames(page,98,[60]);
      const previousHud=(await stats(page)).ui.renders;
      await advanceMixedFrames(page,1,[90]);
      const beforeNearbyFlood=await nearbyPresentation();
      assertNear(beforeNearbyFlood.elapsed,7.97,'last dry frame for the nearby site');
      assert.equal(beforeNearbyFlood.hudRenders,previousHud+1,'the normal HUD refresh finishes while the site is still dry');
      assert.equal(beforeNearbyFlood.nearbyLabel,nearbyLabel(nearbyFloodedSite));
      assert.ok(beforeNearbyFlood.oldSite.diamond>=8);
      assert.equal(beforeNearbyFlood.oldSite.flood,0);
      assert.equal(beforeNearbyFlood.newSite.diamond,0);

      await advanceMixedFrames(page,1,[30]);
      const firstNearbyFlood=await nearbyPresentation();
      assertNear(firstNearbyFlood.elapsed,8,'first wet frame for the nearby site');
      assert.equal(firstNearbyFlood.hudRenders,beforeNearbyFlood.hudRenders);
      assert.equal(firstNearbyFlood.hudBank,beforeNearbyFlood.hudBank);
      assert.ok(firstNearbyFlood.oldSite.flood>0,'the old site paints Flood on the same frame');
      assert.equal(firstNearbyFlood.nearbyLabel,nearbyLabel(nearbyReplacementSite),'the first wet frame replaces the nearby action label');
      assert.equal(firstNearbyFlood.oldSite.diamond,0,'the first wet frame removes the original diamond');
      assert.ok(firstNearbyFlood.newSite.diamond>=8,'the first wet frame paints the replacement diamond');
      assert.equal(firstNearbyFlood.newSite.flood,0);
      assert.deepEqual(firstNearbyFlood.proposal,proposal(blockedTile));
      assertNear(firstNearbyFlood.resources,730,'ordinary income after the sole 70-resource build');
      assert.equal(await confirm.isDisabled(),true);
      assert.equal(await suggestion.isEnabled(),true);
      await focusSite.tap();await frame(page);
      const latestFocus=await stats(page);
      assert.deepEqual(latestFocus.cursor,nearbyReplacementSite);
      assert.deepEqual(latestFocus.planning.proposal,proposal(blockedTile));
      await pause.tap();await frame(page);await idle(page);
      const nearbyCheckpoint=await saved(page);
      assert.equal(nearbyCheckpoint.elapsed,firstNearbyFlood.elapsed);
      assert.equal(nearbyCheckpoint.coins,firstNearbyFlood.resources);
      assert.deepEqual(nearbyCheckpoint.towers,built.towers);
      const nearbyCell=point=>nearbyCheckpoint.tiles[point.y*nearbyCheckpoint.width+point.x];
      assert.ok(nearbyCell(blockedTile).slime>0);
      assert.ok(nearbyCell(nearbyFloodedSite).slime>0);
      assert.equal(nearbyCell(nearbyReplacementSite).slime,0);

      // Seed 17 leaves just one opening at the map edge. The cannon can reopen it without clearing the draft tile.
      const lossDraft={x:10,y:0},nearbyExhaustedSite={x:12,y:0},coveringCannon={x:15,y:0};
      const lossCopy='The Flood covered the nearby suggestion. Choose another tile.';
      const lossPresentation=()=>nearbyPresentation([nearbyExhaustedSite,lossDraft]);
      await seedBriefing(page,{level:1,seed:17,coins:300,planBuild:true});
      await assertOrdinaryPause(page);
      await resume.tap();await frame(page);
      await cannonCard(page).tap();await stage(coveringCannon);
      await confirm.tap();await frame(page);await idle(page);
      const defended=await saved(page);
      assert.equal(defended.coins,230);
      assert.equal(defended.towers.length,1);
      assert.deepEqual({x:defended.towers[0].x,y:defended.towers[0].y},coveringCannon);
      await page.locator('#start-button').tap();await frame(page);
      await stage(lossDraft);
      await advanceMixedFrames(page,56,[100]);
      await advanceMixedFrames(page,3,[90]); // Run the normal HUD at 5.87 seconds, ahead of the Flood step.
      await advanceMixedFrames(page,1,[100]);
      const lastDrySite=await lossPresentation();
      assertNear(lastDrySite.elapsed,5.97,'last dry frame for the only nearby site');
      assert.equal(lastDrySite.nearbyLabel,nearbyLabel(nearbyExhaustedSite));
      assert.ok(lastDrySite.oldSite.diamond>=8);
      assert.equal(lastDrySite.oldSite.flood,0);
      assert.equal(await status.getAttribute('role'),'status');
      assert.ok(!(await status.textContent()).includes(lossCopy));
      assert.match(await status.textContent(),/Choose clear grass outside the Flood\./);

      await advanceMixedFrames(page,1,[30]);
      const exhausted=await lossPresentation();
      assertNear(exhausted.elapsed,6,'the only site floods in this frame');
      assertNear(exhausted.resources,830,'the live bank retains all income after the cannon purchase');
      assert.equal(exhausted.hudRenders,lastDrySite.hudRenders);
      assert.equal(exhausted.hudBank,lastDrySite.hudBank);
      assert.ok(exhausted.oldSite.flood>0);
      assert.equal(exhausted.oldSite.diamond,0);
      assert.deepEqual(exhausted.proposal,proposal(lossDraft));
      assert.equal(await nearbyMarker(),0);
      assert.equal(await suggestion.isHidden(),true);
      assert.equal(await focusSite.isHidden(),true);
      assert.equal(await confirm.isDisabled(),true);
      const exhaustedStatus=await status.textContent();
      assert.ok(exhaustedStatus.endsWith(`Choose clear grass outside the Flood. ${lossCopy}`),'the existing live region announces the last option flooded');
      const nearbyExhaustionAnnouncement=exhaustedStatus.slice(-lossCopy.length);

      await pause.tap();await frame(page);await idle(page);
      const beforePausedStagedFocus=await saved(page);
      await jump(page,40,20);
      assert.equal((await planMarkers()).buildPlanVisible,0);
      assert.equal(await focusDraft.isEnabled(),true,'staged focus stays available while paused without a nearby option');
      await focusDraft.tap();await frame(page);
      const pausedStagedFocus=await stats(page),pausedStagedFocusAfterNearbyLoss=pausedStagedFocus.cursor;
      assert.deepEqual(pausedStagedFocusAfterNearbyLoss,lossDraft);
      assert.equal(pausedStagedFocus.paused,true);
      assert.deepEqual(pausedStagedFocus.planning.proposal,proposal(lossDraft));
      await assertScoutPreview(page,lossDraft,/Staged placement/i);
      assert.equal(await page.locator('#scout-guidance').textContent(),'The outline marks your staged tile. Resume to change or use the draft.');
      const pausedStagedMarkers=await planMarkers();
      assert.equal(pausedStagedMarkers.buildPlanVisible,1);
      assert.equal(pausedStagedMarkers.suggestedBuildSiteVisible,0);
      assert.equal(await suggestion.isHidden(),true);
      assert.equal(await focusSite.isHidden(),true);
      assert.equal(await confirm.isDisabled(),true);
      await tapBattlefieldTile(page,nearbyExhaustedSite);
      await canvas.focus();await page.keyboard.press('Enter');await frame(page);await idle(page);
      assert.deepEqual((await stats(page)).planning.proposal,proposal(lossDraft),'paused scout input leaves the draft intact');
      assert.equal(await status.textContent(),exhaustedStatus);
      assert.deepEqual(await saved(page),beforePausedStagedFocus,'paused staged focus and scout input leave the checkpoint unchanged');
      await resume.tap();await frame(page);
      assert.equal(await page.locator('#scout-target').isHidden(),true);

      await advanceMixedFrames(page,8,[100]);
      assert.equal(await status.textContent(),exhaustedStatus,'the announcement remains while every option is blocked');
      assert.equal(await suggestion.isHidden(),true);
      await advanceMixedFrames(page,1,[100]);
      const recovered=await lossPresentation();
      assertNear(recovered.elapsed,6.9,'the cannon reopens the nearby site');
      assertNear(recovered.resources,920,'recovery spends no resources');
      assert.deepEqual(recovered.proposal,proposal(lossDraft));
      assert.equal(recovered.nearbyLabel,nearbyLabel(nearbyExhaustedSite));
      assert.equal(recovered.oldSite.flood,0);
      assert.ok(recovered.oldSite.diamond>=8);
      assert.equal(await suggestion.isVisible(),true);
      assert.equal(await suggestion.isEnabled(),true);
      assert.equal(await focusSite.isVisible(),true);
      assert.equal(await confirm.isDisabled(),true,'the original draft remains blocked');
      const recoveredStatus=await status.textContent();
      assert.match(recoveredStatus,/Choose clear grass outside the Flood\./);
      assert.ok(!recoveredStatus.includes(lossCopy),'the loss guidance clears when the nearby site returns');
      await pause.tap();await frame(page);await idle(page);
      const reopened=await saved(page);
      assert.equal(reopened.kills,1);
      assert.equal(reopened.coins,recovered.resources);
      assert.equal(reopened.towers.length,1);
      assert.ok(reopened.tiles[lossDraft.x].slime>0);
      assert.equal(reopened.tiles[nearbyExhaustedSite.x].slime,0);
      return{
        level:1,openingBank:opening.coins,liveBank:Math.round(blocked.coins),savedCoins:Math.round(built.coins),cost:spent,
        floodedAt:Math.round(blocked.elapsed*10)/10,blockedTile,builtTile,
        liveIncomeEnabled:true,liveFloodBlocked:true,blockedBankPreserved:true,replacementDisplayed:true,exactLiveCost:true,
        firstFloodFrameDisabled:true,firstFloodFrameUpdatedStatus:true,firstFloodFrameBlockedOverlay:true,
        beforeHudRefresh:true,heldConfirmCanceled:true,firstFloodFrameQuoteDelta,
        firstFloodFrameNearbyMarker,nearbyMarkerTile,nearbyMarkerOutsideViewport,nearbyMarkerAfterReturn,nearbyMarkerAfterReplacement,
        nearbyFocusPoint,nearbyFocusKeptDraft:true,pausedNearbyFocusMarker,pausedNearbyFocusReadOnly:true,
        nearbyFloodedAt:Math.round(firstNearbyFlood.elapsed*10)/10,nearbyFloodedSite,nearbyReplacementSite,
        nearbyReplacementBeforeHud:true,nearbyDiamondMoved:true,nearbyReplacementKeptDraftAndBank:true,
        nearbyExhaustedAt:Math.round(exhausted.elapsed*10)/10,nearbyExhaustedSite,nearbyExhaustionAnnouncement,
        nearbyExhaustionAnnouncedBeforeHud:true,nearbyExhaustionControlsCleared:true,
        nearbyRestoredAt:Math.round(recovered.elapsed*10)/10,nearbyRestoredSite:nearbyExhaustedSite,
        nearbyExhaustionClearedOnRecovery:true,nearbyExhaustionKeptDraft:true,
        stagedFocusPoint,stagedFocusRestoredBothMarkers:true,stagedFocusKeptDraftAndCheckpoint:true,
        pausedStagedFocusAfterNearbyLoss,pausedStagedFocusReadOnly:true,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('natural 2× income funds an exact-price cannon upgrade after manual restore',async page=>{
      const pattern=[7,12,24],rounds=5,price=73;
      const upgrade=page.locator('#upgrade-button'),quote=page.locator('#upgrade-quote');
      let shortfallQuote;
      const selectOpeningCannon=async()=>{
        await jump(page,openingCannon.x,openingCannon.y);
        await tapBattlefieldTile(page,openingCannon);
        assert.equal((await stats(page)).selectedTower?.type,'bolt');
      };
      const before=await prepareResourceThreshold(page,{speed:2,pattern,rounds,price,observeShortfall:async()=>{
        await selectOpeningCannon();
        const state=await stats(page), shown=await upgrade.textContent();
        assert.equal(state.paused,false);
        assertNear(state.resources,price-1,'ordinary income one point below the upgrade price');
        assert.equal(await page.locator('#resources-value').textContent(),'72');
        assert.equal(await upgrade.isDisabled(),true,`A genuine shortfall disables the visible ${JSON.stringify(shown)} control.`);
        assert.equal(shown,'Upgrade · 73 resources');
        assert.equal(await upgrade.getAttribute('aria-describedby'),'upgrade-quote');
        shortfallQuote=await quote.textContent();
        assert.match(shortfallQuote,/Level 1 → 2/);
        assert.match(shortfallQuote,/100 → 135 max HP/);
        assert.match(shortfallQuote,/Base attack interval 0\.78s → 0\.70s\./);
        assert.match(shortfallQuote,/1 more resource needed\./);
        await upgrade.evaluate(button=>button.click());
        const refused=await stats(page);
        assert.equal(refused.resources,state.resources);
        assert.equal(refused.ui.notices,state.ui.notices,'a disabled control does not attempt spending');
        assert.match(await page.locator('#tower-details').textContent(),/Level 1/);
      }});
      assert.equal(await upgrade.isDisabled(),true);
      const pausedQuote=await quote.textContent();
      assert.match(pausedQuote,/Resume to upgrade\./);
      const slot=page.locator('#menu [data-slot-index="0"]');
      await page.locator('#save-button').tap();
      await slot.getByRole('button',{name:'Save',exact:true}).tap();
      await slot.getByRole('button',{name:'Load',exact:true}).waitFor();await idle(page);
      const manual=await saved(page,0);
      assert.deepEqual(checkpointContents(manual),checkpointContents(before));
      const encoding=await page.evaluate(async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{return (await store.loadSlotSnapshot(0)).encoding;}
        finally{await store.close();}
      });
      assert.equal(encoding,'tile-runs-v1');
      await page.locator('#menu-close').tap();await frame(page);
      await page.locator('#speed-button').tap();await frame(page);
      await page.locator('#resume-button').tap();await frame(page);
      await advanceMixedFrames(page,1,[40]);
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      const later=await saved(page);
      assertNear(later.coins,77,'income earned after the manual save');
      assert.deepEqual(later.session,{speed:1,paused:true});

      await page.locator('#save-button').tap();
      await slot.getByRole('button',{name:'Load',exact:true}).tap();
      await page.getByRole('heading',{name:'Load slot 1?',exact:true}).waitFor();
      await page.getByRole('button',{name:'Confirm',exact:true}).tap();
      await page.locator('#menu').waitFor({state:'hidden'});await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      const restored=await saved(page),runtime=await stats(page);
      assert.deepEqual(checkpointContents(restored),checkpointContents(manual),'loading restores the raw balance and entire paused battle');
      assert.equal(runtime.paused,true);assert.equal(runtime.resources,before.coins);
      const bankLabel=await page.locator('#resources-value').textContent();
      assert.equal(bankLabel,'73');
      assert.equal(await page.locator('#speed-button').textContent(),'2× speed');

      await page.locator('#resume-button').tap();await frame(page);
      await selectOpeningCannon();
      assert.equal(await upgrade.isEnabled(),true);
      assert.equal(await upgrade.textContent(),'Upgrade · 73 resources');
      const readyQuote=await quote.textContent();
      assert.match(readyQuote,/Level 1 → 2/);
      assert.doesNotMatch(readyQuote,/more resources? needed|Resume to upgrade/);
      const upgradeAttempts=100;
      await upgrade.tap();
      assert.equal(await upgrade.isDisabled(),true,'Upgrade disables before another frame runs');
      const nextPriceLabel=await upgrade.textContent(),nextQuote=await quote.textContent();
      assert.equal(nextPriceLabel,'Upgrade · 98 resources');
      assert.match(nextQuote,/Level 2 → 3/);
      assert.match(nextQuote,/98 more resources needed\./);
      await upgrade.evaluate((button,repeats)=>{for(let index=0;index<repeats;index++)button.click();},upgradeAttempts-1);
      await frame(page);await idle(page);
      const after=await saved(page);
      assert.equal(after.elapsed,before.elapsed);
      assert.equal(after.towers.length,1);
      assert.equal(after.towers[0].id,before.towers[0].id);
      assert.equal(after.towers[0].level,2);
      assert.equal(after.towers[0].spent,before.towers[0].spent+price);
      assert.match(await page.locator('#tower-details').textContent(),/Level 2/);
      assert.equal(after.coins,0);assert.equal(await page.locator('#resources-value').textContent(),'0');
      assert.deepEqual(after.session,{speed:2,paused:false});
      assert.deepEqual(await saved(page,0),manual,'loading and upgrading leave the manual slot intact');
      const upgradeNotice=await page.locator('#notification').textContent();
      assert.equal(upgradeNotice,'Tower upgraded.');
      return{
        level:1,speed:2,restoration:'manual',framePatternMilliseconds:pattern,rounds,
        rawCoinsBefore:before.coins,bankLabel,restoredCheckpointExact:true,
        upgradeCost:after.towers[0].spent-before.towers[0].spent,towerLevel:after.towers[0].level,savedCoins:after.coins,
        manualSlot:1,manualSlotUnchanged:true,encoding,shortfallQuote,pausedQuote,readyQuote,nextPriceLabel,nextQuote,
        upgradeNotice,upgradeAttempts,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('Barracks upgrade quotes distinguish the tower from its 25 fixed-health soldiers',async page=>{
      const barracks={x:5,y:3};
      await seedBriefing(page,{level:1,seed:4,coins:552,largeText:true});
      await page.locator('#resume-button').tap();await frame(page);
      await page.locator('.tower-card[data-type="barracks"]').tap();
      await jump(page,barracks.x,barracks.y);await tapBattlefieldTile(page,barracks);await idle(page);
      const opening=await saved(page);
      assert.equal(opening.coins,392);
      assert.equal(opening.towers.length,1);assert.equal(opening.towers[0].type,'barracks');
      assert.equal(opening.towers[0].maxHp,150);
      assert.deepEqual(opening.soldiers.map(soldier=>soldier.deploymentRemaining),Array.from({length:25},(_,i)=>i*5));
      assert.deepEqual(opening.soldiers.map(soldier=>soldier.maxHp),Array(25).fill(100));

      await tapBattlefieldTile(page,barracks);
      assert.equal((await stats(page)).selectedTower?.type,'barracks');
      const upgrade=page.locator('#upgrade-button'),quote=page.locator('#upgrade-quote');
      await frame(page);
      assert.match(await page.locator('#squad-status').textContent(),/1\/25 active · 24 deploying/);
      await page.locator('#squad-status').tap();await frame(page);
      assert.match(await page.locator('#soldier-details').textContent(),/Soldier 25: deploys in 120s/);
      await page.locator('#squad-status').tap();await frame(page);
      assert.equal(await upgrade.isEnabled(),true);
      assert.equal(await upgrade.textContent(),'Upgrade · 168 resources');
      const firstQuote=await quote.textContent();
      assert.match(firstQuote,/Level 1 → 2/);
      assert.match(firstQuote,/150 → 185 max HP/);
      assert.match(firstQuote,/Soldier attack interval 1\.20s → 1\.00s\./);
      await noOverflow(page);
      await upgrade.tap();
      assert.equal(await upgrade.isEnabled(),true,'a separately initiated next-tier purchase is available when funded');
      assert.equal(await upgrade.textContent(),'Upgrade · 224 resources');
      const nextQuote=await quote.textContent();
      assert.match(nextQuote,/Level 2 → 3/);
      assert.match(nextQuote,/185 → 220 max HP/);
      assert.match(nextQuote,/Soldier attack interval 1\.00s → 0\.80s\./);
      await frame(page);await idle(page);
      const upgraded=await saved(page);
      assert.equal(upgraded.coins,224);
      assert.equal(upgraded.towers[0].level,2);assert.equal(upgraded.towers[0].maxHp,185);
      assert.deepEqual(upgraded.soldiers,opening.soldiers);

      await upgrade.tap();
      assert.equal(await upgrade.isDisabled(),true,'the next tier needs additional funds');
      const thirdQuote=await quote.textContent();
      assert.match(thirdQuote,/Level 3 → 4/);
      assert.match(thirdQuote,/280 more resources needed/);
      await frame(page);await idle(page);
      const third=await saved(page);
      assert.equal(third.towers[0].id,opening.towers[0].id);
      assert.equal(third.towers[0].level,3);assert.equal(third.towers[0].maxHp,220);
      assert.equal(third.towers[0].spent,552);assert.equal(third.coins,0);
      assert.deepEqual(third.soldiers,opening.soldiers);

      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      assert.deepEqual(checkpointContents(await saved(page)),{
        ...checkpointContents(third),session:{speed:1,paused:true},
      });
      return{
        firstQuote,nextQuote,thirdQuote,upgradeCosts:[168,224],towerLevel:3,towerMaxHp:220,savedCoins:0,
        soldierCount:third.soldiers.length,soldierMaxHp:100,soldierStateUnchanged:true,automaticRestoreExact:true,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('barrier upgrades preview armor and stop charging at the cap',async page=>{
      const point={x:5,y:3};
      await seedBriefing(page,{level:1,seed:4,coins:5000,largeText:true});
      await page.locator('#resume-button').tap();await frame(page);
      await page.locator('.tower-card[data-type="barrier"]').tap();
      await jump(page,point.x,point.y);await tapBattlefieldTile(page,point);
      await tapBattlefieldTile(page,point);
      const upgrade=page.locator('#upgrade-button'),quote=page.locator('#upgrade-quote');
      assert.match(await quote.textContent(),/Flood damage reduction 0 → 4%/);
      await upgrade.evaluate(button=>{for(let i=0;i<100;i++)button.click();});
      await frame(page);await idle(page);
      assert.ok(await upgrade.isDisabled());
      assert.match(await quote.textContent(),/Maximum level.*40%/);
      const final=await saved(page);
      assert.equal(final.towers[0].level,11);
      assert.equal(final.towers[0].maxHp,850);
      assert.equal(final.coins,2275);
      return {upgrades:10,remaining:final.coins};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('ten Barracks upgrades reach level 11 and persist across reload',async page=>{
      const point={x:5,y:3};
      await seedBriefing(page,{level:1,seed:4,coins:5000,largeText:true});
      await page.locator('#resume-button').tap();await frame(page);
      await page.locator('.tower-card[data-type="barracks"]').tap();
      await jump(page,point.x,point.y);await tapBattlefieldTile(page,point);
      await tapBattlefieldTile(page,point);
      const upgrade=page.locator('#upgrade-button'),quote=page.locator('#upgrade-quote');
      for(let i=0;i<10;i++){
        assert.match(await page.locator('#tower-details').textContent(),new RegExp('Upgrades '+i+'/10'));
        assert.ok(await upgrade.isEnabled());
        if(i===9)assert.match(await quote.textContent(),/0\.45s → 0\.40s/);
        await upgrade.tap();
      }
      assert.ok(await upgrade.isDisabled());
      assert.match(await quote.textContent(),/Maximum level/);
      assert.match(await page.locator('#tower-details').textContent(),/Level 11 .*Upgrades 10\/10/);
      await upgrade.evaluate(button=>button.click());
      await frame(page);await idle(page);await noOverflow(page);
      const final=await saved(page);
      assert.equal(final.coins,640);
      assert.equal(final.towers[0].level,11);
      assert.equal(final.towers[0].maxHp,500);
      assert.deepEqual(final.soldiers.map(s=>s.maxHp),Array(25).fill(100));
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      assert.deepEqual((await saved(page)).towers,final.towers);
      return {upgrades:10,remaining:final.coins};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await registerFoundryScenario({
      scenario,seedBriefing,frame,idle,jump,tapBattlefieldTile,advanceMixedFrames,stats,saved,
      assertNear,assertOrdinaryPause,checkpointContents,
    });

    async function seedPrepaidFoundry(page,foundry,settings){
      await page.goto(origin+'/fixture-seed.html',{waitUntil:'networkidle'});
      const backend=await page.evaluate(async({foundry,settings})=>{
        const game=await import('./src/engine.js'),state=game.createLevel(1,'campaign',4);
        state.coins=230;
        const built=game.placeTower(state,'foundry',foundry.x,foundry.y);
        if(!built.ok||!game.craftBarrierCharge(state,built.tower.id).ok)throw Error('Could not prepare the prepaid Foundry.');
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{
          await store.writeSettings({quality:360,audio:false,announcements:false,...settings});
          await store.saveAuto(state);
          return store.backend;
        }finally{await store.close();}
      },{foundry,settings});
      assert.equal(backend,'indexedDB');
      await page.goto(origin+'/',{waitUntil:'networkidle'});await frame(page);await idle(page);
    }

    await scenario('phone ward preview survives rotation and spends one charge on Enter',async page=>{
      const foundry={x:5,y:3};
      await seedPrepaidFoundry(page,foundry,{planBuild:false,largeText:true});
      await page.locator('#resume-button').tap();await frame(page);
      await selectAt(page,foundry.x,foundry.y);
      const deploy=page.locator('#deploy-button'),status=page.locator('#ward-preview-status');
      await deploy.tap();await frame(page);
      async function checkLayout(eligible){
        assert.equal(await status.getAttribute('data-eligible'),String(eligible));
        const layout=await page.evaluate(()=>{
          const bounds=id=>document.querySelector(id).getBoundingClientRect();
          const map=bounds('#battlefield'),caption=bounds('#ward-preview-status'),notice=document.querySelector('#notification');
          return {bar:bounds('.battle-bar').bottom,top:map.top,mapBottom:map.bottom,captionTop:caption.top,
            bottom:caption.bottom,limit:getComputedStyle(notice).opacity==='0'?innerHeight:bounds('#notification').top};
        });
        assert.ok(layout.top>=layout.bar-1&&layout.mapBottom<=layout.captionTop&&layout.bottom<=layout.limit+1,JSON.stringify(layout));
        assert.match(await status.textContent(),/500 HP.*1 stored charge/);
        return layout;
      }
      const portrait=await checkLayout(false);
      for(const key of ['ArrowLeft','ArrowLeft','ArrowUp'])await page.keyboard.press(key);
      await frame(page);
      assert.deepEqual((await stats(page)).cursor,{x:3,y:2});
      await page.evaluate(()=>{window.rotationReady=false;window.addEventListener('resize',()=>{window.rotationReady=true;},{once:true});});
      await page.setViewportSize({width:568,height:320});
      await page.waitForFunction(()=>window.rotationReady,null,{polling:20});await frame(page);
      const landscape=await checkLayout(true);
      assert.equal(await page.evaluate(async()=>(await import('./src/main.js')).getViewStats().wardPreviewVisible),1);
      assert.deepEqual((await stats(page)).cursor,{x:3,y:2});
      assert.equal((await saved(page)).towers[0].charges,1);
      await page.keyboard.press('Enter');await frame(page);await idle(page);
      const after=await saved(page);
      assert.equal(after.towers[0].charges,0);
      assert.equal(after.coins,0);
      assert.deepEqual(after.towers.filter(t=>t.type==='ward').map(({x,y,hp})=>({x,y,hp})),[{x:3,y:2,hp:500}]);
      assert.equal(await status.isVisible(),false);
      return {portrait,landscape};
    },{viewport:{width:320,height:568},touch:true,controlledClock:true});

    function phoneScout(page){
      async function resize(size){
        await page.evaluate(()=>{window.rotationReady=false;window.addEventListener('resize',()=>{window.rotationReady=true;},{once:true});});
        await page.setViewportSize(size);
        await page.waitForFunction(()=>window.rotationReady,null,{polling:20});await frame(page);
      }
      async function checkScout(marker){
        // Measure before a Playwright action scrolls Resume into view.
        const layout=await page.evaluate(async marker=>{
          const bounds=id=>document.querySelector(id).getBoundingClientRect();
          const map=bounds('#battlefield'),resume=bounds('#resume-button');
          return {bar:bounds('.battle-bar').bottom,top:map.top,mapBottom:map.bottom,
            targetTop:bounds('#scout-target').top,guidanceBottom:bounds('#scout-guidance').bottom,
            resumeTop:resume.top,resumeBottom:resume.bottom,height:innerHeight,
            reachable:document.elementFromPoint(resume.x+resume.width/2,resume.y+resume.height/2)?.id==='resume-button',
            marker:(await import('./src/main.js')).getViewStats()[marker]};
        },marker);
        assert.ok(layout.top>=layout.bar-1&&layout.mapBottom-layout.top>=56&&layout.targetTop>=layout.mapBottom
          &&layout.guidanceBottom<=layout.height&&layout.resumeTop>=layout.mapBottom&&layout.resumeBottom<=layout.height
          &&layout.reachable&&layout.marker===1,JSON.stringify(layout));
        return layout;
      }
      return {resize,checkScout};
    }

    for(const viewport of [{width:320,height:568},{width:568,height:320}]){
      await scenario(`edge scouting survives text changes at ${viewport.width}x${viewport.height}`,async page=>{
        const {resize,checkScout}=phoneScout(page),site={x:6,y:0};
        await seedBriefing(page,{level:1,seed:4,coins:552});
        await page.locator('#resume-button').tap();await frame(page);
        await page.locator('.tower-card[data-type="bolt"]').tap();
        await jump(page,site.x,site.y);await tapBattlefieldTile(page,site);await tapBattlefieldTile(page,site);
        await page.locator('#pause-button').tap();await frame(page);
        await page.locator('#focus-target-preview').tap();await frame(page);await idle(page);
        const before=await saved(page);
        await checkScout('targetMarkerVisible');
        for(const large of [true,false]){
          await page.keyboard.press('m');
          const menu=page.locator('#menu');
          for(const name of ['Options','Accessibility accommodations']){
            await menu.getByRole('button',{name,exact:true}).tap();
          }
          const toggle=menu.getByLabel('Larger text and controls',{exact:true});
          await toggle.setChecked(large);await frame(page);
          await resize(large?{width:viewport.height,height:viewport.width}:viewport);
          assert.equal(await toggle.evaluate(input=>document.activeElement===input),true);
          await page.keyboard.press('Escape');await frame(page);await idle(page);
          assert.equal(await page.evaluate(()=>document.activeElement.id),'battlefield');
          await checkScout('targetMarkerVisible');
          const center=await page.evaluate(async()=>{
            const {camera,cursor}=(await import('./src/main.js')).getRuntimeStats();
            const map=document.querySelector('#battlefield').getBoundingClientRect();
            const x=map.left+map.width/2+(cursor.x+.5-camera.x)*camera.zoom;
            const y=map.top+map.height/2+(cursor.y+.5-camera.y)*camera.zoom;
            return {x,y,top:map.top,hit:document.elementFromPoint(x,y)?.id};
          });
          assert.equal(center.hit,'battlefield',JSON.stringify(center));
          const current=await stats(page);
          assert.equal(current.paused,true);
          assert.deepEqual(current.cursor,{x:8,y:0});
          assert.equal(current.elapsed,before.elapsed);
          assert.equal(current.resources,before.coins);
          assert.deepEqual((await saved(page)).towers,before.towers);
        }
        await page.locator('#view-orders').tap();await frame(page);
        const ordersTop=()=>page.locator('#commands').evaluate(panel=>panel.getBoundingClientRect().top);
        const beforeMenu=await ordersTop();
        await page.keyboard.press('m');await frame(page);
        await page.keyboard.press('Escape');await frame(page);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'defenses-tab');
        assert.equal(await ordersTop(),beforeMenu,'closing the menu leaves Orders in place');
        await page.locator('#view-map').tap();await frame(page);
        await checkScout('targetMarkerVisible');
        return {edgeMarker:true,focusRestored:true,ordersPreserved:true};
      },{viewport,touch:true,controlledClock:true});
    }

    for(const [type,site,focus,marker] of [
      ['bolt',{x:6,y:0},'#focus-target-preview','targetMarkerVisible'],
      ['barracks',{x:5,y:3},'#focus-rally-preview','rallyPreviewVisible'],
    ]){
      await scenario(`paused tower orders survive rotation for ${type}`,async page=>{
        const {resize,checkScout}=phoneScout(page);
        await seedBriefing(page,{level:1,seed:4,coins:552,largeText:true});
        const resume=page.locator('#resume-button');
        await resume.tap();await frame(page);
        await page.locator(`.tower-card[data-type="${type}"]`).tap();
        await jump(page,site.x,site.y);await tapBattlefieldTile(page,site);await tapBattlefieldTile(page,site);
        if(type==='barracks'){
          await page.locator('#rally-column').fill('4');
          await page.locator('#rally-row').fill('3');await frame(page);
          assert.equal(await page.locator('#rally-set').isEnabled(),true);
        }
        await page.locator('#pause-button').tap();await frame(page);await idle(page);
        const before=await saved(page);
        await page.locator(focus).tap();await frame(page);
        const point=(await stats(page)).cursor;
        assert.deepEqual(point,type==='bolt'?{x:8,y:0}:{x:3,y:2});
        const portrait=await checkScout(marker);
        await resize({width:568,height:320});
        const landscape=await checkScout(marker);
        assert.deepEqual((await stats(page)).cursor,point);
        assert.deepEqual(await saved(page),before);
        await resume.tap();await frame(page);await idle(page);
        assert.equal((await stats(page)).paused,false);
        assert.equal((await stats(page)).selectedTower.type,type);
        assert.deepEqual((await saved(page)).towers,before.towers);
        if(type==='barracks'){
          await page.locator('#rally-set').tap();await frame(page);await idle(page);
          assert.deepEqual((await saved(page)).towers[0].rallyTarget,point);
        }
        return {portrait,landscape};
      },{viewport:{width:320,height:568},touch:true,controlledClock:true});
    }

    for(const viewport of [{width:320,height:568},{width:568,height:320}]){
      await scenario(`paused ward draft stays readable at ${viewport.width}x${viewport.height}`,async page=>{
        const foundry={x:5,y:3};
        await seedPrepaidFoundry(page,foundry,{planBuild:true,largeText:true});
        const resume=page.locator('#resume-button'),confirm=page.locator('#build-plan-confirm');
        await resume.tap();await frame(page);
        await page.locator('#battlefield').focus();await page.keyboard.press('Escape');await frame(page);
        await selectAt(page,foundry.x,foundry.y);
        await page.locator('#deploy-button').tap();await frame(page);
        const opposite={width:viewport.height,height:viewport.width};
        const {resize,checkScout}=phoneScout(page);
        await page.keyboard.press('Enter');await frame(page);
        await page.locator('#pause-button').tap();await frame(page);
        await page.locator('#focus-build-site').tap();await frame(page);
        const nearby=await checkScout('suggestedBuildSiteVisible');
        const suggestion=(await stats(page)).cursor;
        await resize(opposite);
        const rotatedNearby=await checkScout('suggestedBuildSiteVisible');
        await resize(viewport);
        await checkScout('suggestedBuildSiteVisible');
        assert.deepEqual((await stats(page)).cursor,suggestion);
        assert.deepEqual((await stats(page)).planning.proposal,{type:'ward',...foundry});
        assert.equal(await page.locator('#build-plan-suggestion').isDisabled(),true);
        await resume.tap();await frame(page);
        await page.locator('#build-plan-cancel').tap();await frame(page);
        await jump(page,foundry.x,foundry.y);await page.locator('#battlefield').focus();
        await page.locator('#view-map').tap();await frame(page);
        for(const key of ['ArrowLeft','ArrowLeft','ArrowUp','Enter'])await page.keyboard.press(key);
        await frame(page);
        const proposal={type:'ward',x:3,y:2};
        async function checkDraft(paused){
          const current=await stats(page);
          assert.equal(current.paused,paused);
          assert.deepEqual(current.planning.proposal,proposal);
          assert.equal(await confirm.isDisabled(),paused);
          const layout=await page.evaluate(()=>{
            const bounds=id=>document.querySelector(id).getBoundingClientRect();
            const map=bounds('#battlefield'),caption=bounds('#ward-preview-status'),resume=bounds('#resume-button');
            const notice=document.querySelector('#notification');
            return {bar:bounds('.battle-bar').bottom,top:map.top,mapBottom:map.bottom,
              resumeTop:resume.top,resumeBottom:resume.bottom,captionTop:caption.top,bottom:caption.bottom,
              limit:getComputedStyle(notice).opacity==='0'?innerHeight:notice.getBoundingClientRect().top};
          });
          assert.ok(layout.top>=layout.bar-1&&layout.mapBottom<=layout.captionTop&&layout.bottom<=layout.limit+1,JSON.stringify(layout));
          if(paused)assert.ok(layout.resumeTop>=layout.top-1&&layout.resumeBottom<=layout.mapBottom+1,JSON.stringify(layout));
          assert.match(await page.locator('#ward-preview-status').textContent(),/Ward staged\. Column 4, row 3/);
          return layout;
        }
        const staged=await checkDraft(false);
        await page.locator('#pause-button').tap();await frame(page);
        const paused=await checkDraft(true);
        assert.equal(paused.mapBottom,staged.mapBottom,'pause keeps the map and caption in place');
        await resume.tap();await frame(page);await idle(page);
        const resumed=await checkDraft(false);
        await page.locator('#pause-button').tap();await frame(page);
        await resize(opposite);
        const rotated=await checkDraft(true);
        await page.locator('#focus-build-draft').tap();await frame(page);
        assert.equal(await page.locator('#pause-overlay.scout-preview').isVisible(),true);
        assert.equal(await confirm.isDisabled(),true);
        assert.deepEqual((await stats(page)).cursor,{x:3,y:2});
        const scout=await checkScout('wardPreviewVisible');
        await resume.tap();await frame(page);await idle(page);
        const returned=await checkDraft(false);
        assert.equal(await page.evaluate(async()=>(await import('./src/main.js')).getViewStats().wardPreviewVisible),1);
        assert.equal((await saved(page)).towers[0].charges,1);
        await confirm.tap();await frame(page);await idle(page);
        const after=await saved(page);
        assert.equal(after.towers[0].charges,0);
        assert.deepEqual(after.towers.filter(t=>t.type==='ward').map(({x,y,hp})=>({x,y,hp})),[{x:3,y:2,hp:500}]);
        return {nearby,rotatedNearby,staged,paused,resumed,rotated,scout,returned};
      },{viewport,touch:true,controlledClock:true});
    }

    await scenario('planned ward confirmation rechecks live Flood and clears transient drafts',async page=>{
      const foundry={x:5,y:3},clearTile={x:3,y:2},floodedTile={x:9,y:2};
      await seedPrepaidFoundry(page,foundry,{planBuild:true});
      await assertOrdinaryPause(page);
      const confirm=page.locator('#build-plan-confirm'),status=page.locator('#build-plan-status');
      const cancel=page.locator('#build-plan-cancel'),deploy=page.locator('#deploy-button');
      const planning=page.locator('#build-planning'),canvas=page.locator('#battlefield');
      const pauseButton=page.locator('#pause-button'),resume=page.locator('#resume-button');
      const proposal=point=>({type:'ward',...point});
      const assertStock=state=>{
        assert.equal(state.towers.length,1,'the Foundry is still the only defense');
        const {type,spent,charges}=state.towers[0];
        assert.deepEqual({type,spent,charges},{type:'foundry',spent:180,charges:1});
      };
      const arm=async()=>{
        if((await stats(page)).selectedTower?.type!=='foundry'){
          await canvas.focus();await page.keyboard.press('Escape');await frame(page);
          await jump(page,foundry.x,foundry.y);await tapBattlefieldTile(page,foundry);
        }
        assert.equal((await stats(page)).selectedTower?.type,'foundry');
        if(await deploy.getAttribute('aria-pressed')!=='true'){await deploy.tap();await frame(page);}
        assert.equal(await deploy.getAttribute('aria-pressed'),'true');
      };
      const stage=async point=>{
        await jump(page,point.x,point.y);await tapBattlefieldTile(page,point);
        assert.deepEqual((await stats(page)).planning.proposal,proposal(point));
        assert.equal(await confirm.textContent(),'Confirm deployment');
        assert.match(await status.textContent(),/Ready\. Confirm to deploy here\./);
        assert.equal(await confirm.isEnabled(),true);
      };
      const assertCleared=async reason=>{
        assert.equal((await stats(page)).planning.proposal,null,reason);
        assert.equal(await confirm.isDisabled(),true);
        assert.equal(await cancel.isDisabled(),true);
        await idle(page);assertStock(await saved(page));
      };

      await resume.tap();await frame(page);await idle(page);
      const resumed=await saved(page);
      assert.equal(resumed.coins,0);assertStock(resumed);
      await arm();await stage(clearTile);await idle(page);
      assert.deepEqual(await saved(page),resumed,'staging changes neither stock nor the committed battlefield');
      await pauseButton.tap();await frame(page);
      assert.deepEqual((await stats(page)).planning.proposal,proposal(clearTile),'pause keeps the current draft for read-only review');
      assert.match(await status.textContent(),/Resume before confirming\./);
      assert.equal(await confirm.isDisabled(),true);
      await confirm.evaluate(button=>button.click());await idle(page);
      const expectedPaused={...checkpointContents(resumed),session:{...resumed.session,paused:true}};
      assert.deepEqual(checkpointContents(await saved(page)),expectedPaused,'paused confirmation leaves the prepaid stock intact');
      await resume.tap();await frame(page);
      assert.deepEqual((await stats(page)).planning.proposal,proposal(clearTile));
      assert.match(await status.textContent(),/Ready\. Confirm to deploy here\./);
      assert.equal(await confirm.isEnabled(),true);

      await page.locator('#menu-button').tap();await frame(page);
      await page.locator('#menu-close').tap();await frame(page);
      await assertCleared('opening the menu clears the ward draft');
      await resume.tap();await frame(page);
      await arm();await stage(clearTile);
      await canvas.focus();await page.keyboard.press('1');await frame(page);
      assert.equal(await page.locator('.tower-card[data-type="bolt"]').getAttribute('aria-pressed'),'true');
      await assertCleared('selecting another defense clears the ward draft');

      await arm();await stage(clearTile);
      await planning.uncheck();await frame(page);
      assert.equal((await stats(page)).planning.enabled,false);
      await assertCleared('turning off planning clears the ward draft');
      assert.equal(await deploy.getAttribute('aria-pressed'),'false');
      await planning.check();await frame(page);
      await arm();await stage(clearTile);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      assert.equal((await stats(page)).planning.enabled,true);
      await assertCleared('reloading restores the setting and stock without a transient draft');
      assert.deepEqual(checkpointContents(await saved(page)),expectedPaused);

      await resume.tap();await frame(page);
      await page.locator('#start-button').tap();await frame(page);
      await arm();await stage(floodedTile);
      await advanceMixedFrames(page,32,[60]);
      const beforeFlood=await planPresentation(page,floodedTile,true);
      assertNear(beforeFlood.elapsed,1.92,'last dry ward frame');
      assert.equal(beforeFlood.visible,1);
      assert.equal(beforeFlood.disabled,false);
      assert.match(beforeFlood.wardStatus,/Ward staged\. Column 10, row 3\. Review the placement under Defenses\./);
      assert.ok(beforeFlood.readyPixels>0);
      assert.equal(beforeFlood.blockedPixels,0);

      // One ordinary expansion frame wets the draft before the 0.2-second HUD refresh is due.
      await advanceMixedFrames(page,1,[80]);
      const firstFloodFrame=await planPresentation(page,floodedTile,true);
      assertNear(firstFloodFrame.elapsed,2,'first wet ward frame');
      assertNear(firstFloodFrame.resources,200,'the live bank advances on the first wet frame');
      assert.equal(firstFloodFrame.disabled,true);
      assert.match(firstFloodFrame.status,/Choose clear grass outside the Flood\./);
      assert.match(firstFloodFrame.wardStatus,/Choose clear grass outside the Flood\./);
      assert.equal(firstFloodFrame.visible,1);
      assert.ok(firstFloodFrame.blockedPixels>0,'the first wet frame paints the blocked ward outline');
      assert.equal(firstFloodFrame.readyPixels,0);
      assert.equal(firstFloodFrame.hudRenders,beforeFlood.hudRenders,'the ward update must not render the full HUD');
      assert.equal(firstFloodFrame.hudBank,beforeFlood.hudBank);
      const firstFloodFrameQuoteDelta=firstFloodFrame.quotes-beforeFlood.quotes;
      assert.equal(firstFloodFrameQuoteDelta,1,'the wet ward tile is quoted exactly once');
      assert.deepEqual((await stats(page)).planning.proposal,proposal(floodedTile));
      await confirm.evaluate(button=>button.click());
      await pauseButton.tap();await frame(page);await idle(page);
      const blocked=await saved(page);
      assertNear(blocked.elapsed,2,'ordinary Flood reaches the staged tile at the first expansion');
      assert.ok(blocked.tiles[floodedTile.y*blocked.width+floodedTile.x].slime>0);
      assertStock(blocked);
      await resume.tap();await frame(page);
      assert.equal(await confirm.isDisabled(),true,'a flooded proposal stays blocked on resume');

      await stage(clearTile);
      await confirm.tap();await frame(page);await idle(page);
      const committed=await saved(page);
      assert.equal(committed.elapsed,blocked.elapsed);
      assert.equal(committed.coins,blocked.coins,'a prepaid deployment does not spend again');
      assert.equal(committed.towers[0].charges,0);
      assert.equal(committed.towers.length,2);
      const {type,x,y,hp,maxHp,spent}=committed.towers[1];
      assert.deepEqual({type,x,y,hp,maxHp,spent},{type:'ward',...clearTile,hp:500,maxHp:500,spent:50});
      assert.equal((await stats(page)).planning.proposal,null);
      assert.equal(await confirm.isDisabled(),true);
      return{
        pausedDraftRetained:true,pausedConfirmBlocked:true,resumeRevalidated:true,menuCleared:true,selectionCleared:true,
        settingsCleared:true,reloadCleared:true,liveFloodBlocked:true,blockedChargePreserved:true,singleChargeDeployed:true,
        floodedTile,finalWard:clearTile,floodedAt:Math.round(blocked.elapsed*10)/10,wardHp:hp,
        firstFloodFrameDisabled:true,firstFloodFrameUpdatedStatus:true,firstFloodFrameBlockedOverlay:true,
        beforeHudRefresh:true,firstFloodFrameQuoteDelta,
      };
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('mobile attack priority preview tracks the current target without issuing orders',async page=>{
      const sites=[{x:6,y:0},{x:12,y:0},{x:4,y:5}],preview=page.locator('#target-preview');
      const priority=page.locator('#target-priority'),fallback='source-out-of-range';
      const focusTarget=page.locator('#focus-target-preview'),canvas=page.locator('#battlefield');
      const localTarget={x:8,y:0},sourceTarget={x:11,y:0};
      const viewport={width:390,height:844};
      const expectMarker=async (visible,label)=>{
        const actual=await page.evaluate(async()=>(await import('./src/main.js')).getViewStats().targetMarkerVisible);
        assert.equal(actual,visible?1:0,label);
      };
      const focusPreview=async point=>{
        await idle(page);
        const before=await stats(page);
        assert.equal(await focusTarget.isEnabled(),true);
        await focusTarget.tap();await frame(page);await idle(page);
        const after=await stats(page);
        assert.deepEqual(after.cursor,point,'focus moves the map cursor onto the displayed target');
        assert.equal(after.selectedTower?.id,before.selectedTower?.id,'focus retains the selected tower');
        assert.equal(after.paused,before.paused,'focus preserves the current pause state');
        assert.equal(after.elapsed,before.elapsed,'focus advances no battle time');
        assert.equal(after.autosave.requests,before.autosave.requests,'focusing a target requests no save');
        assert.equal(await canvas.evaluate(element=>document.activeElement===element),true,'focus returns to the battlefield');
        const position=await battlefieldTilePosition(page,point);
        await expectMarker(true,'the preview target is marked after focusing its tile');
        if(after.paused){
          assert.match(await page.locator('#pause-overlay').getAttribute('class'),/\bscout-preview\b/);
          assert.match(await page.locator('#scout-target').textContent(),/Previewed attack target/);
          assert.equal(await canvas.evaluate((element,{x,y})=>document.elementFromPoint(x,y)===element,position),true,
            'paused focus reveals the marked tile under ordinary touch navigation');
        }
      };
      const expectTarget=async (kind,reason,pattern)=>{
        assert.equal(await preview.isVisible(),true);
        assert.equal(await preview.getAttribute('data-kind'),kind);
        assert.equal(await preview.getAttribute('data-fallback'),reason);
        const text=await preview.textContent();
        assert.match(text,pattern);
        assert.match(text,/Attack range 3\.05 tiles\./);
        if(reason===fallback)assert.match(text,/Flood core is out of range\. Using Nearest the home\./);
        return text;
      };
      const selectTower=async site=>{
        await jump(page,site.x,site.y);await tapBattlefieldTile(page,site);
      };
      await seedBriefing(page,{level:1,seed:4,coins:210});
      const backend=await page.evaluate(async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{return store.backend;}finally{await store.close();}
      });
      assert.equal(backend,'indexedDB');
      await page.locator('#resume-button').tap();await frame(page);
      for(const site of sites){
        await page.locator('.tower-card[data-type="bolt"]').tap();
        await selectTower(site);await tapBattlefieldTile(page,site);
        assert.equal(await priority.inputValue(),'home');
        await priority.press('End');await frame(page);await idle(page);
        assert.equal(await priority.inputValue(),'source');
      }
      const built=await saved(page);
      assert.equal(built.phase,'build');assert.equal(built.coins,0);assert.equal(built.elapsed,0);
      assert.deepEqual(built.towers.map(({x,y})=>({x,y})),sites);
      assert.deepEqual(built.towers.map(tower=>tower.targetPriority),['source','source','source']);
      assert.equal(await priority.getAttribute('aria-describedby'),'target-preview');
      await expectTarget('none',fallback,/^Target preview\. No Flood in range\./);
      assert.equal(await focusTarget.isDisabled(),true,'no target leaves the focus control disabled');
      await expectMarker(false,'an empty range has no marker');
      await selectTower(sites[0]);
      await expectTarget('flood',fallback,/^Target preview\. Flood tile at column 9, row 1.*26 HP/);
      await expectMarker(true,'the local fallback target is marked');
      await jump(page,35,12);
      await expectMarker(false,'a target outside the camera viewport is clipped');
      await focusPreview(localTarget);

      await page.locator('#base-tab').tap();await frame(page);
      assert.equal(await preview.isVisible(),false,'Home hides the defense preview');
      await expectMarker(false,'Home hides the battlefield marker');
      await page.locator('#defenses-tab').tap();await frame(page);
      await expectMarker(true,'returning to Defenses restores the marker');
      await page.locator('.tower-card[data-type="bolt"]').tap();await frame(page);
      assert.equal(await preview.isVisible(),false,'choosing a new build clears the inspected defense');
      await expectMarker(false,'changing selection clears the battlefield marker');
      await page.keyboard.press('Escape');await frame(page);

      await selectTower(sites[1]);
      await expectTarget('source','',/^Target preview\. Flood core at column 12, row 1.*1,000 HP/);
      await expectMarker(true,'the in-range core is marked for the newly selected tower');
      await jump(page,35,12);
      await focusTarget.focus();await page.keyboard.down('Space');
      const held=await stats(page);
      await priority.selectOption('weakest');await frame(page);
      await expectTarget('flood','',/^Target preview\. Flood tile at column 11, row 3/);
      assert.equal(await focusTarget.evaluate(element=>document.activeElement===element),true,'the focus control still owns the held key');
      await page.keyboard.up('Space');await frame(page);
      const released=await stats(page);
      assert.deepEqual(released.cursor,held.cursor,'releasing a held focus key cannot use a replacement target');
      assert.equal(released.inspection.focusFlushes,held.inspection.focusFlushes,'a stale held focus never reaches map navigation');
      await priority.press('End');await frame(page);
      await expectTarget('source','',/^Target preview\. Flood core at column 12, row 1.*1,000 HP/);
      await focusPreview(sourceTarget);
      await idle(page);
      assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(built),'inspecting current targets leaves the build checkpoint intact');

      await page.locator('#start-button').tap();await frame(page);
      await advanceMixedFrames(page,2,[100]);await idle(page);
      assert.equal((await stats(page)).phase,'wave');
      const liveSource=await expectTarget('source','',/^Target preview\. Flood core at column 12, row 1.*978 HP/);
      await selectTower(sites[0]);
      const liveFallback=await expectTarget('flood',fallback,/^Target preview\. Flood tile at column 9, row 1.*4 HP/);
      await expectMarker(true,'the updated wave preview has a marker');
      await page.locator('#pause-button').tap();await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      assert.equal(await priority.isDisabled(),true);
      assert.equal(await preview.textContent(),liveFallback,'the paused preview remains readable');
      await expectMarker(true,'the target remains marked while paused');
      const paused=await saved(page);
      assertNear(paused.elapsed,.2,'the two active frames reach the expected checkpoint');
      assert.equal(paused.flood.hp,978);assert.equal(paused.tiles[8].slime,4);
      await jump(page,35,12);
      await expectMarker(false,'panning away clips the paused marker');
      await focusPreview(localTarget);
      const focusBefore=(await stats(page)).inspection;
      await focusTarget.evaluate(button=>{for(let count=0;count<100;count++)button.click();});
      const focusQueued=(await stats(page)).inspection;
      assert.equal(focusQueued.focusRequests-focusBefore.focusRequests,100,'each activation enters the same map navigation queue');
      assert.equal(focusQueued.focusCoalesced-focusBefore.focusCoalesced,99,'100 activations retain one pending focus');
      assert.equal(focusQueued.focusFlushes,focusBefore.focusFlushes,'the burst has not moved the map before the next frame');
      await frame(page);
      assert.equal((await stats(page)).inspection.focusFlushes-focusBefore.focusFlushes,1,'one frame applies just the latest focus');

      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      await assertOrdinaryPause(page);
      assert.equal(await preview.isVisible(),false,'restored runs start without a selected tower');
      await expectMarker(false,'reload starts without a marker');
      const inspectFromRoster=async tower=>{
        await page.locator('#defense-roster-button').tap();await frame(page);
        await page.getByRole('heading',{name:'Defense roster',exact:true}).waitFor();
        await page.getByRole('button',{name:`Inspect Sprout cannon #${tower.id}`,exact:true}).tap();await frame(page);
        assert.equal((await stats(page)).selectedTower?.id,tower.id);
        assert.equal((await stats(page)).paused,true);
        assert.equal(await priority.isDisabled(),true);
        assert.equal(await priority.inputValue(),'source');
      };
      await inspectFromRoster(paused.towers[1]);
      assert.equal(await preview.textContent(),liveSource);
      await focusPreview(sourceTarget);
      await inspectFromRoster(paused.towers[0]);
      assert.equal(await preview.textContent(),liveFallback);
      await expectMarker(true,'the restored fallback target is marked');
      await idle(page);
      assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(paused),'loading and inspecting the preview preserve the paused battle and orders');

      await page.locator('#pause-button').tap();await frame(page);
      await advanceScoutingFrames(page,6);
      const oldTarget=await preview.textContent();
      assert.match(oldTarget,/Flood tile at column 9, row 1.*4 HP/);
      await advanceScoutingFrames(page,1);
      const stale=await stats(page);
      assertNear(stale.elapsed,.9,'the next shot lands between regular HUD updates');
      assert.equal(await preview.textContent(),oldTarget,'the HUD still describes the cleared tile');
      await focusTarget.evaluate(button=>button.click());
      await frame(page);
      const refreshed=await stats(page);
      assert.deepEqual(refreshed.cursor,stale.cursor,'a cleared target must not move the camera');
      assert.equal(refreshed.inspection.focusFlushes,stale.inspection.focusFlushes);
      assert.equal(refreshed.inspection.focusCanceled,stale.inspection.focusCanceled+1);
      assert.equal(refreshed.autosave.requests,stale.autosave.requests);
      assert.equal(refreshed.selectedTower?.id,stale.selectedTower?.id);
      assert.doesNotMatch(await preview.textContent(),/Flood tile at column 9, row 1/);

      return{backend,viewport,restoredPriority:'source',fallbackOutOfRange:true,inRangeSource:true,noTarget:true,
        pausedPreview:true,restoredPreview:true,previewStateUnchanged:true,
        localTarget,localHealth:[26,4],sourceHealth:[1000,978],
        targetMarkerLive:true,targetMarkerPaused:true,targetMarkerRestored:true,focusMovesCamera:true,
        focusLeavesCheckpointUnchanged:true,noTargetFocusDisabled:true,markerClearedOnSelection:true,
        markerClearedOnHome:true,markerClippedOffscreen:true,pausedTargetOnUnobstructedMap:true,
        focusHeldIntentCanceled:true,focusBurstFlushes:1,clearedTargetFocusRejected:true};
    },{viewport:{width:390,height:844},touch:true,controlledClock:true});

    await scenario('new defenses and burst tactical orders survive real manual save and load', async (page,context) => {
      await page.evaluate(async () => {
        const game=await import('./src/engine.js'),state=game.createLevel(21);state.coins=10000;
        for(const [x,y] of [[5,5],[6,5],[7,5],[5,6],[5,7]])Object.assign(state.tiles[y*state.width+x],{terrain:'grass',elevation:0,slime:0});
        const store=await(await import('./src/storage.js')).openSaveStore();try{await store.saveAuto(state);}finally{await store.close();}
      });
      await page.reload({waitUntil:'networkidle'});await frame(page);assert.equal((await stats(page)).paused,true);
      await page.locator('#pause-button').click();await frame(page);
      for(const [key,type,x,y] of [['8','arc',5,5],['9','medic',6,5],['0','relay',7,5],['4','barracks',5,6]]){
        await page.locator('#battlefield').focus();await page.keyboard.press(key);await frame(page);
        assert.equal(await page.locator(`.tower-card[data-type="${type}"]`).getAttribute('aria-pressed'),'true');
        await selectAt(page,x,y);
      }
      await idle(page);let state=await saved(page);assert.deepEqual(state.towers.map(t=>t.type),['arc','medic','relay','barracks']);assert.equal(state.coins,9250);
      await selectAt(page,5,5);await page.locator('#target-priority').selectOption('strongest');
      // Isolate the command task from background saves during slow CDP waits.
      const burst=await page.locator('#target-priority').evaluate(async select=>{
        const runtime=await import('./src/main.js'),before=runtime.getRuntimeStats().autosave;
        for(let i=0;i<1000;i++){select.value=['home','strongest','weakest','source'][i%4];select.dispatchEvent(new Event('change',{bubbles:true}));}
        const after=runtime.getRuntimeStats().autosave;
        return{requests:after.requests-before.requests,coalesced:after.coalesced-before.coalesced,captures:after.captures-before.captures,maxPending:after.maxPending,maxInFlight:after.maxInFlight};
      });
      assert.equal(burst.requests,1000);assert.ok(burst.coalesced>=998,'commands share at most one active and one pending batch');assert.ok(burst.captures<=1,'at most one capture starts within a synchronous burst');assert.equal(burst.maxPending,1);assert.equal(burst.maxInFlight,1);
      await idle(page);state=await saved(page);assert.equal(state.towers.find(t=>t.type==='arc').targetPriority,'source');assert.equal(state.coins,9250);
      await selectAt(page,5,6);
      const rallyColumn=page.locator('#rally-column'),rallyRow=page.locator('#rally-row');
      const setRally=page.locator('#rally-set'),rallyPreview=page.locator('#rally-preview-status');
      await rallyColumn.fill('6');await rallyRow.fill('8');await frame(page);
      assert.equal(await setRally.isEnabled(),true);
      await setRally.evaluate(button=>{for(let i=0;i<1000;i++)button.click();});await idle(page);
      state=await saved(page);assert.deepEqual(state.towers.find(t=>t.type==='barracks').rallyTarget,{x:5,y:7});assert.equal(state.coins,9250);

      const mapPicker=page.locator('#rally-map-pick'),pickerStatus=page.locator('#rally-map-pick-status');
      const mapDraft={x:6,y:6},draftValues=[String(mapDraft.x+1),String(mapDraft.y+1)];
      const readDraft=async()=>[await rallyColumn.inputValue(),await rallyRow.inputValue()];
      const assertPicker=async armed=>{
        assert.equal(await mapPicker.getAttribute('aria-pressed'),String(armed));
        assert.equal(await pickerStatus.isVisible(),armed);
      };
      const togglePicker=async()=>{await mapPicker.tap();await frame(page);};
      assert.equal(await mapPicker.count(),1,'the selected barracks can choose a rally draft on the battlefield');
      assert.equal(await pickerStatus.getAttribute('role'),'status');
      await togglePicker();await assertPicker(true);
      await tapBattlefieldTile(page,mapDraft);await assertPicker(true);
      assert.deepEqual(await readDraft(),draftValues);
      assert.equal(await rallyPreview.getAttribute('data-reachable'),'true');
      assert.deepEqual(await saved(page),state,'a battlefield pick only drafts a rally and preserves the checkpoint');

      await page.locator('#battlefield').focus();await page.keyboard.press('Escape');await frame(page);
      await assertPicker(false);assert.deepEqual(await readDraft(),draftValues);
      assert.equal((await stats(page)).selectedTower?.type,'barracks');
      await togglePicker();await assertPicker(true);
      await togglePicker();await assertPicker(false);assert.deepEqual(await readDraft(),draftValues);
      assert.deepEqual(await saved(page),state,'canceling either way leaves the confirmed rally in place');

      await togglePicker();await assertPicker(true);
      await page.locator('#battlefield').focus();
      const heldTile=await battlefieldTilePosition(page,{x:4,y:6});
      const touchClient=await context.newCDPSession(page);
      try{
        await touchClient.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[heldTile]});
        assert.equal((await stats(page)).pointer.activePointers,1,'the touch begins while the picker is armed');
        await page.keyboard.press('Space');await frame(page);
        await assertPicker(false);
        const pausedPicker=await stats(page);
        assert.equal(pausedPicker.paused,true);
        assert.equal(pausedPicker.pointer.activePointers,0,'pause cancels the held contact before it releases');
        await touchClient.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await touchClient.detach();}
      await frame(page);await idle(page);
      assert.equal((await stats(page)).pointer.activePointers,0);
      assert.deepEqual(await readDraft(),draftValues,'releasing a held touch after pause cannot edit the rally draft');
      const expectedPaused={...checkpointContents(state),session:{...state.session,paused:true}};
      assert.deepEqual(checkpointContents(await saved(page)),expectedPaused,'pausing during a pick persists only the pause');

      await page.locator('#pause-button').click();await frame(page);
      await togglePicker();await assertPicker(true);
      await page.locator('#menu-button').click();await frame(page);
      assert.equal(await page.locator('#menu').isVisible(),true);
      await assertPicker(false);
      await page.locator('#menu-close').click();await frame(page);await idle(page);
      assert.deepEqual(await readDraft(),draftValues);
      assert.deepEqual(checkpointContents(await saved(page)),expectedPaused,'opening and closing the menu preserves the battle and order');

      await page.locator('#pause-button').click();await frame(page);
      await togglePicker();await assertPicker(true);
      await setRally.click();await frame(page);await idle(page);await assertPicker(false);
      state=await saved(page);
      assert.deepEqual(state.towers.find(tower=>tower.type==='barracks').rallyTarget,mapDraft);
      assert.equal(state.coins,9250);

      await rallyColumn.fill('200');await rallyRow.fill('100');await frame(page);
      assert.equal(await rallyPreview.getAttribute('data-reachable'),'false');
      assert.match(await rallyPreview.textContent(),/Choose a rally point within (?:4|four) tiles of the Barracks\./);
      assert.equal(await setRally.isDisabled(),true);
      await setRally.evaluate(button=>button.click());await frame(page);await idle(page);
      assert.deepEqual(await saved(page),state,'an invalid rally order cannot replace the checkpoint');
      await rallyColumn.fill('6');await rallyRow.fill('8');await frame(page);
      await page.locator('#rally-clear').click();await idle(page);assert.equal((await saved(page)).towers.find(t=>t.type==='barracks').rallyTarget,null);
      await setRally.click();await idle(page);await frame(page);
      await page.locator('#battlefield').screenshot({path:path.join(output,'tactical-arena-active.png')});
      await page.locator('#start-button').click();await page.waitForTimeout(250);await page.locator('#pause-button').click();await idle(page);
      state=await saved(page);assert.equal(state.phase,'wave');assert.ok(state.elapsed>0);assert.equal(state.towers.find(t=>t.type==='relay').powered,true);
      const expected=state;
      await page.locator('#save-button').click();await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{const s=await(await import('./src/storage.js')).openSaveStore();try{return(await s.listSlots())[0].exists;}finally{await s.close();}});
      await page.locator('#menu-back').click();await page.getByRole('button',{name:'Main campaign',exact:true}).click();await idle(page);assert.equal((await stats(page)).level,1);
      await page.locator('#save-button').click();await page.locator('#menu').getByRole('button',{name:'Load',exact:true}).first().click();await page.getByRole('button',{name:'Confirm',exact:true}).click();
      await waitForAsync(page,async()=>{const s=(await import('./src/main.js')).getRuntimeStats();return s.level===21&&s.paused;});await idle(page);
      state=await saved(page);assert.equal(state.mission.id,expected.mission.id);assert.deepEqual(state.core,expected.core);assert.deepEqual(state.towers,expected.towers);
      assert.equal(state.towers.find(t=>t.type==='arc').targetPriority,'source');assert.deepEqual(state.towers.find(t=>t.type==='barracks').rallyTarget,{x:5,y:7});
      await page.locator('#pause-button').click();await selectAt(page,5,6);await page.locator('#pause-button').click();await frame(page);
      await page.screenshot({path:path.join(output,'tactical-defenses.png'),fullPage:true});
      return {newDefenses:['arc','medic','relay'],burstQueue:burst,priorityInputs:1000,rallyActivations:1000,priority:'source',rally:{x:5,y:7},manualSlot:1,restoredLevel:21,
        rallyMapDraftOnly:true,rallyMapEscapePreservedDraft:true,rallyMapTogglePreservedDraft:true,rallyMapHeldTouchCanceled:true,
        rallyMapPauseDisarmed:true,rallyMapMenuDisarmed:true,rallyMapConfirmDisarmed:true,rallyMapDraft:mapDraft};
    },{touch:true});

    await scenario('authentic 0.4 checkpoint keeps its original map, army and resources', async page => {
      const fixture=JSON.parse(await fs.readFile(path.join(root,'tests/fixtures/legacy-0.4.json'),'utf8'));
      const original=await page.evaluate(async fixture=>{
        const storage=await import('./src/storage.js'),state=storage.decodeState(fixture.snapshot),store=await storage.openSaveStore();
        try{await store.saveAuto(state);return state.soldiers;}finally{await store.close();}
      },fixture);
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      const actual=await page.evaluate(async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try{
          const state=await store.loadAuto(),bytes=new TextEncoder().encode(JSON.stringify(state.tiles));
          const digest=await crypto.subtle.digest('SHA-256',bytes);
          return {level:state.level,home:state.core,flood:{x:state.flood.x,y:state.flood.y,hp:state.flood.hp},coins:state.coins,elapsed:state.elapsed,towers:state.towers.length,soldiers:state.soldiers.length,original:state.soldiers.slice(0,5),charges:state.towers.find(t=>t.type==='foundry').charges,speed:state.session.speed,tileSha256:[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('')};
        }finally{await store.close();}
      });
      for(const key of ['level','home','flood','coins','elapsed','towers','charges','tileSha256'])assert.deepEqual(actual[key],fixture.expected[key],`legacy ${key} is preserved`);
      assert.equal(actual.soldiers,25);
      assert.deepEqual(actual.original,original);
      assert.equal(actual.speed,2);assert.equal((await stats(page)).paused,true);assert.match(await page.locator('#mission-region').textContent(),/Legacy mission layout/);
      const newHome=await page.evaluate(async()=>(await import('./src/campaign.js')).getMission(42).home);assert.notDeepEqual({x:actual.home.x,y:actual.home.y},newHome,'restoring does not regenerate a current regional map');
      await page.locator('#mission-briefing-button').click();assert.match(await page.locator('#menu-content').textContent(),/original terrain|preserved|original.*positions/);
      await page.screenshot({path:path.join(output,'legacy-checkpoint.png'),fullPage:true});
      return {provenance:fixture.provenance,restoredLevel:actual.level,home:actual.home,towers:actual.towers,soldiers:actual.soldiers,charges:actual.charges,tilesUnchanged:true,paused:true};
    });

    await fs.access(path.join(root,'release/site/src/campaign.js')).catch(()=>{throw new Error('Run npm run build before bundled offline acceptance.');});
    await scenario('bundled regional campaign and tactical metadata restore offline', async(page,context)=>{
      await page.evaluate(async()=>{
        const game=await import('./src/engine.js'),state=game.createLevel(31);state.coins=4242;
        const store=await(await import('./src/storage.js')).openSaveStore();try{await store.saveAuto(state);}finally{await store.close();}
      });
      await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
      await waitForAsync(page,async()=>{
        const registration=await navigator.serviceWorker.getRegistration();if(!registration?.active)return false;
        const urls=(await Promise.all((await caches.keys()).map(async key=>(await(await caches.open(key)).keys()).map(request=>request.url)))).flat();
        return urls.some(url=>url.endsWith('/src/campaign.js'))&&urls.some(url=>url.endsWith('/src/navigation.js'));
      });
      const expected=await saved(page);await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);
      const state=await saved(page);assert.equal(state.level,31);assert.equal(state.coins,4242);assert.equal(state.mission.id,expected.mission.id);assert.deepEqual(state.core,expected.core);assert.deepEqual(state.tiles,expected.tiles);assert.equal((await stats(page)).paused,true);
      await page.locator('#mission-briefing-button').click();await page.getByRole('heading',{name:'Mission briefing',exact:true}).waitFor();assert.ok((await page.locator('#menu-content').textContent()).includes(expected.mission.title));
      await page.screenshot({path:path.join(output,'offline-region.png'),fullPage:true});
      return {level:31,region:state.mission.regionName,filesCached:['campaign.js','navigation.js'],offlineReload:true,tiles:20000};
    },{offline:true,viewport:{width:390,height:844}});

    await scenario('downloaded browser build starts through its local launcher', async(page,context)=>{
      const site = path.join(root,'release','site');
      const index = await fs.readFile(path.join(site,'index.html'),'utf8');
      const { markup, deferredGuard } = await page.evaluate(index=>{
        const document = new DOMParser().parseFromString(index,'text/html');
        const scripts = [...document.scripts];
        const deferredGuard = scripts.some(script=>script.getAttribute('src')==='src/local-launch-help.js'&&script.defer);
        for(const script of scripts)script.remove();
        return {markup:document.documentElement.outerHTML,deferredGuard};
      },index);
      assert.equal(deferredGuard,true,'the packaged HTML references the deferred file launch guard');
      const guard = await fs.readFile(path.join(site,'src','local-launch-help.js'),'utf8');
      // Managed Chromium blocks file navigation before the document loads. Run
      // the shipped guard on its own markup with only the protocol simulated.
      const filePreview = await context.newPage();
      try {
        await filePreview.goto(`${origin}/fixture-seed.html`);
        await filePreview.setContent(markup);
        await filePreview.evaluate(guard=>new Function('location',guard)({protocol:'file:'}),guard);
        const help = filePreview.locator('#local-launch-help');
        assert.equal(await help.isVisible(),true);
        assert.match(await help.textContent(),/\bpython3 play\.py\b/);
        assert.match(await help.textContent(),/\bpy play\.py\b/);
        assert.equal(await filePreview.locator('#app').isHidden(),true);
        await noOverflow(filePreview);
      } finally { await filePreview.close(); }

      const launcher = spawn('python3',[path.join(root,'scripts','play.py'),'--directory',site,'--port','0','--no-browser'],{stdio:['ignore','pipe','pipe']});
      const closed = new Promise(resolve=>launcher.once('close',resolve));
      const lines = createInterface({input:launcher.stdout});
      let diagnostics = '';
      launcher.stderr.setEncoding('utf8').on('data',data=>{diagnostics=(diagnostics+data).slice(-2000);});
      try {
        const address = await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(new Error(`Local launcher did not report a URL. ${diagnostics}`)),15000);
          const finish=(callback,value)=>{clearTimeout(timeout);callback(value);};
          launcher.once('error',error=>finish(reject,error));
          launcher.once('close',code=>finish(reject,new Error(`Local launcher exited (${code}). ${diagnostics}`)));
          lines.once('line',line=>finish(resolve,line));
        });
        assert.match(address,/^http:\/\/localhost:[1-9]\d*\/$/);
        const response=await page.goto(address,{waitUntil:'networkidle'});
        assert.equal(response.status(),200);
        assert.equal(response.url(),address);
        const {ipAddress}=await response.serverAddr();
        assert.ok(['127.0.0.1','::1','[::1]'].includes(ipAddress),`Expected a loopback response, received ${ipAddress}.`);
        assert.equal(await page.locator('#local-launch-help').isHidden(),true);
        await page.getByRole('button',{name:'Main campaign',exact:true}).click();
        await page.locator('#start-button').click();
        await waitForAsync(page,async()=>{
          const state=(await import('./src/main.js')).getRuntimeStats();
          return state.phase==='wave'&&state.elapsed>=.1;
        });
        await page.locator('#pause-button').click();await frame(page);await idle(page);
        const checkpoint=await saved(page);
        assert.equal(checkpoint.level,1);assert.equal(checkpoint.phase,'wave');assert.ok(checkpoint.elapsed>=.1);
        await waitForAsync(page,async()=>!!navigator.serviceWorker.controller&&!!await caches.match(new URL('./src/main.js',location.href).href));

        launcher.kill();await closed;
        await context.setOffline(true);
        await page.reload({waitUntil:'domcontentloaded'});await frame(page);await idle(page);
        const restored=await saved(page);
        assert.equal((await stats(page)).paused,true);
        assert.equal(restored.level,checkpoint.level);assert.equal(restored.elapsed,checkpoint.elapsed);
        assert.equal(restored.phase,checkpoint.phase);assert.equal(restored.coins,checkpoint.coins);
        assert.deepEqual(restored.core,checkpoint.core);
        return {localFileProtocolSimulated:true,localFileLaunchHelp:true,localFileGameHidden:true,
          launcherStartsCampaign:true,launcherRestoresOffline:true,launcherUsesLocalhost:true};
      } finally {
        lines.close();launcher.kill();await closed;
      }
    },{offline:true,viewport:{width:390,height:844}});

    await scenario('startup recovery survives an interrupted offline cache',async(page,context)=>{
      const readCheckpointDigests = () => page.evaluate(async()=>{
        // Read the real records without importing any application script on the recovery page.
        const database=await new Promise((resolve,reject)=>{
          const open=indexedDB.open('slimewar-rebuild-v1');
          open.onupgradeneeded=()=>open.transaction.abort();
          open.onsuccess=()=>resolve(open.result);
          open.onerror=()=>reject(open.error);
        });
        try {
          const records=database.transaction('records','readonly').objectStore('records');
          const read=key=>new Promise((resolve,reject)=>{
            const request=records.get(key);
            request.onsuccess=()=>resolve(request.result?.value);
            request.onerror=()=>reject(request.error);
          });
          const [auto,manual]=await Promise.all([read('auto'),read('slot:0')]);
          if(!auto||!manual)throw new Error('The automatic checkpoint or manual slot is missing.');
          // The lifecycle checkpoint may advance the timestamp before navigation.
          const {checkpointAt,...state}=auto.snapshot.state;
          const digest=async value=>{
            const bytes=new TextEncoder().encode(JSON.stringify(value));
            const hash=await crypto.subtle.digest('SHA-256',bytes);
            return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
          };
          return {auto:await digest({...auto.snapshot,state}),manual:await digest(manual)};
        } finally { database.close(); }
      });
      const cachedAssets=['src/local-launch-help.js','src/engine.js'];
      const bootstrapUrl=new URL(cachedAssets[0],page.url()).href;
      const recovery=page.locator('#startup-recovery');
      const retry=recovery.getByRole('link',{name:'Retry startup',exact:true});
      assert.equal(await recovery.isHidden(),true,'normal startup hides recovery');

      await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      await page.locator('#start-button').click();await frame(page);await advanceScoutingFrames(page,3);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      const checkpoint=await saved(page);
      assert.equal(checkpoint.level,1);
      assert.equal(checkpoint.phase,'wave');
      assert.ok(checkpoint.elapsed>0,'defense was underway before startup was interrupted');
      assert.equal(checkpoint.session.paused,true);
      await page.locator('#save-button').click();
      await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try { return (await store.listSlots())[0].status==='saved'; } finally { await store.close(); }
      });
      await page.locator('#menu-close').click();await frame(page);await idle(page);
      const before=await readCheckpointDigests();
      await waitForAsync(page,async()=>!!navigator.serviceWorker.controller&&!!await caches.match(location.href));
      const deleted=await page.evaluate(async files=>{
        const stores=await Promise.all((await caches.keys()).map(key=>caches.open(key)));
        return Promise.all(files.map(async file=>{
          const url=new URL(file,location.href).href;
          const removed=await Promise.all(stores.map(cache=>cache.delete(url)));
          return removed.some(Boolean)&&!await caches.match(url);
        }));
      },cachedAssets);
      assert.deepEqual(deleted,[true,true],'the installed worker had both resources before the cache interruption');

      await context.setOffline(true);
      const failedRequests=[];
      page.on('requestfailed',request=>failedRequests.push(request.url()));
      const offlineResponse=await page.reload({waitUntil:'load'});
      assert.equal(offlineResponse.fromServiceWorker(),true,'the recovery markup loads from the installed worker');
      assert.ok(failedRequests.includes(bootstrapUrl),'Chromium could not load the removed bootstrap');
      assert.equal(await recovery.isVisible(),true,'the offline document exposes startup recovery even without the bootstrap');
      assert.match(await recovery.textContent(),/reconnect or restart the local launcher/i);
      assert.equal(await retry.isVisible(),true);
      assert.equal(await page.locator('#app').isHidden(),true,'unusable controls remain hidden');
      await noOverflow(page);
      assert.deepEqual(await readCheckpointDigests(),before,'startup recovery preserves the active battle and manual slot');

      await context.setOffline(false);
      const retryUrl=new URL(await retry.getAttribute('href'),page.url());
      assert.equal(retryUrl.origin,origin,'retry keeps the save origin');
      await Promise.all([page.waitForURL(retryUrl.href),retry.click()]);
      await page.locator('#pause-overlay').waitFor();await idle(page);
      assert.equal(await recovery.isHidden(),true);
      assert.equal((await stats(page)).paused,true);
      assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(checkpoint),'retry restores the full paused battle');
      assert.equal((await readCheckpointDigests()).manual,before.manual,'retry preserves the manual slot bytes');
      return {cachedBootstrapMissing:true,staticRecoveryVisible:true,offlineCheckpointPreserved:true,manualSlotPreserved:true,retryRestoresPausedBattle:true};
    },{offline:true,viewport:{width:390,height:844},controlledClock:true});

    await scenario('service worker restores a paused battle during transient server failures',async page=>{
      const fail = (url,status) => {
        const response = {status,requests:0};
        serverFixtures.set(url.pathname,response);
        return response;
      };
      const documentUrl = new URL(page.url());
      const engineUrl = new URL('./src/engine.js',documentUrl);
      const uncachedUrl = new URL('./uncached-server-error.txt',documentUrl);
      await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      await page.locator('#start-button').click();await frame(page);await advanceScoutingFrames(page,3);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      const checkpoint = await saved(page);
      assert.equal(checkpoint.level,1);
      assert.equal(checkpoint.phase,'wave');
      assert.ok(checkpoint.elapsed>0);
      assert.equal(checkpoint.session.paused,true);
      await page.locator('#save-button').click();
      await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try { return (await store.listSlots())[0].status==='saved'; } finally { await store.close(); }
      });
      await page.locator('#menu-close').click();await frame(page);await idle(page);
      const manual = await saved(page,0);
      assert.deepEqual(checkpointContents(manual),checkpointContents(checkpoint));

      const assertRestored = async()=>{
        await page.locator('#pause-overlay').waitFor();await idle(page);
        assert.equal((await stats(page)).paused,true);
        assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(checkpoint));
        assert.deepEqual(await saved(page,0),manual);
      };
      await waitForAsync(page,async()=>!!navigator.serviceWorker.controller&&
        !!await caches.match(location.href)&&!!await caches.match(new URL('./src/engine.js',location.href).href));
      assert.equal(await page.evaluate(url=>caches.match(url).then(Boolean),uncachedUrl.href),false);
      try {
        const documentFailure = fail(documentUrl,503);
        const documentResponse = await page.reload({waitUntil:'load'});
        assert.ok(documentFailure.requests>0,'the document server returned a real 503');
        assert.equal(documentResponse.fromServiceWorker(),true);
        assert.equal(documentResponse.status(),200,'the cached game document replaces a transient server failure');
        await assertRestored();
        serverFixtures.delete(documentUrl.pathname);

        const moduleFailure = fail(engineUrl,503);
        const [moduleResponse] = await Promise.all([
          page.waitForResponse(response=>response.url()===engineUrl.href),page.reload({waitUntil:'load'}),
        ]);
        assert.ok(moduleFailure.requests>0,'the module server returned a real 503');
        assert.equal(moduleResponse.fromServiceWorker(),true);
        assert.equal(moduleResponse.status(),200,'a cached module replaces a transient server failure');
        await assertRestored();

        const uncachedFailure = fail(uncachedUrl,503);
        assert.equal(await page.evaluate(url=>fetch(url).then(response=>response.status),uncachedUrl.href),503);
        assert.ok(uncachedFailure.requests>0,'the uncached response reached the server');

        const missingModule = fail(engineUrl,404);
        const [missingResponse] = await Promise.all([
          page.waitForResponse(response=>response.url()===engineUrl.href),page.reload({waitUntil:'load'}),
        ]);
        assert.ok(missingModule.requests>0,'the missing module reached the server');
        assert.equal(missingResponse.status(),404,'a missing file still returns 404 even when cached');
        await page.getByText('Slimewar could not start.',{exact:true}).waitFor();
        assert.equal(await page.getByRole('link',{name:'Retry startup',exact:true}).isVisible(),true);
        return {cachedDocumentOn503:true,cachedModuleOn503:true,pausedCheckpointsPreserved:true,uncached503Preserved:true,cachedModule404StillShowsRetry:true};
      } finally { serverFixtures.clear(); }
    },{offline:true,viewport:{width:390,height:844},controlledClock:true});

    await scenario('an incomplete hosted upload preserves the installed offline battle',async(page,context)=>{
      const bootstrapUrl=new URL('./src/local-launch-help.js',page.url());
      const missingUrl=new URL('./incomplete-release-main.js',bootstrapUrl);
      await waitForAsync(page,async()=>!!navigator.serviceWorker.controller&&
        !!await caches.match(new URL('./src/local-launch-help.js',location.href).href));
      const readCachedBootstrap = () => page.evaluate(async url=>(await caches.match(url))?.text(),bootstrapUrl.href);
      const installedBootstrap=await fs.readFile(path.join(root,'release/site/src/local-launch-help.js'),'utf8');
      assert.equal(await readCachedBootstrap(),installedBootstrap);
      const incompleteBootstrap=installedBootstrap.replace("import('./main.js')","import('./incomplete-release-main.js')");
      assert.notEqual(incompleteBootstrap,installedBootstrap,'the uploaded bootstrap references the missing module');

      await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      await page.locator('#start-button').click();await frame(page);await advanceScoutingFrames(page,3);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      const checkpoint=await saved(page);
      assert.equal(checkpoint.level,1);
      assert.equal(checkpoint.phase,'wave');
      assert.ok(checkpoint.elapsed>0);
      assert.equal(checkpoint.session.paused,true);
      await page.locator('#save-button').click();
      await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try { return (await store.listSlots())[0].status==='saved'; } finally { await store.close(); }
      });
      await page.locator('#menu-close').click();await frame(page);await idle(page);
      const manual=await saved(page,0);
      assert.deepEqual(checkpointContents(manual),checkpointContents(checkpoint));

      const uploaded={status:200,type:'text/javascript',body:incompleteBootstrap,requests:0};
      const missing={status:404,requests:0};
      serverFixtures.set(bootstrapUrl.pathname,uploaded);
      serverFixtures.set(missingUrl.pathname,missing);
      try {
        const [bootstrapResponse,missingResponse]=await Promise.all([
          page.waitForResponse(response=>response.url()===bootstrapUrl.href),
          page.waitForResponse(response=>response.url()===missingUrl.href),
          page.reload({waitUntil:'load'}),
        ]);
        assert.equal(bootstrapResponse.fromServiceWorker(),true);
        assert.equal(bootstrapResponse.status(),200);
        assert.equal(await bootstrapResponse.text(),incompleteBootstrap);
        assert.equal(missingResponse.status(),404);
        assert.ok(uploaded.requests>0&&missing.requests>0,'both rollout requests reached the real server');
        await page.getByText('Slimewar could not start.',{exact:true}).waitFor();
        assert.equal(await readCachedBootstrap(),installedBootstrap,'the incompatible HTTP 200 leaves the installed bootstrap intact');

        await context.setOffline(true);
        const offlineResponse=await page.reload({waitUntil:'load'});
        assert.equal(offlineResponse.fromServiceWorker(),true);
        assert.equal(offlineResponse.status(),200);
        await page.locator('#pause-overlay').waitFor();await idle(page);
        assert.equal((await stats(page)).paused,true);
        assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(checkpoint));
        assert.deepEqual(await saved(page,0),manual);
        assert.equal(await readCachedBootstrap(),installedBootstrap);
        return {partialUploadServed:true,missingDependencyReturned404:true,installedBootstrapPreserved:true,offlineBattleRestored:true,manualSlotPreserved:true};
      } finally { serverFixtures.clear(); }
    },{offline:true,viewport:{width:390,height:844},controlledClock:true});

    await scenario('service worker rejects an incomplete release and installs the complete update',async(page,context)=>{
      const site=path.join(root,'release','site');
      const releaseUrl=new URL('./',page.url());
      const assetUrl=name=>new URL(name,releaseUrl);
      const bootstrapPath='src/local-launch-help.js';
      const original=JSON.parse(await fs.readFile(path.join(site,'integrity.json'),'utf8'));
      const assets=new Map(await Promise.all(original.files.map(async ({path:name})=>[
        name,await fs.readFile(path.join(site,name)),
      ])));
      const worker=assets.get('sw.js').toString();
      const generation=worker.match(/^const CACHE='(slimewar-rebuild-(\d+))';/);
      assert.ok(generation,'the bundled worker declares its cache generation');
      const nextGeneration=`slimewar-rebuild-${Number(generation[2])+1}`;
      assets.set('sw.js',Buffer.from(worker.replace(generation[0],`const CACHE='${nextGeneration}';`)));
      const installedBootstrap=assets.get(bootstrapPath).toString();
      const updatedBootstrap=installedBootstrap+'\n// Complete release fixture.\n';
      const incompatibleBootstrap=updatedBootstrap.replace("import('./main.js')","import('./incomplete-worker-main.js')");
      assert.notEqual(incompatibleBootstrap,updatedBootstrap);
      assets.set(bootstrapPath,Buffer.from(updatedBootstrap));
      const files=Array.from(assets,([name,bytes])=>({path:name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}));
      const integrity=JSON.stringify({files,totalBytes:files.reduce((total,file)=>total+file.bytes,0)});
      const offerUpdate=bootstrap=>{
        const routes=new Map(assets);
        routes.set('./',assets.get('index.html'));
        routes.set('integrity.json',integrity);
        routes.set(bootstrapPath,bootstrap);
        for(const [name,body] of routes){
          const type=name==='./'?types['.html']:types[path.extname(name)];
          serverFixtures.set(assetUrl(name).pathname,{status:200,type,body,requests:0});
        }
        return name=>serverFixtures.get(assetUrl(name).pathname).requests;
      };
      const cachedBootstrap=cacheName=>page.evaluate(async ({url,cacheName})=>{
        const response=await caches.match(url,{cacheName});
        return response?.text();
      },{url:assetUrl(bootstrapPath).href,cacheName});
      const update=()=>page.evaluate(async()=>{
        const workers=navigator.serviceWorker;
        const registration=await workers.getRegistration();
        const previous=workers.controller;
        let candidate;
        const onUpdate=()=>{candidate=registration.installing;};
        registration.addEventListener('updatefound',onUpdate);
        try {
          await registration.update();
          const deadline=performance.now()+10000;
          while(performance.now()<deadline){
            if(candidate?.state==='redundant')return {state:'redundant',priorControls:workers.controller===previous};
            if(workers.controller!==previous&&workers.controller?.state==='activated')return {state:'activated',priorControls:false};
            await new Promise(resolve=>setTimeout(resolve,20));
          }
          throw new Error(`Update did not settle (candidate state: ${candidate?.state}).`);
        } finally { registration.removeEventListener('updatefound',onUpdate); }
      });

      await waitForAsync(page,()=>navigator.serviceWorker.controller?.state==='activated');
      const priorCache=(await page.evaluate(()=>caches.keys())).find(name=>name.endsWith(generation[1]));
      assert.ok(priorCache,'the original release cache is installed');
      assert.equal(await cachedBootstrap(priorCache),installedBootstrap);
      await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      await page.locator('#start-button').click();await frame(page);await advanceScoutingFrames(page,3);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      const checkpoint=await saved(page);
      assert.equal(checkpoint.level,1);
      assert.equal(checkpoint.phase,'wave');
      assert.ok(checkpoint.elapsed>0);
      assert.equal(checkpoint.session.paused,true);
      await page.locator('#save-button').click();
      await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try { return (await store.listSlots())[0].status==='saved'; } finally { await store.close(); }
      });
      await page.locator('#menu-close').click();await frame(page);await idle(page);
      const manual=await saved(page,0);
      assert.deepEqual(checkpointContents(manual),checkpointContents(checkpoint));
      const assertOfflineBattle=async()=>{
        await context.setOffline(true);
        const response=await page.reload({waitUntil:'load'});
        assert.equal(response.fromServiceWorker(),true);
        assert.equal(response.status(),200);
        await page.locator('#pause-overlay').waitFor();await idle(page);
        assert.equal((await stats(page)).paused,true);
        assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(checkpoint));
        assert.deepEqual(await saved(page,0),manual);
      };

      try {
        const mixedRequests=offerUpdate(incompatibleBootstrap);
        const rejected=await update();
        assert.ok(mixedRequests('sw.js')>0&&mixedRequests(bootstrapPath)>0,'the mixed HTTP 200 update reached the browser');
        assert.deepEqual(rejected,{state:'redundant',priorControls:true},'an incomplete release cannot take over offline play');
        assert.ok(mixedRequests('integrity.json')>0,'the update read the offered manifest');
        assert.equal(await cachedBootstrap(priorCache),installedBootstrap);
        await assertOfflineBattle();

        const completeRequests=offerUpdate(updatedBootstrap);
        await context.setOffline(false);
        assert.deepEqual(await update(),{state:'activated',priorControls:false},'the complete release takes control');
        for(const name of ['integrity.json','./',...assets.keys()]){
          assert.ok(completeRequests(name)>0,`the complete update fetched ${name}`);
        }
        const cachesAfter=await page.evaluate(()=>caches.keys());
        assert.ok(!cachesAfter.includes(priorCache),'the previous cache was retired after activation');
        const nextCache=cachesAfter.find(name=>name.endsWith(nextGeneration));
        assert.ok(nextCache,'the verified update cache is installed');
        assert.equal(await cachedBootstrap(nextCache),updatedBootstrap);
        await assertOfflineBattle();
        assert.equal(await cachedBootstrap(nextCache),updatedBootstrap);
        return {mixedUploadServed:true,mixedUpdateRejected:true,priorCachePreserved:true,priorOfflineBattleRestored:true,
          completeUpdateActivated:true,priorCacheRetired:true,updatedOfflineBattleRestored:true,manualSlotPreserved:true};
      } finally { serverFixtures.clear(); }
    },{offline:true,viewport:{width:390,height:844},controlledClock:true});

    await scenario('service worker verifies cache repairs against the installed release',async(page,context)=>{
      const site=path.join(root,'release','site');
      const releaseUrl=new URL('./',page.url());
      const bootstrapPath='src/local-launch-help.js';
      const bootstrapUrl=new URL(bootstrapPath,releaseUrl);
      const missingUrl=new URL('./gone.js',bootstrapUrl);
      const manifestUrl=new URL('integrity.json',releaseUrl);
      const installedBootstrap=await fs.readFile(path.join(site,bootstrapPath),'utf8');
      const incompatibleBootstrap=installedBootstrap.replace("import('./main.js')","import('./gone.js')");
      assert.notEqual(incompatibleBootstrap,installedBootstrap);
      assert.equal(Buffer.byteLength(incompatibleBootstrap),Buffer.byteLength(installedBootstrap),'equal-size corruption still needs a digest check');
      const offeredManifest=JSON.parse(await fs.readFile(path.join(site,'integrity.json'),'utf8'));
      const bootstrapRecord=offeredManifest.files.find(file=>file.path===bootstrapPath);
      assert.ok(bootstrapRecord);
      bootstrapRecord.sha256=createHash('sha256').update(incompatibleBootstrap).digest('hex');

      await waitForAsync(page,()=>navigator.serviceWorker.controller?.state==='activated');
      const readCachedBootstrap=()=>page.evaluate(async url=>(await caches.match(url))?.text(),bootstrapUrl.href);
      assert.equal(await readCachedBootstrap(),installedBootstrap);
      await page.getByRole('button',{name:'Main campaign',exact:true}).click();
      await page.locator('#start-button').click();await frame(page);await advanceScoutingFrames(page,3);
      await page.locator('#pause-button').click();await frame(page);await idle(page);
      const checkpoint=await saved(page);
      assert.equal(checkpoint.level,1);
      assert.equal(checkpoint.phase,'wave');
      assert.ok(checkpoint.elapsed>0);
      assert.equal(checkpoint.session.paused,true);
      await page.locator('#save-button').click();
      await page.locator('#menu').getByRole('button',{name:'Save',exact:true}).first().click();
      await waitForAsync(page,async()=>{
        const store=await(await import('./src/storage.js')).openSaveStore();
        try { return (await store.listSlots())[0].status==='saved'; } finally { await store.close(); }
      });
      await page.locator('#menu-close').click();await frame(page);await idle(page);
      const manual=await saved(page,0);
      assert.deepEqual(checkpointContents(manual),checkpointContents(checkpoint));

      const evicted=await page.evaluate(async url=>{
        let removed=false;
        for(const name of await caches.keys()){
          const cache=await caches.open(name);
          if(await cache.delete(url))removed=true;
        }
        return removed&&!(await caches.match(url));
      },bootstrapUrl.href);
      assert.equal(evicted,true,'the installed bootstrap was removed from CacheStorage');

      const incompatible={status:200,type:'text/javascript',body:incompatibleBootstrap,requests:0};
      const missing={status:404,requests:0};
      serverFixtures.set(bootstrapUrl.pathname,incompatible);
      serverFixtures.set(missingUrl.pathname,missing);
      serverFixtures.set(manifestUrl.pathname,{status:200,type:'application/json',body:JSON.stringify(offeredManifest),requests:0});
      try {
        const [bootstrapResponse,missingResponse]=await Promise.all([
          page.waitForResponse(response=>response.url()===bootstrapUrl.href),
          page.waitForResponse(response=>response.url()===missingUrl.href),
          page.reload({waitUntil:'load'}),
        ]);
        assert.equal(bootstrapResponse.fromServiceWorker(),true);
        assert.equal(bootstrapResponse.status(),200);
        assert.equal(await bootstrapResponse.text(),incompatibleBootstrap);
        assert.equal(missingResponse.status(),404);
        assert.ok(incompatible.requests>0&&missing.requests>0,'both incompatible responses came from the real server');
        await page.getByText('Slimewar could not start.',{exact:true}).waitFor();
        assert.equal(await readCachedBootstrap(),undefined,'the incompatible HTTP 200 cannot refill the installed cache');

        await context.setOffline(true);
        const failedRequests=[];
        page.on('requestfailed',request=>failedRequests.push(request.url()));
        const missingOffline=await page.reload({waitUntil:'load'});
        assert.equal(missingOffline.fromServiceWorker(),true);
        assert.equal(missingOffline.status(),200);
        await page.locator('#startup-recovery').waitFor();
        assert.ok(failedRequests.includes(bootstrapUrl.href),'offline startup still sees an empty cache entry');
        assert.equal(await readCachedBootstrap(),undefined);

        // Restore the deployment without clearing CacheStorage a second time.
        serverFixtures.clear();
        await context.setOffline(false);
        await page.reload({waitUntil:'load'});
        await page.locator('#pause-overlay').waitFor();await idle(page);
        await waitForAsync(page,async()=>!!await caches.match(new URL('./src/local-launch-help.js',location.href).href));
        assert.equal(await readCachedBootstrap(),installedBootstrap);

        await context.setOffline(true);
        const repairedOffline=await page.reload({waitUntil:'load'});
        assert.equal(repairedOffline.fromServiceWorker(),true);
        assert.equal(repairedOffline.status(),200);
        await page.locator('#pause-overlay').waitFor();await idle(page);
        assert.equal((await stats(page)).paused,true);
        assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(checkpoint));
        assert.deepEqual(await saved(page,0),manual);
        return {incompatibleBootstrapServed:true,missingDependencyReturned404:true,mismatchedRefillRejected:true,
          verifiedRefillRecovered:true,offlineBattleRestored:true,manualSlotPreserved:true};
      } finally { serverFixtures.clear(); }
    },{offline:true,viewport:{width:390,height:844},controlledClock:true});

    await scenario('service worker only stores and serves canonical offline inventory',async(page,context)=>{
      const releaseUrl=new URL('./',page.url());
      const outside=new URL('/other-app/note.txt',releaseUrl);
      const unlisted=new URL('extra-note.txt',releaseUrl);
      const query=new URL('styles.css?offline-check=1',releaseUrl);
      const alias=new URL('src/%65ngine.js',releaseUrl);
      const bypassed=[outside,unlisted,query,alias].map(url=>url.href);
      const canonical=new URL('water-lab.html',releaseUrl);
      const alternate=new URL('/other-app/water-lab.html',releaseUrl);
      const body=await fs.readFile(path.join(root,'release/site/water-lab.html'),'utf8');
      const responseFixture={status:200,body:'A normal network response from the test server.',requests:0};
      const matches=urls=>page.evaluate(async urls=>Promise.all(urls.map(async url=>!!await caches.match(url))),urls);
      const fetchInfo=url=>page.evaluate(async url=>{
        const response=await fetch(url);
        return {status:response.status,redirected:response.redirected,body:await response.text()};
      },url.href);

      await waitForAsync(page,()=>navigator.serviceWorker.controller?.state==='activated');
      serverFixtures.set(outside.pathname,{...responseFixture});
      serverFixtures.set(unlisted.pathname,{...responseFixture});
      try {
        for(const url of [outside,unlisted,query,alias]){
          const [response,info]=await Promise.all([page.waitForResponse(response=>response.url()===url.href),fetchInfo(url)]);
          assert.equal(response.fromServiceWorker(),false,`${url.pathname} goes to the network directly`);
          assert.equal(info.status,200);
          assert.equal(info.redirected,false);
        }
        assert.deepEqual(await matches(bypassed),[false,false,false,false]);
        assert.equal(await page.evaluate(async ({url,bypassed})=>{
          const cacheName=(await caches.keys())[0];
          const cache=await caches.open(cacheName);
          // Existing entries outside the inventory must not become offline responses.
          await Promise.all(bypassed.map(address=>cache.put(address,new Response('An older test cache entry.'))));
          return cache.delete(url);
        },{url:canonical.href,bypassed}),true);

        serverFixtures.set(canonical.pathname,{status:302,headers:{Location:alternate.pathname},requests:0});
        serverFixtures.set(alternate.pathname,{status:200,type:'text/html',body,requests:0});
        assert.deepEqual(await fetchInfo(canonical),{status:200,redirected:true,body});

        await context.setOffline(true);
        const failures=await page.evaluate(urls=>Promise.all(urls.map(url=>fetch(url).then(()=>false,()=>true))),
          [...bypassed,canonical.href]);
        assert.ok(failures.every(Boolean),'unlisted, noncanonical and redirected entries are never served offline');
        assert.equal((await fetchInfo(releaseUrl)).status,200,'the verified game document remains available');
        assert.deepEqual(await matches([canonical.href]),[false]);

        serverFixtures.clear();
        await context.setOffline(false);
        assert.deepEqual(await fetchInfo(canonical),{status:200,redirected:false,body});
        await waitForAsync(page,()=>caches.match(new URL('water-lab.html',location.href)).then(Boolean));
        await context.setOffline(true);
        assert.deepEqual(await fetchInfo(canonical),{status:200,redirected:false,body});
        return {unlistedAndNoncanonicalRequestsBypassed:bypassed.length,existingEntriesExcluded:true,
          redirectedRefillRejected:true,directVerifiedRefillRestored:true,offlineDocumentPreserved:true};
      } finally { serverFixtures.clear(); }
    },{offline:true,viewport:{width:390,height:844}});

    await scenario('service worker activation preserves other game scopes on the same origin',async(page,context)=>{
      const worker=await fs.readFile(path.join(root,'release/site/sw.js'),'utf8');
      const generation=worker.match(/^const CACHE='(slimewar-rebuild-(\d+))';/);
      assert.ok(generation);
      const baseGeneration=Number(generation[2]);
      const shared=`slimewar-rebuild-${baseGeneration-1}`;
      const oldRoot=`slimewar-rebuild-${baseGeneration-2}`;
      const oldPeer=`slimewar-rebuild-${baseGeneration-3}`;
      const scopePaths=['/bundled/','/','/bundled-peer/'];
      const markers=scopePaths.map(scope=>new URL(`${scope}integrity.json`,page.url()).href);
      const inventory=await fs.readFile(path.join(root,'release/site/integrity.json'),'utf8');
      // The root worker can control a sibling tab while its own worker installs.
      // Wait for that tab's exact script before inspecting or restarting caches.
      const controlled=tab=>waitForAsync(tab,()=>{
        const worker=navigator.serviceWorker.controller;
        return worker?.state==='activated'&&worker.scriptURL===new URL('./sw.js',location.href).href;
      });
      await controlled(page);
      await page.evaluate(async ({shared,oldRoot,oldPeer,markers,inventory})=>{
        const groups=[[shared,markers],[oldRoot,[markers[1]]],[oldPeer,[markers[2]]]];
        for(const [name,urls] of groups){
          const cache=await caches.open(name);
          for(const url of urls)await cache.put(url,new Response(inventory));
        }
      },{shared,oldRoot,oldPeer,markers,inventory});

      serveBundleAtRoot=true;
      try {
        const tabs=[page];
        for(const scope of scopePaths.slice(1)){
          const tab=await context.newPage();
          await tab.goto(new URL(scope,page.url()).href,{waitUntil:'networkidle'});
          await tab.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
          await controlled(tab);
          tabs.push(tab);
        }
        const snapshot=await page.evaluate(async ({markers,shared,generation})=>{
          const names=await caches.keys();
          const active=await Promise.all(markers.map(async url=>{
            for(const name of names.filter(name=>name.endsWith(generation))){
              if(await caches.match(url,{cacheName:name}))return name;
            }
            return null;
          }));
          const preserved=await Promise.all(markers.map(url=>caches.match(url,{cacheName:shared}).then(Boolean)));
          return {names,active,preserved};
        },{markers,shared,generation:generation[1]});
        assert.ok(snapshot.active.every(Boolean));
        assert.equal(new Set(snapshot.active).size,tabs.length,'each registration has its own cache');
        assert.equal(snapshot.active[1],generation[1],'the root keeps its existing cache naming');
        assert.deepEqual(snapshot.preserved,[true,true,true],'old shared install markers remain available');
        assert.ok(!snapshot.names.includes(oldRoot)&&!snapshot.names.includes(oldPeer),'each scope retires its own legacy cache');

        await context.setOffline(true);
        const workerSession=await context.newCDPSession(page);
        try {
          await workerSession.send('ServiceWorker.enable');
          await workerSession.send('ServiceWorker.stopAllWorkers');
        } finally { await workerSession.detach(); }
        for(const tab of tabs){
          const response=await tab.reload({waitUntil:'load'});
          assert.equal(response.status(),200);
          assert.equal(response.fromServiceWorker(),true);
          await tab.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
          await controlled(tab);
        }
        return {gameScopes:tabs.length,independentOfflineReloads:tabs.length,rootCacheNamePreserved:true,
          sharedLegacyCachePreserved:true,ownedLegacyCachesRetired:true,workersRestartedOffline:true};
      } finally { serveBundleAtRoot=false; }
    },{offline:true,viewport:{width:390,height:844}});

    await registerCacheRecovery({root,scenario,serverFixtures,frame,idle,saved,checkpointContents,advanceScoutingFrames});
    if(upgradesOnly)assert.ok(results.length>=5);
    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({browser:await browser.version(),results},null,2)+'\n');
  } finally { await browser?.close();await new Promise(resolve=>server.close(resolve)); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
