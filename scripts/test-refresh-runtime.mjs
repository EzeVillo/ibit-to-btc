import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { SNAPSHOT_KEY, validateSnapshot } from '../shared/snapshot.ts';
import { fixture } from '../shared/test-fixtures.ts';
import { SOURCES } from '../src/rates.ts';

const calls = [];
let redirectHoldings = false;
const runtime = new Miniflare(convertV4MiniflareOptions({
  name: 'ibit-rates-refresh', modules: true,
  scriptPath: resolve('work/refresh-build/worker.js'),
  compatibilityDate: '2026-10-08', compatibilityFlags: ['nodejs_compat'],
  bindings: { FINNHUB_API_KEY: 'runtime-test-key' },
  kvNamespaces: ['RATES_KV'],
  outboundService: async request => {
    calls.push(request.url);
    if (request.url === SOURCES.holdings) return redirectHoldings
      ? new Response(null, { status: 302, headers: { Location: 'https://untrusted.test/holdings' } })
      : new Response('Fund Holdings as of,"Oct 08, 2026"\nShares Outstanding,"100000"\nTicker,Name,Quantity\nBTC,BITCOIN,56');
    if (request.url === SOURCES.cedear) return new Response('<tr><td>ISHARES BITCOIN TRUST</td><td></td><td>10:1</td><td></td><td></td><td>IBIT</td><td>IBIT</td></tr>');
    if (request.url === SOURCES.quotes) return Response.json(['IBIT', 'IBITD', 'IBITC'].map(symbol => ({ symbol, c: 50 })));
    if (request.url === 'https://finnhub.io/api/v1/quote?symbol=IBIT') {
      assert.equal(request.headers.get('x-finnhub-token'), 'runtime-test-key');
      return Response.json({ c: 50, t: Math.floor(Date.now() / 1000) });
    }
    throw new Error(`Unexpected outbound request: ${request.url}`);
  },
}));
try {
  const kv = await runtime.getKVNamespace('RATES_KV');
  await kv.put(SNAPSHOT_KEY, JSON.stringify(fixture()));
  const worker = await runtime.getWorker();
  const result = await worker.scheduled({ cron: '*/15 * * * *' });
  assert.equal(result.outcome, 'ok', JSON.stringify(calls));
  assert.equal(calls.length, 4, 'Each provider is queried once, without retries.');
  assert.equal(new Set(calls).size, 4);
  const stored = validateSnapshot(await kv.get(SNAPSHOT_KEY, 'json'));
  assert.equal(stored.global.ibitUsd.price, '50');
  assert.equal(stored.ar.cedearRatio, '10:1');
  assert.ok(!JSON.stringify(stored).includes('runtime-test-key'));
  redirectHoldings = true;
  calls.length = 0;
  const failed = await worker.scheduled({ cron: '*/15 * * * *' });
  assert.equal(failed.outcome, 'exception');
  assert.equal(calls.length, 4, 'Redirects must not be followed or retried.');
  assert.ok(calls.every(url => !url.includes('untrusted.test')));
  assert.deepEqual(await kv.get(SNAPSHOT_KEY, 'json'), stored, 'A failed cycle must retain the snapshot.');
  console.log('Scheduled Worker runtime verified: private event, four simulated providers, KV writes, redirect rejection and snapshot retention.');
} finally { await runtime.dispose(); }
