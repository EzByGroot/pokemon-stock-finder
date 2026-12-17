import { RETAILERS } from '../retailers/index.js';
import type { ConnectorInfo } from './types.js';
import { productPageConnectorInfo } from './product-page.js';
import { userReportsConnectorInfo } from './user-reports.js';

export const osmConnectorInfo: ConnectorInfo = {
  id: 'osm-overpass',
  name: 'Magasins OpenStreetMap (Overpass)',
  kind: 'stores-locations',
  status: 'active',
  description: 'Localisation des magasins de toutes les enseignes et des boutiques spécialisées, à partir des données ouvertes OpenStreetMap. Cache local par zone.',
};

export const tcgdexConnectorInfo: ConnectorInfo = {
  id: 'tcgdex',
  name: 'Extensions Pokémon TCG (TCGdex)',
  kind: 'catalog',
  status: 'active',
  description: 'Noms français et logos des extensions, via l\'API publique TCGdex.',
};

/** Liste de toutes les sources de données (générales + connecteurs magasin par enseigne). */
export function listConnectors(): ConnectorInfo[] {
  const storeConnectors: ConnectorInfo[] = RETAILERS.filter((r) => r.storeStockConnector).map((r) => ({
    id: r.storeStockConnector!.id,
    name: `Stock en magasin ${r.name}`,
    kind: 'store',
    status: 'active',
    description: r.storeStockConnector!.description,
  }));
  return [osmConnectorInfo, tcgdexConnectorInfo, productPageConnectorInfo, userReportsConnectorInfo, ...storeConnectors];
}
