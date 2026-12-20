/** Browser regressions for a lost CacheStorage inventory. All data is isolated per case. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { waitForAsync } = require('./await-browser.cjs');

const sha256 = data => createHash('sha256').update(data).digest('hex');
const mobile = { offline: true, viewport: { width: 390, height: 844 } };

async function stopWorkers(context, page) {
  const session = await context.newCDPSession(page);
  try {
    await session.send('ServiceWorker.enable');
    await session.send('ServiceWorker.stopAllWorkers');
  } finally { await session.detach(); }
}

async function ready(page) {
  await waitForAsync(page, () => {
    const worker = navigator.serviceWorker.controller;
    return worker?.state === 'activated' && worker.scriptURL === new URL('sw.js', location.href).href;
  });
}

async function cacheName(page) {
  await ready(page);
  return page.evaluate(async () => {
    for (const name of await caches.keys()) {
      if (await caches.match(new URL('integrity.json', location.href), { cacheName: name })) return name;
    }
    throw Error('Missing installed inventory.');
  });
}

async function inventory(page, name) {
  return page.evaluate(async name => {
    if (!await caches.has(name)) return {};
    const cache = await caches.open(name);
    const entries = await Promise.all((await cache.keys()).map(async request => {
      const data = await (await cache.match(request)).arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
      return [request.url, Array.from(digest, value => value.toString(16).padStart(2, '0')).join('')];
    }));
    return Object.fromEntries(entries);
  }, name);
}

async function evict(page, name) {
  assert.ok(await page.evaluate(name => caches.delete(name), name));
  assert.deepEqual(await inventory(page, name), {});
}

async function waitForRepair(page) {
  await waitForAsync(page, async () => !!await caches.match(new URL('integrity.json', location.href)));
}

module.exports = async function registerCacheRecovery({
  root, scenario, serverFixtures, frame, idle, saved, checkpointContents, advanceScoutingFrames,
}) {
  const site = path.join(root, 'release/site');
  const manifest = await readFile(path.join(site, 'integrity.json'), 'utf8');
  const { files } = JSON.parse(manifest);

  await scenario('an online launch rebuilds a lost release and preserves both saves after a cold offline restart', async (page, context) => {
    const name = await cacheName(page);
    const original = await inventory(page, name);
    assert.equal(Object.keys(original).length, files.length + 2);
    await page.getByRole('button', {name:'Main campaign',exact:true}).click();
    await page.locator('#start-button').click();
    await frame(page);
    await advanceScoutingFrames(page, 3);
    await page.locator('#pause-button').click();
    await frame(page);
    await idle(page);
    await page.locator('#save-button').click();
    await page.locator('#menu').getByRole('button', {name:'Save', exact:true}).first().click();
    await waitForAsync(page, async () => {
      const store = await (await import('./src/storage.js')).openSaveStore();
      try { return (await store.listSlots())[0].status === 'saved'; } finally { await store.close(); }
    });
    await page.locator('#menu-close').click();
    await frame(page);
    await idle(page);
    const checkpoint = await saved(page), manual = await saved(page, 0);
    assert.ok(checkpoint.session.paused && checkpoint.elapsed > 0);
    assert.deepEqual(checkpointContents(manual), checkpointContents(checkpoint));

    await evict(page, name);
    await stopWorkers(context, page);
    const online = await page.reload({waitUntil:'load'});
    assert.ok(online.fromServiceWorker());
    await page.locator('#pause-overlay').waitFor();
    await waitForRepair(page);
    assert.deepEqual(await inventory(page, name), original);
    await context.setOffline(true);
    await stopWorkers(context, page);
    const offline = await page.reload({waitUntil:'load'});
    assert.ok(offline.fromServiceWorker() && offline.status() === 200);
    await page.locator('#pause-overlay').waitFor();
    await idle(page);
    assert.deepEqual(checkpointContents(await saved(page)), checkpointContents(checkpoint));
    assert.deepEqual(await saved(page, 0), manual);
    return {exactUrlsAndHashes:Object.keys(original).length, pausedOffline:true, automaticAndManualPreserved:true};
  }, {...mobile, controlledClock:true});

  await scenario('a missing inventory rejects changed manifests and damaged assets until a matching retry', async (page, context) => {
    const name = await cacheName(page), original = await inventory(page, name);
    const url = file => new URL(file, page.url()).pathname;
    const alternate = JSON.parse(manifest);
    const sample = alternate.files.find(file => file.path === 'water-lab.html');
    const damaged = Buffer.alloc(sample.bytes, 0x20);
    sample.sha256 = sha256(damaged);
    const offered = {status:200, type:'application/json', body:JSON.stringify(alternate), requests:0};
    const badFile = {status:200, type:'text/html', body:damaged, requests:0};
    await evict(page, name);
    await stopWorkers(context, page);
    serverFixtures.set(url('integrity.json'), offered);
    serverFixtures.set(url('water-lab.html'), badFile);
    try {
      await page.reload({waitUntil:'networkidle'});
      assert.ok(offered.requests > 0);
      assert.equal(badFile.requests, 0, 'reject a replacement inventory before fetching its files');
      assert.deepEqual(await inventory(page, name), {});
      serverFixtures.delete(url('integrity.json'));
      await page.reload({waitUntil:'networkidle'});
      assert.ok(badFile.requests > 0);
      assert.deepEqual(await inventory(page, name), {}, 'reject same-size corruption before publishing anything');
      serverFixtures.clear();
      await page.reload({waitUntil:'load'});
      await waitForRepair(page);
      assert.deepEqual(await inventory(page, name), original);
      return {replacementRejected:true, corruptFileRejected:true, matchingRetryRepaired:true};
    } finally { serverFixtures.clear(); }
  }, mobile);

  await scenario('overlapping launches share one repair and preserve a sibling installation', async (page, context) => {
    const name = await cacheName(page), original = await inventory(page, name);
    const peer = await context.newPage();
    await peer.goto(new URL('/bundled-peer/', page.url()).href, {waitUntil:'networkidle'});
    const peerName = await cacheName(peer), before = await inventory(peer, peerName);
    assert.notEqual(name, peerName);
    // Exercise the warm path with a live peer. The first case covers cold recovery.
    await evict(page, name);
    const gate = Promise.withResolvers();
    const offered = {status:200, type:'application/json', body:manifest, requests:0, wait:gate.promise};
    serverFixtures.set(new URL('integrity.json', page.url()).pathname, offered);
    try {
      await page.reload({waitUntil:'load'});
      await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
      const second = await context.newPage();
      await second.goto(new URL('index.html', page.url()).href, {waitUntil:'load'});
      await second.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
      assert.deepEqual(await inventory(page, name), {}, 'gameplay is available before the cache repair');
      gate.resolve();
      await waitForRepair(page);
      assert.equal(offered.requests, 1);
      assert.deepEqual(await inventory(page, name), original);
      assert.deepEqual(await inventory(peer, peerName), before);
      await context.setOffline(true);
      await stopWorkers(context, page);
      for (const tab of [page, second, peer]) {
        assert.equal((await tab.reload({waitUntil:'load'})).status(), 200);
        await tab.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
      }
      return {manifestRequests:offered.requests, independentScopes:2, offlineTabs:3};
    } finally { gate.resolve(); serverFixtures.clear(); }
  }, mobile);

  await scenario('a failed inventory write preserves surviving files and can be retried', async (page, context) => {
    const name = await cacheName(page), original = await inventory(page, name);
    const marker = new URL('integrity.json', page.url()).href;
    const worker = context.serviceWorkers().find(w => w.url() === new URL('sw.js', page.url()).href);
    assert.ok(worker);
    assert.ok(await page.evaluate(async ({name, marker}) => (await caches.open(name)).delete(marker), {name, marker}));
    const partial = {...original};
    delete partial[marker];
    // Isolated browser context only. Refuse the commit after all assets have been verified.
    await worker.evaluate(marker => {
      const put = Cache.prototype.put;
      Cache.prototype.put = function(request, response) {
        if ((request.url || request) === marker) {
          Cache.prototype.put = put;
          self.rejectedMarker = true;
          return Promise.reject(new DOMException('Test storage limit', 'QuotaExceededError'));
        }
        return put.call(this, request, response);
      };
    }, marker);
    await page.reload({waitUntil:'networkidle'});
    assert.ok(await worker.evaluate(() => self.rejectedMarker));
    assert.deepEqual(await inventory(page, name), partial);
    await page.reload({waitUntil:'load'});
    await waitForRepair(page);
    assert.deepEqual(await inventory(page, name), original);
    return {survivingEntries:Object.keys(partial).length, quotaRejected:true, retryVerified:true};
  }, mobile);

  await scenario('a cold restart without local verification refuses to trust the offered inventory', async (page, context) => {
    const name = await cacheName(page);
    await evict(page, name);
    await stopWorkers(context, page);
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase('slimewar-offline-v1');
      request.onsuccess = () => resolve();
      request.onblocked = request.onerror = () => reject(Error('Offline metadata was left open.'));
    }));
    const offered = {status:200, type:'application/json', body:manifest, requests:0};
    serverFixtures.set(new URL('integrity.json', page.url()).pathname, offered);
    try {
      const online = await page.reload({waitUntil:'networkidle'});
      assert.equal(online.status(), 200);
      await page.getByRole('button',{name:'Main campaign',exact:true}).waitFor();
      assert.equal(offered.requests, 0);
      assert.deepEqual(await inventory(page, name), {});
      return {onlinePlayAvailable:true, unverifiableRepairSkipped:true};
    } finally { serverFixtures.clear(); }
  }, mobile);
};
