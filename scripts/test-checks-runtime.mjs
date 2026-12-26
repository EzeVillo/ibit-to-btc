import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fixture } from '../shared/test-fixtures.ts';

const calls = [];
let ageMinutes = 0;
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
      if (data.ibitUsd) data.ibitUsd = { ...data.ibitUsd, fetchedAt, quotedAt: fetchedAt };
      return Response.json(data);
    },
  },
  outboundService: request => {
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
  assert.deepEqual(await run('15 22 * * MON-FRI'),
    ['PUT check-cedear-ratio.yml/enable', 'POST check-cedear-ratio.yml/dispatches', 'PUT check-rates.yml/enable']);
  console.log('Check Worker runtime verified: gateway binding, two failed cycles, and both schedules.');
} finally { await runtime.dispose(); }
