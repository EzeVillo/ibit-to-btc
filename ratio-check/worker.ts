import type { ExportedHandler, ScheduledController } from '@cloudflare/workers-types';

const WORKFLOW_URL = 'https://api.github.com/repos/EzeVillo/ibit-to-btc/actions/workflows/check-cedear-ratio.yml';

interface Env {
  /** Secret. Fine-grained GitHub token limited to this repository, with write access to Actions only. */
  GITHUB_ACTIONS_TOKEN?: string;
}

/**
 * Starts the CEDEAR ratio check on GitHub, which disables scheduled workflows after 60 days without repository
 * activity. Enabling it first also brings back its own schedule, the second check of the day.
 */
export async function startRatioCheck(token: string | undefined) {
  if (!token) throw new Error('GITHUB_ACTIONS_TOKEN is not configured.');
  const call = async (path: string, method: string, body?: object) => {
    const response = await fetch(`${WORKFLOW_URL}${path}`, {
      method, body: body && JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(15_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'ibit-ratio-check' },
    });
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status} to ${path}.`);
  };
  await call('/enable', 'PUT');
  await call('/dispatches', 'POST', { ref: 'main' });
}

export default {
  // The schedule in wrangler.jsonc is the only trigger. An error marks the run as failed in Cloudflare.
  async scheduled(_controller: ScheduledController, env: Env) {
    await startRatioCheck(env.GITHUB_ACTIONS_TOKEN);
    console.log('CEDEAR ratio check started on GitHub.');
  },
} satisfies ExportedHandler<Env>;
