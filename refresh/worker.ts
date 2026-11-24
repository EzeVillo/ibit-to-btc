import { refreshRates } from '../server/refresh-rates.ts';
import type { ExportedHandler, KVNamespace, ScheduledController } from '@cloudflare/workers-types';
import { SNAPSHOT_KEY, validateSnapshot } from '../shared/snapshot.ts';

interface Env {
  FINNHUB_API_KEY: string;
  RATES_KV: KVNamespace;
}

export async function refresh(env: Env) {
  const apiKey = env.FINNHUB_API_KEY?.trim();
  if (!apiKey) throw new Error('FINNHUB_API_KEY is required for scheduled updates.');
  const result = await refreshRates({
    async read() {
      const value = await env.RATES_KV.get(SNAPSHOT_KEY, 'json');
      return value === null ? null : validateSnapshot(value);
    },
    async write(snapshot) {
      await env.RATES_KV.put(SNAPSHOT_KEY, JSON.stringify(validateSnapshot(snapshot)));
    },
  }, apiKey);
  console.log('Rates snapshot updated.', { arUpdated: result.arUpdated, globalUpdated: result.globalUpdated, quotesUpdated: result.quotesUpdated });
  const failures = { ar: result.snapshot.ar?.refreshFailures ?? [], global: result.snapshot.global?.refreshFailures ?? [] };
  if (failures.ar.length || failures.global.length || !result.arUpdated || !result.globalUpdated) {
    console.warn('Some sources retained previous data.', failures);
  }
}

export default {
  // Scheduled events are the only trigger. No HTTP endpoint can spend provider quota.
  async scheduled(_controller: ScheduledController, env: Env) {
    try {
      await refresh(env);
    } catch (error) {
      console.error('Scheduled rates refresh failed.', error instanceof Error ? error.message : 'Unknown error');
      throw error;
    }
  },
} satisfies ExportedHandler<Env>;
