export type StockStatus = 'in_stock' | 'limited' | 'out_of_stock' | 'unknown';

export interface Store {
  id: string;
  retailerId: string;
  retailerName: string;
  retailerColor: string;
  name: string;
  address: string | null;
  lat: number;
  lon: number;
  website: string | null;
  phone: string | null;
  openingHours: string | null;
  source: string;
  isDemo: boolean;
  distanceKm?: number;
  stock?: { inStock: number; limited: number; outOfStock: number; unknown: number; lastCheckedAt: string | null } | null;
}

export interface StockItem {
  product: { id: string; name: string; category: string; imageUrl: string | null; setName: string | null };
  retailer: { id: string; name: string; color: string };
  store: Store | null;
  scope: 'store' | 'online';
  status: StockStatus;
  price: number | null;
  currency: string;
  url: string | null;
  source: string;
  note: string | null;
  isDemo: boolean;
  checkedAt: string;
  distanceKm: number | null;
}

export interface Summary {
  inStock: number;
  limited: number;
  outOfStock: number;
  unknown: number;
  minPrice: number | null;
  best: StockStatus;
  lastCheckedAt: string | null;
  nearestKm: number | null;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  setId: string | null;
  setName: string | null;
  imageUrl: string | null;
  ean: string | null;
  releaseDate: string | null;
  source: string;
  isDemo: boolean;
  summary?: Summary | null;
  favorite?: boolean;
}

export interface ProductLink {
  id: number;
  productId: string;
  retailerId: string;
  retailerName: string;
  url: string;
  enabled: boolean;
  lastCheckedAt: string | null;
  lastStatus: StockStatus | null;
  lastError: string | null;
  isDemo: boolean;
}

export interface Retailer {
  id: string;
  name: string;
  color: string;
  website: string | null;
  physicalStores: boolean;
  stock: { online: 'product-page' | 'none'; store: 'connector' | 'user-reports'; notes: string };
  hasStoreConnector: boolean;
  searchUrl: string | null;
  pokemonUrl?: string | null;
}

export interface Category {
  id: string;
  label: string;
}

export interface AlertRule {
  id: number;
  productId: string;
  productName?: string;
  productImage?: string | null;
  retailerIds: string[];
  maxDistanceKm: number;
  lat: number;
  lon: number;
  includeOnline: boolean;
  enabled: boolean;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  productId: string;
  productImage: string | null;
  retailerName: string;
  storeName: string | null;
  status: StockStatus;
  price: number | null;
  url: string | null;
  title: string;
  body: string;
  distanceKm: number | null;
  isDemo: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface Coverage {
  status: 'ok' | 'refreshed' | 'error' | 'skipped' | 'loading';
  message?: string;
}
