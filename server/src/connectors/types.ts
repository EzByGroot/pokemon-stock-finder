import type { DB } from '../db/index.js';
import type { PoliteHttp } from '../lib/http.js';

export type StockStatus = 'in_stock' | 'limited' | 'out_of_stock' | 'unknown';
export const STOCK_STATUSES: StockStatus[] = ['in_stock', 'limited', 'out_of_stock', 'unknown'];

/** Une observation de stock produite par un connecteur. Jamais inventée : elle provient toujours d'une source identifiée. */
export interface Observation {
  productId: string;
  retailerId: string;
  /** null = stock en ligne (pas lié à un magasin physique) */
  storeId: string | null;
  scope: 'store' | 'online';
  status: StockStatus;
  price?: number | null;
  currency?: string | null;
  url?: string | null;
  /** Identifiant du connecteur ayant produit l'observation. */
  source: string;
  note?: string | null;
  isDemo?: boolean;
  checkedAt?: string;
}

export interface ConnectorContext {
  db: DB;
  http: PoliteHttp;
}

export interface StoreRef {
  id: string;
  retailerId: string;
  lat: number;
  lon: number;
  name: string;
}

/**
 * Connecteur de stock en magasin pour une enseigne donnée.
 * À implémenter lorsqu'une source fiable (API officielle, flux partenaire…) est disponible.
 */
export interface StoreStockConnector {
  id: string;
  description: string;
  /** Renvoie les observations pour un produit et une liste de magasins de l'enseigne. */
  check(ctx: ConnectorContext, product: { id: string; name: string; ean?: string | null }, stores: StoreRef[]): Promise<Observation[]>;
}

export interface ConnectorInfo {
  id: string;
  name: string;
  kind: 'online' | 'store' | 'stores-locations' | 'catalog';
  status: 'active' | 'experimental' | 'planned';
  description: string;
}
