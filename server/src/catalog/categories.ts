export const CATEGORIES = [
  { id: 'etb', label: 'ETB (Coffret Dresseur d\'Élite)' },
  { id: 'display', label: 'Display (36 boosters)' },
  { id: 'booster', label: 'Booster / Blister' },
  { id: 'bundle', label: 'Bundle (6 boosters)' },
  { id: 'coffret', label: 'Coffret' },
  { id: 'premium', label: 'Coffret Premium' },
  { id: 'upc', label: 'UPC (Ultra Premium Collection)' },
  { id: 'pokebox', label: 'Pokébox' },
  { id: 'collection', label: 'Collection spéciale' },
  { id: 'autre', label: 'Autre produit TCG' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as string[];

/** Devine la catégorie d'un produit à partir de son nom (produits découverts via une page produit). */
export function guessCategory(name: string): CategoryId {
  const n = name.toLowerCase();
  if (/ultra[- ]premium|\bupc\b/.test(n)) return 'upc';
  if (/\betb\b|dresseur d.{0,2}[ée]lite|elite trainer/.test(n)) return 'etb';
  if (/display|bo[iî]te de 36|36 boosters|booster box/.test(n)) return 'display';
  if (/bundle|6 boosters/.test(n)) return 'bundle';
  if (/pok[ée]box|\btin\b|bo[iî]te m[ée]tal/.test(n)) return 'pokebox';
  if (/premium/.test(n)) return 'premium';
  if (/collection/.test(n)) return 'collection';
  if (/coffret|box/.test(n)) return 'coffret';
  if (/booster|blister/.test(n)) return 'booster';
  return 'autre';
}

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}
