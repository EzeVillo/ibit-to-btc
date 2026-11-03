import { spawnSync } from 'node:child_process';

// Fixed public configuration; provider credentials are only used by the scheduled Worker.
const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build', '--', '--production'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    SITE_URL: 'https://ibit.ezevillo.com',
    VITE_RATES_API_URL: process.env.VITE_RATES_API_URL || 'https://ibit-rates-gateway.ezevillodev.workers.dev/api/rates',
  },
});
process.exitCode = result.status ?? 1;
