import { DurableObject } from 'cloudflare:workers';

const BYMA_URL = 'https://open.bymadata.com.ar/vanoms-be-core/rest/api/bymadata/free';
const QUOTES_URL = 'https://data912.com/live/arg_cedears';
const INTERVAL_MS = 5 * 60_000;
/** After the Carnival holidays of February 8 and 9, 2027: the recording stops on its own. */
const ENDS_AT = Date.parse('2027-02-11T00:00:00-03:00');

interface Env { PROBE: DurableObjectNamespace<Probe> }
type Row = { source: string; first: number; last: number; samples: number; body: string };

async function request(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), ...init,
    headers: { Accept: 'application/json', ...init?.body ? { 'Content-Type': 'application/json' } : {} } });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
  return text;
}

/** The three IBIT quotes as they come, and how many CEDEARs have volume or operations: both could reveal a day without a session. */
async function readQuotes(): Promise<string> {
  const rows = JSON.parse(await request(QUOTES_URL)) as { symbol?: unknown; v?: unknown; q_op?: unknown }[];
  return JSON.stringify({
    total: rows.length, withVolume: rows.filter(row => Number(row.v) > 0).length, withOperations: rows.filter(row => Number(row.q_op) > 0).length,
    ibit: rows.filter(row => ['IBIT', 'IBITD', 'IBITC'].includes(String(row.symbol))),
  });
}

const SOURCES: Record<string, () => Promise<string>> = {
  'market-time': async () => (await request(`${BYMA_URL}/market-time`, { method: 'POST', body: '{}' })).slice(0, 1000),
  'market-open': async () => (await request(`${BYMA_URL}/market-open`)).slice(0, 1000),
  quotes: readQuotes,
};

/** Equal answers in a row share one record, so each record is a change. */
export class Probe extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS answers (id INTEGER PRIMARY KEY, source TEXT, first INTEGER, last INTEGER, samples INTEGER, body TEXT)');
  }

  async alarm() {
    const now = Date.now();
    if (now >= ENDS_AT) return;
    // Scheduled before the requests, so that no failure can stop the recording.
    await this.ctx.storage.setAlarm((Math.floor(now / INTERVAL_MS) + 1) * INTERVAL_MS);
    await this.sample(now);
  }

  async sample(now: number) {
    await Promise.all(Object.entries(SOURCES).map(async ([source, read]) => {
      const body = await read().catch(error => `ERROR ${error instanceof Error ? error.message : 'unknown'}`);
      this.save(source, now, body);
    }));
  }

  private save(source: string, now: number, body: string) {
    const { sql } = this.ctx.storage;
    const [previous] = sql.exec<{ id: number; body: string }>('SELECT id, body FROM answers WHERE source = ? ORDER BY id DESC LIMIT 1', source).toArray();
    if (previous?.body === body) sql.exec('UPDATE answers SET last = ?, samples = samples + 1 WHERE id = ?', now, previous.id);
    else sql.exec('INSERT INTO answers (source, first, last, samples, body) VALUES (?, ?, ?, 1, ?)', source, now, now, body);
  }

  /** Reading also starts the recording, the first time or if it ever stopped. */
  async read(since: number) {
    const { storage } = this.ctx;
    if (Date.now() < ENDS_AT && await storage.getAlarm() === null) await storage.setAlarm(Date.now());
    const next = await storage.getAlarm();
    const iso = (time: number) => new Date(time).toISOString();
    return { endsAt: iso(ENDS_AT), nextSampleAt: next && iso(next),
      answers: storage.sql.exec<Row>('SELECT source, first, last, samples, body FROM answers WHERE last >= ? ORDER BY id', since).toArray()
        .map(row => ({ ...row, first: iso(row.first), last: iso(row.last) })) };
  }
}

export default {
  /** GET /?since=2027-01-04T12:00:00Z. Only public market data is stored. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.pathname !== '/') return new Response(null, { status: 404 });
    const since = Date.parse(url.searchParams.get('since') ?? '1970-01-01T00:00:00Z');
    if (Number.isNaN(since)) return new Response('Invalid since.', { status: 400 });
    return Response.json(await env.PROBE.getByName('probe').read(since), { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  },
} satisfies ExportedHandler<Env>;
