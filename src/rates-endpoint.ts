/** Public gateway URL only; credentials, selectors and fragments never belong in this setting. */
export function ratesEndpoint(value: string | undefined): string {
  if (!value?.trim()) return '/api/rates';
  const url = new URL(value.trim());
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !local) || url.username || url.password || url.search || url.hash
    || url.pathname !== '/api/rates') throw new Error('VITE_RATES_API_URL must be the public HTTPS gateway /api/rates URL.');
  return url.href;
}
