import { ratesEndpoint } from '../src/rates-endpoint.ts';
import { validateGlobalRates, validateRates } from '../src/rates.ts';
import { STALE_AFTER_MS } from '../shared/snapshot.ts';

try {
  const endpoint = ratesEndpoint(process.env.VITE_RATES_API_URL);
  if (!endpoint.startsWith('https://')) throw new Error('Configure VITE_RATES_API_URL with the public HTTPS Cloudflare gateway.');
  const responses = await Promise.all(['global', 'ar'].map(async market => {
    const response = await fetch(`${endpoint}?market=${market}`, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    if (!response.ok) throw new Error(`Gateway ${market} returned HTTP ${response.status}. Seed the snapshot before publication.`);
    const body = await response.json();
    return market === 'global' ? validateGlobalRates(body) : validateRates(body);
  }));
  for (const data of responses) {
    if (data.refreshFailures?.length) throw new Error(`Source updates failed: ${data.refreshFailures.join(', ')}.`);
    if (Date.now() - Date.parse(data.holdingsFetchedAt ?? data.fetchedAt) > STALE_AFTER_MS) throw new Error('The iShares report has not been checked in 30 minutes.');
    if (Date.now() - Date.parse(`${data.asOf}T00:00:00Z`) > 7 * 86400_000) throw new Error('The fund report is older than 7 days.');
  }
  const [global, ar] = responses;
  if (Date.now() - Date.parse(ar.ratioFetchedAt ?? ar.fetchedAt) > STALE_AFTER_MS) throw new Error('The Comafi ratio has not been checked in 30 minutes.');
  if (!global.ibitUsd || Date.now() - Date.parse(global.ibitUsd.fetchedAt) > STALE_AFTER_MS) throw new Error('The stored IBIT USD quote is missing or was not refreshed.');
  if (Date.now() - Date.parse(global.ibitUsd.quotedAt) > 7 * 86400_000) throw new Error('The IBIT USD quote is older than 7 days.');
  for (const quote of [ar.cedearArs, ar.cedearUsd, ar.cedearUsdCcl]) {
    if (!quote || Date.now() - Date.parse(quote.fetchedAt) > STALE_AFTER_MS) throw new Error('Stored Argentine quotes are incomplete or were not refreshed.');
  }
  console.log('Both markets verified through the public gateway.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
