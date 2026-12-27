/** Flag scouting shares the inspection harness and uses ordinary battle controls. */
const assert = require('node:assert/strict');

module.exports = async function flagRecovery({ scenario, seed, stats, saved, battleDigest, frame, idle, pause, openZone, tapPoint }) {
  const small = { mobile: true, viewport: { width: 320, height: 568 } };
  await scenario('capture scouting and guided pulse stay usable across phone rotation', async page => {
    const { neutral } = await seed(page, { wave: true, contested: true, largeText: true });
    const before = await battleDigest(page);
    async function checkTarget(point, live = false) {
      await frame(page);
      const runtime = await stats(page);
      assert.deepEqual(runtime.cursor, point);
      assert.equal(runtime.paused, !live);
      // Measure before a Playwright action can scroll a hidden control into view.
      const layout = await page.evaluate(async ({ point, camera, live }) => {
        const { createCamera, worldToScreen } = await import('./src/camera.js');
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const map = bounds('#battlefield'), resume = bounds('#resume-button');
        const local = worldToScreen({ ...createCamera(200, 100), ...camera, viewportWidth: map.width, viewportHeight: map.height },
          { x: point.x + .5, y: point.y + .5 });
        const hit = (x, y) => document.elementFromPoint(x, y)?.id;
        return {
          bar: bounds('.battle-bar').bottom, top: map.top, height: map.height,
          x: map.left + local.x, y: map.top + local.y,
          target: hit(map.left + local.x, map.top + local.y),
          guidance: bounds(live ? '#pulse-preview-status' : '#scout-guidance').bottom,
          resume: hit(resume.left + resume.width / 2, resume.top + resume.height / 2),
          bottom: resume.bottom, screen: innerHeight,
        };
      }, { point, camera: runtime.camera, live });
      assert.ok(layout.top >= layout.bar - 1 && layout.height >= 56 && layout.target === 'battlefield'
        && layout.guidance > 0 && layout.guidance <= layout.screen
        && (live || (layout.resume === 'resume-button' && layout.bottom <= layout.screen)), JSON.stringify(layout));
      return layout;
    }
    const landscape = { width: 568, height: 320 };
    const flood = { x: neutral.x - 1, y: neutral.y };
    const cells = await openZone(page, /Contested/);
    await cells.nth(3).tap();
    await checkTarget(flood);
    await page.setViewportSize(landscape);
    await checkTarget(flood);
    await openZone(page, /Contested/);
    await page.locator('#flag-pulse').tap();
    await checkTarget(neutral);
    await page.setViewportSize(small.viewport);
    await checkTarget(neutral);
    assert.equal(await battleDigest(page), before);
    await page.locator('#resume-button').tap();
    await checkTarget(neutral, true);
    await page.setViewportSize(landscape);
    const target = await checkTarget(neutral, true);
    await page.touchscreen.tap(target.x, target.y);
    await frame(page);
    await pause(page);
    assert.ok((await saved(page)).purgeCooldown > 0);
    return { rotatedCapture: true, rotatedPulse: true, liveCast: true };
  }, small);

  await scenario('flag pulse requires a live on-flag tap and ignores off-target input', async page => {
    const { neutral, core } = await seed(page, {
      wave: true, contested: true, largeText: true, highContrast: true,
    });
    const before = await battleDigest(page);
    const help = page.getByRole('button', { name: 'Mission help' });
    await page.locator('#battlefield').scrollIntoViewIfNeeded();
    const bounds = await help.boundingBox();
    assert.ok(bounds.width >= 48 && bounds.height >= 48);
    await help.tap();
    await page.locator('#capture-zone-status').filter({ hasText: 'Contested' }).waitFor();
    assert.equal((await stats(page)).paused, true);
    await page.locator('#menu-close').tap();
    assert.equal(await help.evaluate(button => document.activeElement === button), true);
    await help.press('Enter');
    await page.locator('#capture-zone-status').filter({ hasText: 'Contested' }).waitFor();
    assert.equal(await battleDigest(page), before, 'mission help preserves the battle and reserve');
    const aim = page.locator('#flag-pulse');
    assert.equal(await aim.getAttribute('aria-describedby'), 'flag-guidance');
    assert.ok(await page.locator('#menu').evaluate(m => m.scrollWidth <= m.clientWidth + 1));
    await aim.tap();
    await frame(page);
    const pulse = page.locator('#pulse-button');
    assert.equal(await pulse.getAttribute('aria-pressed'), 'true');
    assert.deepEqual((await stats(page)).cursor, neutral);
    await tapPoint(page, neutral);
    await idle(page);
    assert.equal(await battleDigest(page), before, 'paused tap must not cast');
    await pulse.tap();
    await frame(page);
    assert.equal(await pulse.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#scout-target').isVisible(), false);
    await openZone(page, /Contested/);
    await aim.tap();
    await page.locator('#resume-button').tap();
    await tapPoint(page, { x: neutral.x - 1, y: neutral.y });
    await page.locator('#focus-home').tap();
    await frame(page);
    await page.locator('#battlefield').press('Enter');
    await pause(page);
    assert.equal((await saved(page)).purgeCooldown, 0);
    assert.deepEqual((await stats(page)).cursor, { x: core.x, y: core.y });
    await pause(page, false);
    await page.locator('#focus-objective').tap();
    await frame(page);
    await tapPoint(page, neutral);
    await pause(page);
    const after = await saved(page);
    assert.ok(after.purgeCooldown > 0 && after.purgeCooldown <= 25);
    assert.equal(after.tiles[neutral.y * after.width + neutral.x - 1].slime, 0);
    assert.equal(after.towers.length, 0);
    await openZone(page, /Unoccupied/);
    assert.equal(await aim.count(), 0);
    assert.equal(await page.locator('#flag-cannon').count(), 1);
    return { pausedTapBlocked: true, cancelClearsPreview: true, offTargetRejected: true, liveCast: true };
  }, small);

  await scenario('the flag briefing forecasts a partial pulse and reports the remaining contest', async page => {
    const { neutral } = await seed(page, { wave: true, contested: true, armoredFlag: true });
    const before = await battleDigest(page);
    await openZone(page, /Contested/);
    assert.match(await page.locator('#flag-guidance').textContent(), /clear 1 of 2 Flood tiles/);
    assert.equal(await battleDigest(page), before);
    await page.locator('#flag-pulse').tap();
    await page.locator('#resume-button').tap();
    await tapPoint(page, neutral);
    await pause(page);
    const state = await saved(page);
    assert.equal(state.tiles[neutral.y * state.width + neutral.x].slime, 1);
    assert.equal(state.tiles[neutral.y * state.width + neutral.x - 1].slime, 0);
    assert.equal(state.objective.holdTime, 0);
    assert.match(await page.locator('#objective-value').textContent(), /Contested/);
    assert.match(await page.locator('#notification').textContent(), /Flood still contests the flag/);
    return { pulseCleared: 1, floodTilesRemaining: 1, holdTime: 0 };
  }, small);

  await scenario('flag briefing rechecks cooldown, price and disconnected replay controls', async page => {
    const aim = page.locator('#flag-pulse');
    await seed(page, { contested: true });
    await openZone(page, /Contested/);
    assert.equal(await aim.count(), 0);
    assert.equal(await page.locator('#briefing-resume').count(), 0, 'the briefing cannot start a wave');
    assert.match(await page.locator('#flag-guidance').textContent(), /Start defending/);
    await seed(page, { mode: 'replay', wave: true, contested: true, cooldown: .1 });
    await openZone(page, /Contested/);
    assert.equal(await aim.count(), 0);
    assert.match(await page.locator('#flag-guidance').textContent(), /1 active second\./);
    await seed(page, { mode: 'replay', wave: true, sourceFlag: true, cooldown: 8 });
    await openZone(page, /Contested/);
    assert.equal(await aim.count(), 0);
    const sourceAdvice = await page.locator('#flag-guidance').textContent();
    assert.match(sourceAdvice, /source resists Nature’s pulse/);
    assert.doesNotMatch(sourceAdvice, /recharges/);
    await seed(page, { mode: 'replay', wave: true, contested: true });
    await openZone(page, /Contested/);
    const old = await aim.elementHandle();
    const oldResume = await page.locator('#briefing-resume').elementHandle();
    const before = await battleDigest(page);
    await page.locator('#menu-close').click();
    await oldResume.evaluate(button => button.click());
    assert.equal((await stats(page)).paused, true, 'a detached resume command stays inactive');
    await openZone(page, /Contested/);
    await old.evaluate(b => b.click());
    assert.ok(await page.locator('#menu').isVisible());
    assert.equal(await page.locator('#pulse-button').getAttribute('aria-pressed'), 'false');
    await aim.press('Enter');
    await page.locator('#battlefield').press('Enter');
    assert.equal(await battleDigest(page), before);
    await page.locator('#resume-button').press('Enter');
    await page.keyboard.press('Enter');
    await pause(page);
    assert.ok((await saved(page)).purgeCooldown > 0);
    await seed(page, { coins: 69 });
    await openZone(page, /Unoccupied/);
    assert.match(await page.locator('#flag-guidance').textContent(), /1 more resource\b/);
    await page.locator('#flag-cannon').press('Enter');
    assert.match(await page.locator('#scout-guidance').textContent(), /1 more resource\b/);
    await page.locator('#resume-button').press('Enter');
    await page.keyboard.press('Enter');
    await pause(page);
    const poor = await saved(page);
    assert.equal(poor.coins, 69);
    assert.equal(poor.towers.length, 0);
    return { cooldown: true, staleAimRejected: true, keyboardCast: true, shortfall: 1 };
  });

  await scenario('a scouted flag site respects draft confirmation and spends once', async page => {
    await seed(page, { coins: 70, planBuild: true });
    await openZone(page, /Unoccupied/);
    await page.locator('#flag-cannon').tap();
    await frame(page);
    const { cursor, paused } = await stats(page);
    assert.ok(paused && cursor);
    assert.match(await page.locator('#scout-guidance').textContent(), /Confirm the draft/);
    await tapPoint(page, cursor);
    assert.equal((await stats(page)).planning.proposal, null);
    await page.locator('#resume-button').tap();
    await tapPoint(page, cursor);
    await idle(page);
    assert.deepEqual((await stats(page)).planning.proposal, { type: 'bolt', ...cursor });
    assert.equal((await saved(page)).coins, 70);
    await page.locator('#view-orders').tap();
    await page.locator('#build-plan-confirm').tap();
    await idle(page);
    const built = await saved(page);
    assert.equal(built.coins, 0);
    assert.deepEqual(built.towers.map(({ type, x, y }) => ({ type, x, y })), [{ type: 'bolt', ...cursor }]);
    assert.equal(await page.locator('#objective-value').innerText(), '0 / 30 seconds · Ready');
    await openZone(page, /Ready/);
    assert.equal(await page.locator('#flag-pulse').count(), 0);
    return { draftHonored: true, liveOrderCost: 70, towers: 1 };
  }, small);
};
