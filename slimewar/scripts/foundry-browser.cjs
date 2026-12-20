/** Touch acceptance through the expansion suite's real checkpoint store. */
const assert=require('node:assert/strict');

module.exports=async function registerFoundryScenario({
  scenario,seedBriefing,frame,idle,jump,tapBattlefieldTile,advanceMixedFrames,stats,saved,
  assertNear,assertOrdinaryPause,checkpointContents,
}){
  await scenario('Foundry quotes track natural income and spend once after manual restore',async page=>{
    const foundry={x:5,y:3},ward={x:3,y:2},framePattern=[14,19,17];
    const buildFoundry=async coins=>{
      await seedBriefing(page,{level:1,seed:4,coins});
      await page.locator('#resume-button').tap();await frame(page);
      await page.locator('.tower-card[data-type="foundry"]').tap();
      await jump(page,foundry.x,foundry.y);await tapBattlefieldTile(page,foundry);await idle(page);
    };
    await buildFoundry(180);
    const opening=await saved(page);
    assert.equal(opening.coins,0);assert.equal(opening.towers.length,1);
    assert.deepEqual(opening.towers.map(({type,x,y,spent,charges})=>({type,x,y,spent,charges})),[
      {type:'foundry',...foundry,spent:180,charges:0},
    ]);

    await page.locator('#start-button').tap();await frame(page);
    // Split the final 17 ms frame to observe a one-point shortfall first.
    await advanceMixedFrames(page,29,framePattern);
    await advanceMixedFrames(page,1,[7]);
    const selectFoundry=async()=>{
      await jump(page,foundry.x,foundry.y);await tapBattlefieldTile(page,foundry);
      assert.equal((await stats(page)).selectedTower?.id,opening.towers[0].id);
    };
    await selectFoundry();
    const one=page.locator('#craft-one'),ten=page.locator('#craft-ten'),deploy=page.locator('#deploy-button');
    const oneQuote=page.locator('#craft-one-quote'),tenQuote=page.locator('#craft-ten-quote');
    const bank=page.locator('#resources-value');
    const shortBalance=(await stats(page)).resources;
    assertNear(shortBalance,49,'raw balance from active resource nodes');
    assert.equal(await bank.textContent(),'49');
    assert.equal(await one.isDisabled(),true,'Craft 1 cannot spend a genuinely short balance');
    assert.equal(await ten.isDisabled(),true);
    assert.equal(await deploy.isDisabled(),true);
    assert.equal(await one.getAttribute('aria-describedby'),'craft-one-quote');
    assert.equal(await ten.getAttribute('aria-describedby'),'craft-ten-quote');
    const shortfall=await oneQuote.textContent(),batchShortfall=await tenQuote.textContent();
    assert.equal(shortfall,'Need 1 more resource.');
    assert.equal(batchShortfall,'Need 451 more resources.');

    await advanceMixedFrames(page,1,[10]);
    await page.locator('#pause-button').tap();await frame(page);await idle(page);
    const earned=await saved(page);
    assertNear(earned.elapsed,.5,'active time when 50 resources have been earned');
    assertNear(earned.coins,50,'raw bank at the craft threshold');
    assert.ok(earned.coins<50,'the raw earned bank is just below the whole-price threshold');
    assert.equal(await bank.textContent(),'50');
    assert.equal(await one.isDisabled(),true,'an affordable craft is still blocked while paused');
    assert.equal(await ten.isDisabled(),true);

    const slot=page.locator('#menu [data-slot-index="0"]');
    await page.locator('#save-button').tap();
    await slot.getByRole('button',{name:'Save',exact:true}).tap();
    await slot.getByRole('button',{name:'Load',exact:true}).waitFor();await idle(page);
    const manual=await saved(page,0);
    assert.deepEqual(checkpointContents(manual),checkpointContents(earned));
    const encoding=await page.evaluate(async()=>{
      const store=await(await import('./src/storage.js')).openSaveStore();
      try{return (await store.loadSlotSnapshot(0)).encoding;}
      finally{await store.close();}
    });
    assert.equal(encoding,'tile-runs-v1');
    await page.locator('#menu-close').tap();await frame(page);
    await page.locator('#resume-button').tap();await frame(page);
    await advanceMixedFrames(page,1,[40]);
    await page.locator('#pause-button').tap();await frame(page);await idle(page);
    assertNear((await saved(page)).coins,54,'the live run advances past the manual slot before load');

    await page.locator('#save-button').tap();
    await slot.getByRole('button',{name:'Load',exact:true}).tap();
    await page.getByRole('heading',{name:'Load slot 1?',exact:true}).waitFor();
    await page.getByRole('button',{name:'Confirm',exact:true}).tap();
    await page.locator('#menu').waitFor({state:'hidden'});await frame(page);await idle(page);
    await assertOrdinaryPause(page);
    assert.deepEqual(checkpointContents(await saved(page)),checkpointContents(manual));
    assert.equal((await stats(page)).resources,earned.coins);

    await page.locator('#resume-button').tap();await frame(page);
    await selectFoundry();
    const bankLabel=await bank.textContent(),restoredBatchShortfall=await tenQuote.textContent();
    assert.equal(bankLabel,'50');
    assert.equal(await one.isEnabled(),true);
    assert.equal(await oneQuote.textContent(),'');
    assert.equal(await ten.isDisabled(),true);
    assert.equal(restoredBatchShortfall,'Need 450 more resources.');

    const craftAttempts=100;
    await one.tap();
    assert.equal(await one.isDisabled(),true,'Craft 1 disables before another frame runs');
    await one.evaluate((button,repeats)=>{for(let index=0;index<repeats;index++)button.click();},craftAttempts-1);
    await frame(page);await idle(page);
    const crafted=await saved(page);
    assert.equal(crafted.coins,0);assert.equal(crafted.elapsed,earned.elapsed);
    assert.equal(crafted.towers.length,1);assert.equal(crafted.towers[0].charges,1);
    assert.equal(await bank.textContent(),'0');
    assert.equal(await one.isDisabled(),true);
    assert.equal(await ten.isDisabled(),true);
    assert.equal(await oneQuote.textContent(),'Need 50 more resources.');
    assert.equal(await tenQuote.textContent(),'Need 500 more resources.');
    assert.equal(await deploy.isEnabled(),true);
    const craftNotice=await page.locator('#notification').textContent();
    assert.equal(craftNotice,'One charge stored.');

    await deploy.tap();await frame(page);
    await jump(page,ward.x,ward.y);await tapBattlefieldTile(page,ward);await idle(page);
    const deployed=await saved(page);
    assert.equal(deployed.coins,0);assert.equal(deployed.towers[0].charges,0);
    assert.equal(deployed.towers.length,2);
    const {type,x,y,hp,maxHp,spent}=deployed.towers[1];
    assert.deepEqual({type,x,y,hp,maxHp,spent},{type:'ward',...ward,hp:500,maxHp:500,spent:50});
    assert.equal(await deploy.isDisabled(),true);
    assert.deepEqual(await saved(page,0),manual,'crafting and deployment preserve the manual slot');

    // With more than 500 points remaining, capacity alone must stop the ten-charge purchase.
    await buildFoundry(5730);await selectFoundry();
    for(let batch=0;batch<9;batch++)await ten.tap();
    for(let charge=0;charge<9;charge++)await one.tap();
    await frame(page);await idle(page);
    const nearFull=await saved(page);
    assert.equal(nearFull.coins,600);assert.equal(nearFull.towers[0].charges,99);
    assert.equal(await ten.isDisabled(),true);
    const capacityQuote=await tenQuote.textContent();
    assert.equal(capacityQuote,'Only 1 charge space left.');
    assert.equal(await one.isEnabled(),true);
    await one.tap();await frame(page);await idle(page);
    const full=await saved(page);
    assert.equal(full.coins,550);assert.equal(full.towers[0].charges,100);
    assert.equal(await ten.isDisabled(),true);assert.equal(await one.isDisabled(),true);
    assert.equal(await oneQuote.textContent(),'Storage is full.');
    assert.equal(await tenQuote.textContent(),'Storage is full.');

    return{
      level:1,manualSlot:1,manualSlotUnchanged:true,restoredCheckpointExact:true,encoding,
      shortfall,batchShortfall,restoredBatchShortfall,rawCoinsBefore:earned.coins,bankLabel,
      pausedCraftBlocked:true,craftAttempts,craftNotice,acceptedCharges:crafted.towers[0].charges,craftCost:spent,
      savedCoins:deployed.coins,deployedWardHp:hp,capacityQuote,fullCharges:full.towers[0].charges,
      balanceAtCapacity:full.coins,
    };
  },{viewport:{width:390,height:844},touch:true,controlledClock:true});
};
