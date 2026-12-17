import type { DB } from '../db/index.js';
import type { PoliteHttp } from '../lib/http.js';

export interface AppContext {
  db: DB;
  /** Client poli pour les sites marchands (robots.txt, délai par domaine, cache). */
  http: PoliteHttp;
  /** Client pour les API ouvertes (Nominatim : 1 requête/s max). */
  apiHttp: PoliteHttp;
  /** fetch injectable (tests) pour Overpass. */
  fetchFn?: typeof fetch;
}
