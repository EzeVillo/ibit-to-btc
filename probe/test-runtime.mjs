import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const calls = [];
let down = false;
const runtime = new Miniflare(convertV4MiniflareOptions({
  name: 'ibit-byma-probe', modules: true, scriptPath: resolve('work/probe-build/worker.js'), compatibilityDate: '2026-10-08',
  durableObjects: { PROBE: { className: 'Probe', useSQLite: true } },
  outboundService: request => {
    const path = new URL(request.url).pathname;
    calls.push(`${request.method} ${path.split('/').at(-1)}`);
    if (path.endsWith('market-time')) return Response.json({ isWorkingDay: true });
    if (path.endsWith('market-open')) return down ? new Response('blocked', { status: 403 }) : Response.json(false);
    return Response.json([{ symbol: 'IBIT', v: 0, q_op: 7, c: 4755 }, { symbol: 'AAPL', v: 3, q_op: 1, c: 1 }]);
  },
}));
try {
  const read = async (query = '') => (await runtime.dispatchFetch(`http://probe/${query}`)).json();
  assert.deepEqual((await read()).answers, [], 'The first read only starts the recording.');
  await wait(1500);
  const first = await read();
  assert.deepEqual([...calls].sort(), ['GET arg_cedears', 'GET market-open', 'POST market-time'], 'Another read does not repeat the requests.');
  const body = source => first.answers.find(answer => answer.source === source).body;
  assert.equal(body('market-time'), '{"isWorkingDay":true}');
  assert.equal(body('market-open'), 'false');
  assert.deepEqual(JSON.parse(body('quotes')), { total: 2, withVolume: 1, withOperations: 2, ibit: [{ symbol: 'IBIT', v: 0, q_op: 7, c: 4755 }] });
  const delay = Date.parse(first.nextSampleAt) - Date.now();
  assert.ok(delay > -1000 && delay <= 5 * 60_000 && Date.parse(first.nextSampleAt) % (5 * 60_000) === 0, 'The next sample is scheduled.');

  const namespace = await runtime.getDurableObjectNamespace('PROBE');
  const stub = namespace.get(namespace.idFromName('probe'));
  down = true;
  await stub.sample(Date.now());
  const second = (await read()).answers;
  assert.deepEqual(second.map(({ source, samples }) => [source, samples]).sort(), [['market-open', 1], ['market-open', 1], ['market-time', 2], ['quotes', 2]], 'Equal answers share a record.');
  assert.equal(second.at(-1).body, 'ERROR HTTP 403: blocked', 'A failure is recorded and does not stop the rest.');
  assert.deepEqual((await read('?since=2999-01-01T00:00:00Z')).answers, []);
  assert.equal((await runtime.dispatchFetch('http://probe/?since=x')).status, 400);
  assert.equal((await runtime.dispatchFetch('http://probe/', { method: 'POST' })).status, 404);
  console.log('Probe runtime verified: start, schedule, changes, failures, and filter.');
} finally { await runtime.dispose(); }
