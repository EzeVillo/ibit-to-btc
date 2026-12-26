import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { RATES_TITLES, checkRates } from '../shared/rates-health.ts';
import { ratesEndpoint } from '../src/rates-endpoint.ts';
import { issuesClient, ownIssues } from './github-issues.mjs';

const RETRY_MS = 60_000;

/** One open issue per problem, closed when a later check no longer finds it. */
export function planRatesIssues(problems, openIssues) {
  const own = ownIssues(openIssues);
  const active = new Set(problems.map(problem => problem.key));
  // Without fresh data nothing is known about each source, so their issues stay open.
  const blind = active.has('gateway') || active.has('refresh');
  return {
    create: problems.filter(({ key }) => !own.some(issue => issue.title === RATES_TITLES[key]))
      .map(({ key, message }) => ({ title: RATES_TITLES[key], message })),
    close: own.filter(issue => {
      const key = Object.keys(RATES_TITLES).find(name => RATES_TITLES[name] === issue.title);
      return key && !active.has(key) && (!blind || (key === 'gateway' && active.has('refresh')));
    }).map(issue => issue.number),
  };
}

async function main() {
  const endpoint = ratesEndpoint(process.env.VITE_RATES_API_URL);
  if (!endpoint.startsWith('https://')) throw new Error('Configurá VITE_RATES_API_URL con la URL pública del gateway.');
  const check = () => checkRates(market => fetch(`${endpoint}?market=${market}`, { redirect: 'error', signal: AbortSignal.timeout(15_000) }));
  let problems = await check();
  // The other problems already need two failed cycles. A network error here gets a second attempt.
  if (problems.some(problem => problem.key === 'gateway')) {
    await new Promise(done => setTimeout(done, RETRY_MS));
    problems = await check();
  }
  const summary = problems.map(({ key, message }) => `${RATES_TITLES[key]}. ${message}`).join('\n') || 'Todas las fuentes se están actualizando.';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  // With an issue as the alert the run stays green; it only fails when the alert itself cannot be sent.
  if (!process.env.GITHUB_TOKEN) { if (problems.length) process.exitCode = 1; return; }
  const issues = issuesClient(process.env);
  const plan = planRatesIssues(problems, await issues.list());
  for (const { title, message } of plan.create) await issues.open(title, message);
  for (const number of plan.close) await issues.close(number, 'Resuelto: el último control ya no encontró este problema.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
