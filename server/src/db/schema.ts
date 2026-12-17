// Schéma SQLite (exécuté à chaque démarrage, idempotent).
export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

-- Magasins physiques (OpenStreetMap, ajout manuel ou démo)
CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,              -- ex : osm:node/123456
  retailer_id TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  postcode TEXT,
  city TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  website TEXT,
  phone TEXT,
  opening_hours TEXT,
  source TEXT NOT NULL,             -- osm | manual | demo
  is_demo INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stores_latlon ON stores(lat, lon);
CREATE INDEX IF NOT EXISTS idx_stores_retailer ON stores(retailer_id);

-- Zones (tuiles de 0,5°) déjà synchronisées depuis OpenStreetMap
CREATE TABLE IF NOT EXISTS store_coverage (
  tile TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL
);

-- Extensions (séries) Pokémon TCG synchronisées depuis TCGdex
CREATE TABLE IF NOT EXISTS sets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  serie TEXT,
  release_date TEXT,
  logo_url TEXT,
  symbol_url TEXT,
  updated_at TEXT NOT NULL
);

-- Catalogue produits scellés
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  set_id TEXT,
  set_name TEXT,
  image_url TEXT,
  ean TEXT,
  release_date TEXT,
  source TEXT NOT NULL,             -- catalog | user | discovered | demo
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

-- Pages produits surveillées chez une enseigne (source des stocks « en ligne »)
CREATE TABLE IF NOT EXISTS product_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  retailer_id TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_checked_at TEXT,
  last_status TEXT,
  last_error TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- Historique complet des observations de stock
CREATE TABLE IF NOT EXISTS stock_observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  retailer_id TEXT NOT NULL,
  store_id TEXT,                    -- NULL = stock en ligne
  scope TEXT NOT NULL,              -- store | online
  status TEXT NOT NULL,             -- in_stock | limited | out_of_stock | unknown
  price REAL,
  currency TEXT,
  url TEXT,
  source TEXT NOT NULL,             -- identifiant du connecteur
  note TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_obs_product ON stock_observations(product_id, checked_at);

-- Dernier état connu par (produit, enseigne, magasin, portée)
CREATE TABLE IF NOT EXISTS stock_current (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  retailer_id TEXT NOT NULL,
  store_key TEXT NOT NULL,          -- id du magasin ou '' pour en ligne
  scope TEXT NOT NULL,
  store_id TEXT,
  status TEXT NOT NULL,
  price REAL,
  currency TEXT,
  url TEXT,
  source TEXT NOT NULL,
  note TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (product_id, retailer_id, store_key, scope)
);

CREATE TABLE IF NOT EXISTS favorites (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  retailer_ids TEXT NOT NULL DEFAULT '[]',   -- JSON ; vide = toutes les enseignes
  max_distance_km REAL NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  include_online INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER REFERENCES alert_rules(id) ON DELETE SET NULL,
  product_id TEXT NOT NULL,
  retailer_id TEXT NOT NULL,
  store_id TEXT,
  status TEXT NOT NULL,
  price REAL,
  url TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  distance_km REAL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  read_at TEXT
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  subscription TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Cache HTTP (évite de surcharger les sites)
CREATE TABLE IF NOT EXISTS http_cache (
  key TEXT PRIMARY KEY,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  content_type TEXT,
  fetched_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Journal d'exécution des connecteurs
CREATE TABLE IF NOT EXISTS connector_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  connector_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  ok INTEGER,
  checked INTEGER DEFAULT 0,
  errors INTEGER DEFAULT 0,
  message TEXT
);
`;
