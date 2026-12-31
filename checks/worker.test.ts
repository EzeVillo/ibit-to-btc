import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Fetcher, ScheduledController } from '@cloudflare/workers-types';
import { RATES_TITLES } from '../shared/rates-health.ts';
import { fixture } from '../shared/test-fixtures.ts';
import worker from './worker.ts';

/** Read from the configuration, so these tests fail if the Worker expects a different schedule. */
const RATES_CRON = /"(5,[^"]+)"/.exec(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'))![1];
const WORKFLOWS = 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows';
const OPEN_ISSUES = 'https://api.github.com/repos/EzeVillo/ibit-to-btc/issues?state=open&per_page=100&creator=github-actions%5Bbot%5D';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Cloudflare ratio check starter', () => {
  let ibit = '28'; // Bitcoin at USD 50000.
  /** Only GitHub requests are recorded. */
  function setup(...statuses: number[]) {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: statuses.shift() ?? 204 }));
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => url === 'https://ibit.ezevillo.com/title-price.json' ? Response.json({ price: 100_000 }) : fetch(url, init));
    return fetch;
  }
  const GATEWAY = { fetch: async () => {
    const { global } = fixture();
    return Response.json({ ...global, ibitUsd: { ...global!.ibitUsd!, price: ibit } });
  } } as unknown as Fetcher;
  const run = (GITHUB_ACTIONS_TOKEN?: string) => worker.scheduled({} as ScheduledController, { GITHUB_ACTIONS_TOKEN, GATEWAY });

  it('enables the workflow before starting it on main, and keeps the rates check enabled', async () => {
    const fetch = setup();
    await run('test-token');
    expect(fetch.mock.calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ['PUT', 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows/check-cedear-ratio.yml/enable', undefined],
      ['POST', 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows/check-cedear-ratio.yml/dispatches', '{"ref":"main"}'],
      ['PUT', `${WORKFLOWS}/check-rates.yml/enable`, undefined],
    ]);
    expect(fetch.mock.calls.every(([, init]) => (init.headers as Record<string, string>).Authorization === 'Bearer test-token')).toBe(true);
    expect(worker).not.toHaveProperty('fetch');
  });
  it('publishes the site again only when Bitcoin passes the first price of the title', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetch = setup();
    ibit = '67.2'; // Bitcoin at USD 120000.
    try { await run('test-token'); } finally { ibit = '28'; }
    expect(fetch.mock.calls).toHaveLength(4);
    expect(fetch.mock.calls.at(-1)).toMatchObject([`${WORKFLOWS}/deploy-cloudflare.yml/dispatches`, { method: 'POST', body: '{"ref":"main"}' }]);
    vi.restoreAllMocks();
  });
  it('fails without calling GitHub when the token is missing', async () => {
    const fetch = setup();
    await expect(run()).rejects.toThrow('GITHUB_ACTIONS_TOKEN is not configured.');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('fails without revealing the token when GitHub rejects a request', async () => {
    const fetch = setup(401);
    await expect(run('test-token')).rejects.toThrow(/^GitHub answered HTTP 401 to check-cedear-ratio\.yml\/enable\.$/);
    expect(fetch).toHaveBeenCalledOnce();
    setup(204, 422);
    await expect(run('test-token')).rejects.toThrow('GitHub answered HTTP 422 to check-cedear-ratio.yml/dispatches.');
  });
});

describe('Cloudflare rates check', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  async function run(now: string, openIssues: string[] = [], issuesStatus = 200) {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const github = vi.fn(async (url: string, _init: RequestInit) => url === OPEN_ISSUES
      ? Response.json(openIssues.map(title => ({ title })), { status: issuesStatus }) : new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', github);
    const gateway = vi.fn(async (url: string) => Response.json(fixture()[url.endsWith('=ar') ? 'ar' : 'global']));
    await worker.scheduled({ cron: RATES_CRON } as ScheduledController, { GITHUB_ACTIONS_TOKEN: 'test-token', GATEWAY: { fetch: gateway } as unknown as Fetcher });
    expect(gateway).toHaveBeenCalledTimes(2);
    return github.mock.calls.map(([url, init]) => `${init.method} ${url}`);
  }
  const START = [`PUT ${WORKFLOWS}/check-rates.yml/enable`, `POST ${WORKFLOWS}/check-rates.yml/dispatches`];
  it('does not start the workflow while the sources are being refreshed and no rates issue is open', async () => {
    expect(await run('2026-10-08T17:20:00Z')).toEqual([`GET ${OPEN_ISSUES}`]);
    expect(await run('2026-10-08T17:20:00Z', ['Puede haber cambiado el ratio del CEDEAR de IBIT'])).toEqual([`GET ${OPEN_ISSUES}`]);
  });
  it('starts the workflow to close an issue that is still open after its problem ended', async () => {
    expect(await run('2026-10-08T17:20:00Z', [RATES_TITLES.holdings])).toEqual([`GET ${OPEN_ISSUES}`, ...START]);
  });
  it('fails if it cannot read the open issues, without affecting the alerts', async () => {
    await expect(run('2026-10-08T17:20:00Z', [], 403)).rejects.toThrow('GitHub answered HTTP 403 to issues.');
    expect(await run('2026-10-08T17:35:00Z', [], 403)).toEqual(START);
  });
  it('starts the workflow after two failed cycles', async () => {
    expect(await run('2026-10-08T17:35:00Z')).toEqual(START);
  });
});
