import * as cheerio from 'cheerio';
import type { StockStatus } from './types.js';

/**
 * Extraction des données structurées d'une page produit :
 * JSON-LD schema.org (Product/Offer), microdonnées (itemprop) et balises Open Graph.
 * C'est le format que la plupart des e-commerçants publient pour Google Shopping :
 * c'est donc la source la plus fiable et la plus stable sans API officielle.
 */
export interface ParsedProductPage {
  name?: string;
  image?: string;
  ean?: string;
  price?: number;
  currency?: string;
  status: StockStatus;
  rawAvailability?: string;
  note?: string;
  method: 'json-ld' | 'microdata' | 'opengraph' | 'none';
}

const AVAILABILITY_MAP: Record<string, { status: StockStatus; note?: string }> = {
  instock: { status: 'in_stock' },
  onlineonly: { status: 'in_stock', note: 'Disponible en ligne uniquement' },
  instoreonly: { status: 'in_stock', note: 'Disponible en magasin uniquement' },
  limitedavailability: { status: 'limited' },
  outofstock: { status: 'out_of_stock' },
  soldout: { status: 'out_of_stock' },
  discontinued: { status: 'out_of_stock', note: 'Produit arrêté' },
  backorder: { status: 'out_of_stock', note: 'Sur commande (réapprovisionnement)' },
  preorder: { status: 'unknown', note: 'Précommande' },
  presale: { status: 'unknown', note: 'Prévente' },
  // Open Graph / Facebook catalog
  'in stock': { status: 'in_stock' },
  'out of stock': { status: 'out_of_stock' },
  'available for order': { status: 'unknown', note: 'Sur commande' },
  pending: { status: 'unknown' },
};

export function mapAvailability(raw: string | undefined | null): { status: StockStatus; note?: string } {
  if (!raw) return { status: 'unknown' };
  const key = raw.trim().replace(/^https?:\/\/schema\.org\//i, '').toLowerCase();
  return AVAILABILITY_MAP[key] ?? { status: 'unknown', note: `Disponibilité non reconnue : ${raw}` };
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') {
    const n = Number(v.replace(/\s/g, '').replace(',', '.').replace(/[^\d.]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }
  return undefined;
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  return v == null ? [] : Array.isArray(v) ? v : [v];
}

function typeIncludes(node: any, t: string): boolean {
  return asArray(node?.['@type']).some((x: unknown) => typeof x === 'string' && x.toLowerCase() === t.toLowerCase());
}

/** Parcourt récursivement un document JSON-LD et collecte les nœuds Product. */
function collectProducts(node: any, out: any[]) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((n) => collectProducts(n, out));
    return;
  }
  if (typeIncludes(node, 'Product') || typeIncludes(node, 'ProductGroup')) out.push(node);
  if (node['@graph']) collectProducts(node['@graph'], out);
  if (node.mainEntity) collectProducts(node.mainEntity, out);
  if (node.hasVariant) collectProducts(node.hasVariant, out);
}

function imageOf(v: any): string | undefined {
  const first = asArray(v)[0];
  if (typeof first === 'string') return first;
  if (first && typeof first === 'object') return first.url ?? first.contentUrl;
  return undefined;
}

const LIMITED_TEXT = /(plus que|seulement|il reste|derniers?)\s*\d{1,2}\s*(exemplaires?|articles?|produits?|en stock|pièces?|unités?)?|stock limité|quantité limitée/i;

export function parseProductPage(html: string): ParsedProductPage {
  const $ = cheerio.load(html);
  const products: any[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const txt = $(el).contents().text();
    try {
      collectProducts(JSON.parse(txt), products);
    } catch {
      // Certains sites publient du JSON-LD invalide : on tente un nettoyage minimal.
      try {
        collectProducts(JSON.parse(txt.replace(/[\u0000-\u001f]+/g, ' ')), products);
      } catch {
        /* ignoré */
      }
    }
  });

  const bodyText = $('body').text().replace(/\s+/g, ' ');
  const limitedHint = LIMITED_TEXT.test(bodyText);

  for (const p of products) {
    const offers = asArray(p.offers).flatMap((o: any) => (typeIncludes(o, 'AggregateOffer') ? [o, ...asArray(o.offers)] : [o]));
    // On privilégie une offre en stock, sinon la première.
    const mapped = offers.map((o: any) => ({ o, m: mapAvailability(o?.availability) }));
    const best = mapped.find((x) => x.m.status === 'in_stock') ?? mapped.find((x) => x.m.status === 'limited') ?? mapped[0];
    if (!best && !p.name) continue;
    const o = best?.o ?? {};
    let status = best?.m.status ?? 'unknown';
    let note = best?.m.note;
    if (status === 'in_stock' && limitedHint) {
      status = 'limited';
      note = 'Mention de stock limité sur la page';
    }
    return {
      name: typeof p.name === 'string' ? p.name.trim() : undefined,
      image: imageOf(p.image),
      ean: p.gtin13 ?? p.gtin ?? p.ean ?? undefined,
      price: toNumber(o.price ?? o.lowPrice ?? o.priceSpecification?.price),
      currency: o.priceCurrency ?? o.priceSpecification?.priceCurrency ?? 'EUR',
      status,
      rawAvailability: o.availability,
      note,
      method: 'json-ld',
    };
  }

  // Microdonnées schema.org
  const avEl = $('[itemprop="availability"]').first();
  if (avEl.length) {
    const raw = avEl.attr('href') ?? avEl.attr('content') ?? avEl.text();
    const m = mapAvailability(raw);
    const priceEl = $('[itemprop="price"]').first();
    return {
      name: $('[itemprop="name"]').first().text().trim() || undefined,
      image: $('[itemprop="image"]').first().attr('src') ?? $('[itemprop="image"]').first().attr('content'),
      price: toNumber(priceEl.attr('content') ?? priceEl.text()),
      currency: $('[itemprop="priceCurrency"]').first().attr('content') ?? 'EUR',
      status: m.status === 'in_stock' && limitedHint ? 'limited' : m.status,
      rawAvailability: raw,
      note: m.note,
      method: 'microdata',
    };
  }

  // Open Graph produit
  const ogAv = $('meta[property="product:availability"], meta[property="og:availability"]').attr('content');
  if (ogAv) {
    const m = mapAvailability(ogAv);
    return {
      name: $('meta[property="og:title"]').attr('content'),
      image: $('meta[property="og:image"]').attr('content'),
      price: toNumber($('meta[property="product:price:amount"], meta[property="og:price:amount"]').attr('content')),
      currency: $('meta[property="product:price:currency"]').attr('content') ?? 'EUR',
      status: m.status,
      rawAvailability: ogAv,
      note: m.note,
      method: 'opengraph',
    };
  }

  return {
    name: $('meta[property="og:title"]').attr('content') ?? ($('title').text().trim() || undefined),
    image: $('meta[property="og:image"]').attr('content'),
    status: 'unknown',
    note: 'Aucune donnée de disponibilité structurée sur la page',
    method: 'none',
  };
}
