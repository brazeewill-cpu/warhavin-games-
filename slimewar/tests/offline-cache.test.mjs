/** Run the real worker with in-memory requests, a scoped cache and unavailable
 * IndexedDB. Browser tests cover the persistent digest, restarts and multi-tab use. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const script = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const scope = 'https://test.invalid/game/';
const marker = scope + 'integrity.json';

function fixture() {
  const source = new Map([
    ['index.html', 'welcome'], ['styles.css', 'body{}'], ['manifest.webmanifest', '{}'],
    ['sw.js', script], ['src/local-launch-help.js', 'boot'], ['src/main.js', 'play'],
  ]);
  const files = Array.from(source, ([path, body]) => ({
    path, bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex'),
  }));
  const remote = new Map(Array.from(source, ([file, body]) => [scope + file, body]));
  remote.set(scope, source.get('index.html'));
  remote.set(marker, JSON.stringify({files, totalBytes: files.reduce((n, file) => n + file.bytes, 0)}));
  const entries = new Map(), reads = [], writes = [];
  const storage = {
    async keys() { return []; },
    async has() { return entries.size > 0; },
    async match(request) {
      const body = entries.get(request.url || request);
      return body === undefined ? undefined : new Response(body);
    },
    async open() { return this; },
    async put(url, response) {
      if (storage.full && url === marker) throw Error('Out of space');
      writes.push(url);
      entries.set(url, await response.text());
    },
    async delete() { entries.clear(); },
  };
  function start() {
    const handlers = {};
    const self = {
      registration: {scope}, clients: {claim() {}}, skipWaiting() {},
      addEventListener(type, handler) { handlers[type] = handler; },
    };
    vm.runInNewContext(script, {
      self, URL, TextDecoder, crypto, setTimeout, clearTimeout, caches: storage,
      indexedDB: {open() { throw Error('Storage denied'); }},
      async fetch(request) {
        const url = request.url || request;
        reads.push(url);
        if (!remote.has(url)) throw Error('Offline');
        return new Response(remote.get(url));
      },
    }, {filename:'sw.js'});
    return async (type, request) => {
      const pending = [];
      let response;
      handlers[type]({request, waitUntil: work => pending.push(work), respondWith: result => { response = result; }});
      // Browsers consume the response while waitUntil work runs. A tee's
      // cancellation can depend on the other stream being drained.
      const text = response && Promise.resolve(response).then(item => item.text());
      const [body] = await Promise.all([text, ...pending]);
      return body;
    };
  }
  return {remote, storage, entries, reads, writes, start};
}

const document = {url: scope, method:'GET', mode:'navigate'};

test('when IndexedDB is unavailable a verified install and warm repair still save the marker last', async () => {
  const {start, entries, remote, writes} = fixture();
  const dispatch = start();
  await dispatch('install');
  await dispatch('activate');
  assert.deepEqual(entries, remote);
  assert.equal(writes.at(-1), marker);
  entries.clear();
  writes.length = 0;
  assert.equal(await dispatch('fetch', document), 'welcome');
  assert.deepEqual(entries, remote);
  assert.equal(writes.at(-1), marker);
  remote.clear();
  assert.equal(await start()('fetch', document), 'welcome');
});

test('unverified inventories, query variants and subresource requests cannot bootstrap a lost cache', async () => {
  const {start, entries, reads} = fixture();
  const dispatch = start();
  await dispatch('install');
  entries.clear();
  reads.length = 0;
  for (const request of [{url:scope+'?x'}, {method:'POST'}, {url:scope+'../other/'}, {url:scope+'src/%63ode.js'}]) {
    assert.equal(await dispatch('fetch', {...document, ...request}), undefined);
  }
  assert.deepEqual(reads, []);
  await dispatch('fetch', {...document, mode:'same-origin'});
  await start()('fetch', document);
  assert.deepEqual(reads, [scope, scope]);
  assert.equal(entries.size, 0);
});

test('inventory loss never authorizes a different manifest or a damaged asset with the same size', async () => {
  const {start, remote, entries, writes} = fixture();
  const dispatch = start();
  await dispatch('install');
  entries.clear();
  writes.length = 0;
  const original = remote.get(marker);
  remote.set(marker, original + ' ');
  await dispatch('fetch', document);
  assert.deepEqual(writes, []);
  remote.set(marker, original);
  remote.set(scope+'src/main.js', 'lost');
  await dispatch('fetch', document);
  assert.deepEqual(writes, []);
  remote.set(scope+'src/main.js', 'play');
  await dispatch('fetch', document);
  assert.deepEqual(entries, remote);
});

test('a storage failure discards only a new partial install and leaves existing files available for a retry', async () => {
  const {start, storage, entries, remote} = fixture();
  const dispatch = start();
  storage.full = true;
  await assert.rejects(dispatch('install'), /Out of space/);
  assert.equal(entries.size, 0);
  storage.full = false;
  await dispatch('install');
  entries.delete(marker);
  const remaining = new Map(entries);
  storage.full = true;
  await dispatch('fetch', document);
  assert.deepEqual(entries, remaining);
  storage.full = false;
  await dispatch('fetch', document);
  assert.deepEqual(entries, remote);
});
