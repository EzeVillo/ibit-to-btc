import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fixture } from '../shared/test-fixtures.ts';

const calls = [];
let ageMinutes = 0;
let publishedPrice = 100_000;
let ibitPrice = '28';
const runtime = new Miniflare(convertV4MiniflareOptions({
  name: 'ibit-checks', modules: true,
  scriptPath: resolve('work/checks-build/worker.js'),
  compatibilityDate: '2026-10-08',
  bindings: { GITHUB_ACTIONS_TOKEN: 'test-token' },
  serviceBindings: {
    GATEWAY: request => {
      const fetchedAt = new Date(Date.now() - ageMinutes * 60_000).toISOString();
      const data = { ...fixture()[new URL(request.url).searchParams.get('market')], fetchedAt };
      for (const key of ['cedearArs', 'cedearUsd', 'cedearUsdCcl']) if (data[key]) data[key] = { ...data[key], fetchedAt };
      if (data.ibitUsd) data.ibitUsd = { ...data.ibitUsd, price: ibitPrice, fetchedAt, quotedAt: fetchedAt };
      return Response.json(data);
    },
  },
  outboundService: request => {
    if (request.url === 'https://ibit.ezevillo.com/title-price.json') return Response.json({ price: publishedPrice });
    calls.push(`${request.method} ${request.url.split('/workflows/')[1]}`);
    return new Response(null, { status: 204 });
  },
}));
try {
  const worker = await runtime.getWorker();
  const run = async (cron, age = 0) => {
    calls.length = 0; ageMinutes = age;
    assert.equal((await worker.scheduled({ cron })).outcome, 'ok');
    return [...calls];
  };
  const rates = '5,20,35,50 * * * *';
  assert.deepEqual(await run(rates, 5), []);
  assert.deepEqual(await run(rates, 20), [], 'A single failed cycle is tolerated.');
  assert.deepEqual(await run(rates, 35), ['PUT check-rates.yml/enable', 'POST check-rates.yml/dispatches']);
  const daily = ['PUT check-cedear-ratio.yml/enable', 'POST check-cedear-ratio.yml/dispatches', 'PUT check-rates.yml/enable'];
  assert.deepEqual(await run('15 22 * * MON-FRI'), daily);
  ibitPrice = '67.2';
  assert.deepEqual(await run('15 22 * * MON-FRI'), [...daily, 'POST deploy-cloudflare.yml/dispatches'], 'Bitcoin at USD 120,000 moves the title.');
  publishedPrice = 150_000;
  assert.deepEqual(await run('15 22 * * MON-FRI'), daily, 'A title already updated is not published again.');
  ibitPrice = '28';
  assert.deepEqual(await run('15 22 * * MON-FRI'), [...daily, 'POST deploy-cloudflare.yml/dispatches'], 'Bitcoin back at USD 50,000 moves the title back.');
  console.log('Check Worker runtime verified: gateway binding, two failed cycles, both schedules, and the title update.');
} finally { await runtime.dispose(); }
