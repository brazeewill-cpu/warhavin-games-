/** Reachability checks for the battle bar. Use screen coordinates so Playwright
 * cannot scroll an offscreen control into place before tapping it. */
const assert = require('node:assert/strict');

const sizes = [
  [280,640],[300,568],[319,568],[320,480],[320,640],[350,740],[351,740],[360,740],
  [375,812],[390,844],[412,915],[500,680],[501,690],[568,320],[640,360],[677,380],
  [690,390],[691,390],[700,390],[701,376],[720,360],[768,1024],[781,390],[844,390],
  [960,540],[961,540],[1024,768],[1041,880],[1199,740],[1201,848],[1280,760],
  [1366,768],[1440,900],
];
const mobile = {mobile:true,viewport:{width:390,height:844}};

async function layout(page) {
  return page.evaluate(() => {
    const header = document.querySelector('.topbar');
    const bar = header.getBoundingClientRect();
    const map = document.querySelector('#battlefield').getBoundingClientRect();
    const objective = document.querySelector('#objective-value');
    const meter = document.querySelector('#objective-progress');
    const row = objective.closest('.objective').getBoundingClientRect();
    const label = objective.getBoundingClientRect();
    const track = meter.getBoundingClientRect();
    const readable = label.top>=bar.bottom && label.bottom<=innerHeight && label.left>=0 &&
      label.right<=innerWidth && label.height<=parseFloat(getComputedStyle(objective).lineHeight)+1 &&
      document.elementFromPoint(label.x+label.width/2,label.y+label.height/2)===objective &&
      track.width>0 && track.height>0 && track.bottom<=row.bottom+1;
    const buttons = {};
    for (const button of header.querySelectorAll('button')) {
      const {left,top,width,height} = button.getBoundingClientRect();
      const x = left + width/2, y = top + height/2;
      if (width<48 || height<48 || button.scrollWidth>button.clientWidth+1 ||
          left<0 || left+width>innerWidth+1 || !button.contains(document.elementFromPoint(x,y))) {
        throw Error(button.id+' is clipped or unreachable at '+innerWidth+' × '+innerHeight);
      }
      buttons[button.id] = {x,y};
    }
    for (const label of header.querySelectorAll('.metric small,.metric strong')) {
      if (label.scrollWidth>label.clientWidth+1 ||
          label.offsetHeight>parseFloat(getComputedStyle(label).lineHeight)+1) {
        throw Error(label.textContent+' does not fit at '+innerWidth+' × '+innerHeight);
      }
    }
    const help = document.querySelector('#objective-help');
    const target = help.getBoundingClientRect();
    const helpFits = target.width>=48 && target.height>=48 &&
      target.left>=0 && target.right<=innerWidth+1 &&
      help.contains(document.elementFromPoint(target.x+target.width/2,target.y+target.height/2));
    return {buttons,scrollY,focus:document.activeElement.id,helpFits,
      readable,objective:objective.textContent,progress:meter.value,
      objectiveBounds:[label.x,label.y,label.width,label.height], objectiveLineHeight:getComputedStyle(objective).lineHeight,
      objectiveReceiver:document.elementFromPoint(label.x+label.width/2,label.y+label.height/2)?.id,
      mapFits:map.top>=row.bottom && map.bottom<=innerHeight+1,
      overflow:document.documentElement.scrollWidth>innerWidth+1};
  });
}

