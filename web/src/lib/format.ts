import type { StockStatus } from './types';

export const STATUS_META: Record<StockStatus, { label: string; emoji: string; cls: string }> = {
  in_stock: { label: 'En stock', emoji: '🟢', cls: 'ok' },
  limited: { label: 'Stock limité', emoji: '🟠', cls: 'limited' },
  out_of_stock: { label: 'Rupture de stock', emoji: '🔴', cls: 'out' },
  unknown: { label: 'Stock inconnu', emoji: '⚪', cls: 'unknown' },
};

export const STATUS_COLOR: Record<StockStatus, string> = {
  in_stock: '#22c55e',
  limited: '#f59e0b',
  out_of_stock: '#ef4444',
  unknown: '#94a3b8',
};

export const RADIUS_STEPS = [5, 10, 20, 30, 50, 75, 100, 150, 200];

export function formatPrice(p: number | null | undefined, currency = 'EUR') {
  if (p == null) return '—';
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(p);
}

export function formatDistance(km: number | null | undefined) {
  if (km == null) return '';
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0).replace('.', ',')} km`;
}

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return 'jamais';
  const diff = (Date.now() - Date.parse(iso)) / 1000;
  if (diff < 60) return "à l'instant";
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)} h`;
  if (diff < 7 * 86400) return `il y a ${Math.floor(diff / 86400)} j`;
  return new Date(iso).toLocaleDateString('fr-FR');
}

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function sourceLabel(source: string) {
  if (source.startsWith('product-page:error')) return 'Page produit (échec)';
  if (source.startsWith('product-page')) return 'Page produit de l’enseigne';
  if (source === 'user-report') return 'Signalement en magasin';
  if (source === 'demo') return 'Démonstration (fictif)';
  return source;
}
