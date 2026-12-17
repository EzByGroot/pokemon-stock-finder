import type { DB } from '../db/index.js';
import { config } from '../config.js';

/**
 * Client HTTP « poli » utilisé par tous les connecteurs :
 *  - cache SQLite (TTL configurable) pour ne jamais re-télécharger une page trop souvent ;
 *  - délai minimum entre deux requêtes vers un même domaine ;
 *  - respect de robots.txt ;
 *  - User-Agent explicite.
 */
export interface HttpResult {
  status: number;
  body: string;
  contentType: string | null;
  fromCache: boolean;
}

export class HttpError extends Error {
  constructor(
    message: string,
    public readonly code: 'robots' | 'blocked' | 'http' | 'network' | 'timeout',
    public readonly status?: number,
  ) {
    super(message);
  }
}

type FetchFn = typeof fetch;

export class PoliteHttp {
  private lastHit = new Map<string, number>();
  private queues = new Map<string, Promise<unknown>>();
  private robotsCache = new Map<string, { rules: RobotsRules; at: number }>();

  constructor(
    private db: DB,
    private opts: { fetchFn?: FetchFn; perHostDelayMs?: number; cacheTtlMs?: number; userAgent?: string; respectRobots?: boolean } = {},
  ) {}

  private get fetchFn(): FetchFn {
    return this.opts.fetchFn ?? fetch;
  }
  private get delay() {
    return this.opts.perHostDelayMs ?? config.perHostDelaySec * 1000;
  }
  private get ttl() {
    return this.opts.cacheTtlMs ?? config.httpCacheTtlMin * 60_000;
  }
  private get ua() {
    return this.opts.userAgent ?? config.userAgent;
  }

  async get(url: string, init: { headers?: Record<string, string>; ttlMs?: number; bypassCache?: boolean; method?: string; body?: string } = {}): Promise<HttpResult> {
    const key = `${init.method ?? 'GET'} ${url} ${init.body ?? ''}`;
    const ttl = init.ttlMs ?? this.ttl;
    if (!init.bypassCache) {
      const row = this.db.prepare('SELECT status, body, content_type, expires_at FROM http_cache WHERE key = ?').get(key) as
        | { status: number; body: string; content_type: string | null; expires_at: number }
        | undefined;
      if (row && row.expires_at > Date.now()) return { status: row.status, body: row.body, contentType: row.content_type, fromCache: true };
    }

    const u = new URL(url);
    if (this.opts.respectRobots !== false && !(await this.robotsAllowed(u))) {
      throw new HttpError(`robots.txt de ${u.host} interdit l'accès à ${u.pathname}`, 'robots');
    }

    const res = await this.throttled(u.host, () => this.rawFetch(url, init));
    if (res.status === 200) {
      this.db
        .prepare(
          `INSERT INTO http_cache(key, status, body, content_type, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET status=excluded.status, body=excluded.body, content_type=excluded.content_type, fetched_at=excluded.fetched_at, expires_at=excluded.expires_at`,
        )
        .run(key, res.status, res.body, res.contentType, Date.now(), Date.now() + ttl);
    }
    return res;
  }

