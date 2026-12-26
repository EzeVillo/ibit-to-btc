import type { ExportedHandler, Fetcher, ScheduledController } from '@cloudflare/workers-types';
import { checkRates } from '../shared/rates-health.ts';
import { nextTitlePrice, readPublishedTitlePrice, TITLE_PRICE_FILE } from '../shared/title-price.ts';
import { validateGlobalRates } from '../src/rates.ts';

const WORKFLOWS_URL = 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows';
const RATIO_WORKFLOW = 'check-cedear-ratio.yml';
const RATES_WORKFLOW = 'check-rates.yml';
const DEPLOY_WORKFLOW = 'deploy-cloudflare.yml';
const SITE_URL = 'https://ibit.ezevillo.com';
/**
 * Five minutes after each refresh, once its result is visible. Must match wrangler.jsonc.
 * Not exported: Cloudflare rejects a Worker that exports anything other than handlers.
 */
const RATES_CRON = '5,20,35,50 * * * *';

interface Env {
  /** Secret. Fine-grained GitHub token limited to this repository, with write access to Actions only. */
  GITHUB_ACTIONS_TOKEN?: string;
  /** Binding to the public gateway: Workers of one account cannot call each other through workers.dev. */
  GATEWAY: Fetcher;
}

function github(token: string | undefined) {
  if (!token) throw new Error('GITHUB_ACTIONS_TOKEN is not configured.');
  const call = async (path: string, method: string, body?: object) => {
    const response = await fetch(`${WORKFLOWS_URL}/${path}`, {
      method, body: body && JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(15_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'ibit-checks' },
    });
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status} to ${path}.`);
  };
  return {
    enable: (workflow: string) => call(`${workflow}/enable`, 'PUT'),
    start: (workflow: string) => call(`${workflow}/dispatches`, 'POST', { ref: 'main' }),
  };
}

/**
 * Starts the CEDEAR ratio check on GitHub, which disables scheduled workflows after 60 days without repository
 * activity. Enabling both workflows every day also keeps their own schedules running.
 */
export async function startRatioCheck(token: string | undefined) {
  const { enable, start } = github(token);
  await enable(RATIO_WORKFLOW);
  await start(RATIO_WORKFLOW);
  await enable(RATES_WORKFLOW);
}

/**
 * Publishes main again when Bitcoin has passed the first price of the published price-target title: the build
 * writes the new one. It runs once a day, so a failed deployment is not repeated every few minutes.
 */
export async function updateTitlePrice(env: Env) {
  const published = await readPublishedTitlePrice(await fetch(`${SITE_URL}/${TITLE_PRICE_FILE}`, { signal: AbortSignal.timeout(15_000) }));
  const response = await env.GATEWAY.fetch('https://ibit-rates-gateway/api/rates?market=global');
  if (!response.ok) throw new Error(`The gateway answered HTTP ${response.status}.`);
  const next = nextTitlePrice(validateGlobalRates(await response.json()), published);
  if (next === published) return;
  console.log(`Publishing the site: the price-target title moves from ${published} to ${next}.`);
  await github(env.GITHUB_ACTIONS_TOKEN).start(DEPLOY_WORKFLOW);
}

/** Only contacts GitHub when there is a problem. The workflow checks again and manages the issues. */
export async function reportRatesProblems(env: Env) {
  const problems = await checkRates(async market => await env.GATEWAY.fetch(`https://ibit-rates-gateway/api/rates?market=${market}`) as unknown as Response);
  if (!problems.length) return;
  console.warn('Rates problems found.', problems.map(problem => problem.key));
  const { enable, start } = github(env.GITHUB_ACTIONS_TOKEN);
  await enable(RATES_WORKFLOW);
  await start(RATES_WORKFLOW);
}

export default {
  // The schedules in wrangler.jsonc are the only triggers. An error marks the run as failed in Cloudflare.
  async scheduled(controller: ScheduledController, env: Env) {
    if (controller.cron === RATES_CRON) return reportRatesProblems(env);
    await startRatioCheck(env.GITHUB_ACTIONS_TOKEN);
    console.log('CEDEAR ratio check started on GitHub.');
    await updateTitlePrice(env);
  },
} satisfies ExportedHandler<Env>;
