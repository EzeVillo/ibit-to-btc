import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Fetcher, ScheduledController } from '@cloudflare/workers-types';
import { fixture } from '../shared/test-fixtures.ts';
import worker from './worker.ts';

/** Read from the configuration, so these tests fail if the Worker expects a different schedule. */
const RATES_CRON = /"(5,[^"]+)"/.exec(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'))![1];
const WORKFLOWS = 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Cloudflare ratio check starter', () => {
  function setup(...statuses: number[]) {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: statuses.shift() ?? 204 }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }
  const GATEWAY = {} as Fetcher;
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
  async function run(now: string) {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const github = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', github);
    const gateway = vi.fn(async (url: string) => Response.json(fixture()[url.endsWith('=ar') ? 'ar' : 'global']));
    await worker.scheduled({ cron: RATES_CRON } as ScheduledController, { GITHUB_ACTIONS_TOKEN: 'test-token', GATEWAY: { fetch: gateway } as unknown as Fetcher });
    expect(gateway).toHaveBeenCalledTimes(2);
    return github.mock.calls.map(([url, init]) => `${init.method} ${url}`);
  }
  it('does not contact GitHub while the sources are being refreshed', async () => {
    expect(await run('2026-10-08T17:20:00Z')).toEqual([]);
  });
  it('starts the workflow after two failed cycles', async () => {
    expect(await run('2026-10-08T17:35:00Z')).toEqual([`PUT ${WORKFLOWS}/check-rates.yml/enable`, `POST ${WORKFLOWS}/check-rates.yml/dispatches`]);
  });
});
