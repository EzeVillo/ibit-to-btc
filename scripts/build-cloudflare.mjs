import { spawnSync } from 'node:child_process';

// Fixed public configuration; provider credentials are only used by the scheduled Worker.
const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    CONTEXT: 'production',
    SITE_URL: 'https://ibit.ezevillo.com',
    APP_BASE_PATH: '/',
    VITE_RATES_API_URL: process.env.VITE_RATES_API_URL || 'https://ibit-rates-gateway.ezevillodev.workers.dev/api/rates',
  },
});
process.exitCode = result.status ?? 1;