  /** Téléchargement binaire (images), avec les mêmes règles : robots.txt, délai par domaine, User-Agent. */
  async getBinary(url: string, maxBytes = 8_000_000): Promise<{ bytes: Buffer; contentType: string | null }> {
    const u = new URL(url);
    if (this.opts.respectRobots !== false && !(await this.robotsAllowed(u))) {
      throw new HttpError(`robots.txt de ${u.host} interdit l'accès à ${u.pathname}`, 'robots');
    }
    return this.throttled(u.host, async () => {
      let r: Response;
      try {
        r = await this.fetchFn(url, { redirect: 'follow', headers: { 'User-Agent': this.ua }, signal: AbortSignal.timeout(30_000) });
      } catch (e) {
        throw new HttpError(`Erreur réseau pour ${url} : ${(e as Error).message}`, 'network');
      }
      if (!r.ok) throw new HttpError(`HTTP ${r.status} pour ${url}`, r.status === 403 || r.status === 429 ? 'blocked' : 'http', r.status);
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length > maxBytes) throw new HttpError(`Fichier trop gros (${bytes.length} octets) : ${url}`, 'http');
      return { bytes, contentType: r.headers.get('content-type') };
    });
  }

  private async rawFetch(url: string, init: { headers?: Record<string, string>; method?: string; body?: string }): Promise<HttpResult> {
    let r: Response;
    try {
      r = await this.fetchFn(url, {
        method: init.method ?? 'GET',
        body: init.body,
        redirect: 'follow',
        headers: { 'User-Agent': this.ua, 'Accept-Language': 'fr-FR,fr;q=0.9', ...init.headers },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      const err = e as Error;
      if (err.name === 'TimeoutError') throw new HttpError(`Délai dépassé pour ${url}`, 'timeout');
      throw new HttpError(`Erreur réseau pour ${url} : ${err.message}`, 'network');
    }
    const body = await r.text();
    if (r.status === 403 || r.status === 429 || r.status === 503) {
      throw new HttpError(
        `Accès refusé par ${new URL(url).host} (HTTP ${r.status}) — protection anti-robot ou limitation de débit`,
        'blocked',
        r.status,
      );
    }
    if (r.status >= 400) throw new HttpError(`HTTP ${r.status} pour ${url}`, 'http', r.status);
    return { status: r.status, body, contentType: r.headers.get('content-type'), fromCache: false };
  }

  /** Sérialise les requêtes par domaine et applique le délai minimum. */
  private throttled<T>(host: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(host) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        const wait = (this.lastHit.get(host) ?? 0) + this.delay - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        this.lastHit.set(host, Date.now());
        return fn();
      });
    this.queues.set(host, next);
    return next;
  }

  private async robotsAllowed(u: URL): Promise<boolean> {
    const origin = u.origin;
    let cached = this.robotsCache.get(origin);
    if (!cached || Date.now() - cached.at > 24 * 3600_000) {
      let rules: RobotsRules = { allow: [], disallow: [] };
      try {
        const r = await this.throttled(u.host, () => this.fetchFn(`${origin}/robots.txt`, { headers: { 'User-Agent': this.ua }, signal: AbortSignal.timeout(15_000) }));
        if (r.ok) rules = parseRobots(await r.text(), 'PokemonStockFinder');
      } catch {
        /* robots.txt injoignable : on considère l'accès autorisé (comportement standard) */
      }
      cached = { rules, at: Date.now() };
      this.robotsCache.set(origin, cached);
    }
    return isAllowed(cached.rules, u.pathname + u.search);
  }
}

export interface RobotsRules {
  allow: string[];
  disallow: string[];
}

/** Parseur robots.txt minimal : groupe spécifique à notre agent, sinon groupe « * ». */
export function parseRobots(txt: string, agent: string): RobotsRules {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!current) continue;
      if (field === 'allow' && value) current.allow.push(value);
      if (field === 'disallow' && value) current.disallow.push(value);
    }
  }
  const a = agent.toLowerCase();
  const g = groups.find((x) => x.agents.some((n) => n !== '*' && a.includes(n))) ?? groups.find((x) => x.agents.includes('*'));
  return g ? { allow: g.allow, disallow: g.disallow } : { allow: [], disallow: [] };
}

function toRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern).replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + body + (anchored ? '$' : ''));
}

export function isAllowed(rules: RobotsRules, path: string): boolean {
  // La règle la plus longue (la plus spécifique) l'emporte ; Allow gagne en cas d'égalité.
  let best: { len: number; allow: boolean } | null = null;
  for (const p of rules.disallow) if (toRegex(p).test(path) && (!best || p.length > best.len)) best = { len: p.length, allow: false };
  for (const p of rules.allow) if (toRegex(p).test(path) && (!best || p.length >= best.len)) best = { len: p.length, allow: true };
  return best ? best.allow : true;
}
