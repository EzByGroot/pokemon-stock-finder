import type { RetailerDefinition } from './types.js';
import { micromania } from './micromania.js';
import { fnac } from './fnac.js';
import { cultura } from './cultura.js';
import { carrefour } from './carrefour.js';
import { leclerc } from './leclerc.js';
import { auchan } from './auchan.js';
import { intermarche } from './intermarche.js';
import { smyths } from './smyths.js';
import { joueclub } from './joueclub.js';
import { kingjouet } from './kingjouet.js';
import { boulanger } from './boulanger.js';
import { lagranderecre } from './lagranderecre.js';
import { systemeu } from './systemeu.js';
import { action } from './action.js';
import { cdiscount } from './cdiscount.js';
import { amazon } from './amazon.js';
import { pokemoncenter } from './pokemoncenter.js';
import { tcgShop, isTcgShop } from './tcg.js';
import { independent } from './independent.js';

export type { RetailerDefinition } from './types.js';

/** Registre des enseignes. Ajouter une enseigne = créer son module + l'ajouter ici. */
export const RETAILERS: RetailerDefinition[] = [
  micromania,
  fnac,
  cultura,
  carrefour,
  leclerc,
  auchan,
  intermarche,
  smyths,
  joueclub,
  kingjouet,
  boulanger,
  lagranderecre,
  systemeu,
  action,
  cdiscount,
  amazon,
  pokemoncenter,
  tcgShop,
  independent,
];

const byId = new Map(RETAILERS.map((r) => [r.id, r]));

/** Enseigne « site web » générique pour les e-shops non répertoriés (id : web:<domaine>). */
export function getRetailer(id: string): RetailerDefinition | undefined {
  const r = byId.get(id);
  if (r) return r;
  if (id.startsWith('web:')) {
    const host = id.slice(4);
    return {
      id,
      name: host,
      color: '#64748b',
      website: `https://${host}`,
      domains: [host],
      physicalStores: false,
      stock: { online: 'product-page', store: 'user-reports', notes: 'Site e-commerce ajouté manuellement.' },
    };
  }
  return undefined;
}

export function retailerName(id: string): string {
  return getRetailer(id)?.name ?? id;
}

/** Retrouve l'enseigne correspondant à l'URL d'une page produit. */
export function retailerForUrl(url: string): RetailerDefinition {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  const match = RETAILERS.find((r) => r.domains.some((d) => host === d || host.endsWith('.' + d)));
  return match ?? getRetailer(`web:${host}`)!;
}

/** Classe un élément OpenStreetMap dans une enseigne (ou null si non pertinent). */
export function classifyOsmTags(tags: Record<string, string>, specialistTypes: string[]): string | null {
  const brand = (tags.brand ?? '').trim();
  const name = (tags.name ?? '').trim();
  for (const r of RETAILERS) {
    if (!r.osm) continue;
    const excl = r.osm.exclude ? new RegExp(r.osm.exclude, 'i') : null;
    const hay = `${brand} ${name}`;
    if (excl && excl.test(hay)) continue;
    if (brand && new RegExp(r.osm.brand, 'i').test(brand)) return r.id;
    if (!brand && r.osm.name && name && new RegExp(r.osm.name, 'i').test(name)) return r.id;
  }
  if (tags.shop && isTcgShop(tags)) return 'tcg';
  if (tags.shop && specialistTypes.includes(tags.shop)) return 'independant';
  return null;
}