module.exports = async function battleNavigation({scenario,frame,seed,stats,idle,jump,battleDigest,menu}) {
  async function tap(page,id) {
    const {buttons}=await layout(page);
    const {x,y}=buttons[id];
    await page.touchscreen.tap(x,y);
    await frame(page);
  }

  await scenario('Map and Orders keep a live battle reachable through pause, resume and rotation',async page=>{
    await page.getByRole('button',{name:'Main campaign',exact:true}).tap();
    await frame(page);await idle(page);
    await tap(page,'view-orders');
    assert.equal((await layout(page)).focus,'defenses-tab');
    const card=page.locator('.tower-card[data-type="frost"]');
    await card.tap();await frame(page);
    await tap(page,'view-map');
    assert.equal(await card.getAttribute('aria-pressed'),'true');
    assert.equal((await stats(page)).resources,100);
    await page.locator('#start-button').tap();await frame(page);
    for(const [width,height] of [[390,844],[844,390],[568,320],[320,640]]){
      await page.setViewportSize({width,height});await frame(page);
      await tap(page,'view-map');
      const before=await layout(page);
      assert.equal(before.focus,'battlefield');
      assert.ok(before.mapFits);
      await tap(page,'pause-button');
      const paused=await stats(page);
      assert.ok(paused.paused);
      assert.equal(await page.locator('#notification.visible').count(),0);
      const during=await layout(page);
      assert.equal(during.scrollY,before.scrollY);
      assert.deepEqual(during.buttons,before.buttons);
      await tap(page,'view-orders');
      assert.equal((await layout(page)).focus,'defenses-tab');
      await page.locator('#view-map').press('Enter');await frame(page);
      assert.equal((await layout(page)).focus,'battlefield');
      assert.equal((await stats(page)).elapsed,paused.elapsed);
      assert.equal((await stats(page)).resources,paused.resources);
      await page.locator('#pause-button').press('Space');await frame(page);
      assert.equal((await stats(page)).paused,false);
      assert.equal((await layout(page)).scrollY,before.scrollY);
    }
    await tap(page,'save-button');
    await page.locator('.save-list article').last().waitFor();
    assert.equal(await page.locator('.save-list article').count(),10);
    assert.equal((await stats(page)).paused,true);
    return {rotations:3,stablePause:true,savedSelection:true,visibleSaveSlots:10};
  },mobile);

  await scenario('the battle bar fits high contrast, large text and a twelve digit reserve without horizontal scrolling',async page=>{
    const bank=999_999_999_999;
    for(const large of [false,true]){
      await seed(page,{coins:bank,largeText:large,highContrast:large});
      assert.equal(await page.locator('body.high-contrast.large-text').count(),Number(large));
      assert.equal(await page.locator('#resources-value').textContent(),bank.toLocaleString());
      for(const [width,height] of sizes){
        await page.setViewportSize({width,height});await frame(page);
        await page.locator('#view-map').evaluate(button=>button.click());
        await frame(page);
        const view=await layout(page);
        assert.equal(Object.keys(view.buttons).length,5);
        assert.ok(view.readable,'objective fits at '+width+' × '+height+' '+JSON.stringify(view));
        assert.ok(view.helpFits,'mission help is reachable at '+width+' × '+height);
        assert.ok(view.mapFits&&!view.overflow,'map fits at '+width+' × '+height);
      }
    }
    return {layoutChecks:2*sizes.length,objectiveChecks:2*sizes.length,minimumTarget:48,highContrastAndLargeText:true};
  },mobile);

  await scenario('flag time and control stay visible across pause, zoom, rotation and reload',async page=>{
    await seed(page,{level:83,wave:true,friendly:true,largeText:true,highContrast:true});
    await tap(page,'view-map');
    const before=await layout(page);
    assert.ok(before.readable && before.mapFits);
    assert.equal(before.objective,'0 / 440 seconds · Ready');
    assert.equal(before.progress,0);
    await tap(page,'pause-button');
    await page.waitForFunction(()=>/^[1-9]\d* \/ 440 seconds · Holding$/.test(document.querySelector('#objective-value').textContent));
    await tap(page,'pause-button');await idle(page);
    const held=await layout(page), frozen=await battleDigest(page);
    assert.ok(held.progress>0 && held.progress<100 && held.readable);
    assert.equal(held.scrollY,before.scrollY);
    await page.locator('#battlefield').press('+');await frame(page);
    for(const [width,height] of [[568,320],[320,568],[844,390],[390,844]]){
      await page.setViewportSize({width,height});await frame(page);
      await page.locator('#view-map').press('Enter');await frame(page);
      const view=await layout(page);
      assert.equal(view.focus,'battlefield');
      assert.ok(view.readable && view.mapFits);
      assert.equal(view.objective,held.objective);
      assert.equal(view.progress,held.progress);
    }
    await page.reload({waitUntil:'networkidle'});await frame(page);await idle(page);
    await tap(page,'view-map');
    const restored=await layout(page);
    assert.ok(restored.readable && restored.mapFits && (await stats(page)).paused);
    assert.equal(restored.objective,held.objective);
    assert.equal(restored.progress,held.progress);
    assert.equal(await battleDigest(page),frozen);
    return {level:83,holdRequired:440,pausedHold:held.objective,rotations:4,restoredHold:true};
  },mobile);

  await scenario('the battle bar uses the live ring before a tick and resets between mission types',async page=>{
    for(const [config,expected] of [
      [{level:99,mode:'replay',contested:true},'0 / 520 seconds · Contested'],
      [{level:2},'1000 / 1,000 core HP'],
      [{custom:true},'Survived 0:00 / 2:00'],
      [{level:99},'0 / 520 seconds · Unoccupied'],
    ]){
      await seed(page,{...config,largeText:true,highContrast:true});
      const original=await battleDigest(page);
      await tap(page,'view-orders');
      const commands=await layout(page);
      assert.ok(commands.readable);
      assert.equal(commands.objective,expected);
      await tap(page,'view-map');
      const view=await layout(page);
      assert.ok(view.readable && view.mapFits);
      assert.equal(view.objective,expected);
      const flag = page.locator('#flag-icon');
      assert.equal(await flag.getAttribute('hidden') === null,config.level===99);
      // The decorative flag yields room for the label and Help at 280 px.
      assert.equal(await flag.isVisible(),false);
      assert.equal(await page.locator('#objective-help').isVisible(), !config.custom);
      assert.equal(await battleDigest(page),original);
    }
    return {modes:4,liveRing:true,ordersVisible:true};
  },{mobile:true,viewport:{width:280,height:568}});

  await scenario('opening landmarks fit after rotation while a manual pan and zoom stay in place',async page=>{
    const fixture=await seed(page);
    const before=await battleDigest(page);
    const points=[fixture.core,fixture.neutral,fixture.flood];
    for(const [width,height] of [[390,844],[568,320],[844,390],[320,640],[1280,760]]){
      await page.setViewportSize({width,height});await frame(page);
      await tap(page,'view-map');
      const {camera}=await stats(page);
      const bounds=await page.locator('#battlefield').boundingBox();
      for(const point of points){
        const x=(point.x-camera.x)*camera.zoom+bounds.width/2;
        const y=(point.y-camera.y)*camera.zoom+bounds.height/2;
        assert.ok(x>=-.001&&y>=-.001&&x+camera.zoom<=bounds.width+.001&&y+camera.zoom<=bounds.height+.001,
          'complete landmark tile at '+width+' × '+height);
      }
    }
    await jump(page,{x:100,y:50});
    await page.locator('#zoom-in').click();await frame(page);
    await page.locator('#pan-button').click();await tap(page,'view-map');
    const initial=(await stats(page)).camera;
    const box=await page.locator('#battlefield').boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+55,y+25);await page.mouse.up();await frame(page);
    const chosen=await stats(page);
    assert.notEqual(chosen.camera.x,initial.x);
    assert.ok(chosen.camera.zoom>28);
    await page.setViewportSize({width:390,height:844});await frame(page);
    await tap(page,'view-map');
    assert.deepEqual((await stats(page)).camera,chosen.camera);
    assert.equal(await battleDigest(page),before);
    return {landmarkTiles:15,manualViewPreserved:true,unchangedBattle:true};
  },mobile);

  await scenario('jumping between the map and supply review retains the draft and costs nothing',async page=>{
    await seed(page);await page.locator('#build-planning').check();
    await page.locator('.tower-card[data-type="barrier"]').tap();
    const point={x:20,y:20};
    await jump(page,point);await page.locator('#battlefield').press('Enter');
    await frame(page);await idle(page);
    const draft={type:'barrier',...point},before=await battleDigest(page);
    assert.deepEqual((await stats(page)).planning.proposal,draft);
    await page.locator('#review-draft-supply').tap();await frame(page);
    const forecast=await page.locator('#supply-draft-forecast').innerText();
    assert.ok(forecast);
    await tap(page,'view-map');
    await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    await page.locator('#view-orders').press('Space');await frame(page);
    assert.equal((await layout(page)).focus,'base-tab');
    assert.equal(await page.locator('#supply-draft-forecast').innerText(),forecast);
    await page.locator('#return-to-build-draft').tap();await frame(page);await idle(page);
    assert.deepEqual((await stats(page)).planning.proposal,draft);
    assert.equal(await battleDigest(page),before);
    return {reviewRetained:true,draftRetained:true,unchangedBattle:true};
  },mobile);

  await scenario('section jumps supersede queued tutorial and landmark focus without activating the map',async page=>{
    await menu(page,'Tutorial');await menu(page,'Start practice');await frame(page);await idle(page);
    await page.locator('#training-step').selectOption('build');await frame(page);
    const before=await battleDigest(page);
    for(const [kind,pending] of [['inspection','focus-source'],['training','training-focus']]){
      for(const [id,focus] of [['view-orders','defenses-tab'],['view-map','battlefield']]){
        const initial=await stats(page);
        await page.evaluate(({pending,id})=>{
          document.getElementById(pending).click();
          document.getElementById(id).click();
        },{pending,id});
        await frame(page);
        const after=await stats(page);
        assert.equal(after[kind].focusCanceled,initial[kind].focusCanceled+1);
        assert.equal(after[kind].focusFlushes,initial[kind].focusFlushes);
        assert.deepEqual(after.camera,initial.camera);
        assert.equal((await layout(page)).focus,focus);
      }
    }
    await idle(page);
    assert.equal(await battleDigest(page),before);
    return {queuedLandmarksCanceled:true,queuedLessonsCanceled:true,unchangedBattle:true};
  });
};
