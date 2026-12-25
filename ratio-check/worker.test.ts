import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScheduledController } from '@cloudflare/workers-types';
import worker from './worker.ts';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Cloudflare ratio check starter', () => {
  function setup(...statuses: number[]) {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: statuses.shift() ?? 204 }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }
  const run = (GITHUB_ACTIONS_TOKEN?: string) => worker.scheduled({} as ScheduledController, { GITHUB_ACTIONS_TOKEN });

  it('enables the workflow before starting it on main', async () => {
    const fetch = setup();
    await run('test-token');
    expect(fetch.mock.calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ['PUT', 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows/check-cedear-ratio.yml/enable', undefined],
      ['POST', 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows/check-cedear-ratio.yml/dispatches', '{"ref":"main"}'],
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
    await expect(run('test-token')).rejects.toThrow(/^GitHub answered HTTP 401 to \/enable\.$/);
    expect(fetch).toHaveBeenCalledOnce();
    setup(204, 422);
    await expect(run('test-token')).rejects.toThrow('GitHub answered HTTP 422 to /dispatches.');
  });
});
