/** Await the resolved predicate value; never mistake an async Promise for success. */
const { performance } = require('node:perf_hooks');

async function waitForAsync(page, predicate, { timeout = 15000, interval = 20 } = {}) {
  if (typeof predicate !== 'function' || !Number.isFinite(timeout) || timeout <= 0
      || !Number.isFinite(interval) || interval < 0) throw new TypeError('Invalid browser polling options.');
  const deadline = performance.now() + timeout;
  while (true) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) throw new Error('Timed out waiting for the browser condition.');
    let timer;
    try {
      const result = await Promise.race([
        page.evaluate(predicate),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out waiting for the browser condition.')), remaining); }),
      ]);
      if (result) return result;
    } finally { clearTimeout(timer); }
    const delay = Math.min(interval, Math.max(0, deadline - performance.now()));
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}
module.exports = { waitForAsync };
