import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { SNAPSHOT_KEY, validateSnapshot } from '../shared/snapshot.ts';
import { fixture } from '../shared/test-fixtures.ts';
import { SOURCES } from '../src/rates.ts';
import { manualCedearRatio } from '../server/cedear-ratio.ts';
import { BITCOIN_PRICE_URL } from '../server/sources.ts';

const calls = [];
let redirectHoldings = false;
const runtime = new Miniflare(convertV4MiniflareOptions({
  name: 'ibit-rates-refresh', modules: true,
  scriptPath: resolve('work/refresh-build/worker.js'),
  compatibilityDate: '2026-10-08', compatibilityFlags: ['nodejs_compat'],
  kvNamespaces: ['RATES_KV'],
  outboundService: async request => {
    calls.push(request.url);
    if (request.url === SOURCES.holdings) return redirectHoldings
      ? new Response(null, { status: 302, headers: { Location: 'https://untrusted.test/holdings' } })
      : new Response('Fund Holdings as of,"Oct 08, 2026"\nShares Outstanding,"100000"\nTicker,Name,Quantity\nBTC,BITCOIN,56\n\n"Legal notice, with ""quotes""\non multiple lines."');
    if (request.url === SOURCES.quotes) return Response.json(['IBIT', 'IBITD', 'IBITC'].map(symbol => ({ symbol, c: 50 })));
    if (request.url === BITCOIN_PRICE_URL) return Response.json({ data: { 1: { symbol: 'BTC', quotes: { USD: { price: 100000 } }, last_updated: Math.floor(Date.now() / 1000) } } });
    throw new Error(`Unexpected outbound request: ${request.url}`);
  },
}));
try {
  const kv = await runtime.getKVNamespace('RATES_KV');
  await kv.put(SNAPSHOT_KEY, JSON.stringify(fixture()));
  const worker = await runtime.getWorker();
  const result = await worker.scheduled({ cron: '*/15 * * * *' });
  assert.equal(result.outcome, 'ok', JSON.stringify(calls));
  assert.equal(calls.length, 3, 'Each provider is queried once, without retries.');
  assert.equal(new Set(calls).size, 3);
  const stored = validateSnapshot(await kv.get(SNAPSHOT_KEY, 'json'));
  assert.equal(stored.global.ibitUsd.price, '56');
  assert.equal(stored.ar.cedearRatio, manualCedearRatio().cedearRatio);
  redirectHoldings = true;
  calls.length = 0;
  const partial = await worker.scheduled({ cron: '*/15 * * * *' });
  assert.equal(partial.outcome, 'ok');
  assert.equal(calls.length, 3, 'Redirects must not be followed or retried.');
  assert.ok(calls.every(url => !url.includes('untrusted.test')));
  const retained = validateSnapshot(await kv.get(SNAPSHOT_KEY, 'json'));
  assert.equal(retained.ar.holdingsFetchedAt, stored.ar.holdingsFetchedAt);
  assert.equal(retained.global.holdingsFetchedAt, stored.global.holdingsFetchedAt);
  assert.deepEqual(retained.ar.refreshFailures, ['holdings']);
  assert.deepEqual(retained.global.refreshFailures, ['holdings']);
  assert.notEqual(retained.ar.cedearArs.fetchedAt, stored.ar.cedearArs.fetchedAt);
  console.log('Scheduled Worker runtime verified: multiline CSV, private event, three providers, manual ratio, KV writes, redirect rejection and independent source retention.');
} finally { await runtime.dispose(); }
