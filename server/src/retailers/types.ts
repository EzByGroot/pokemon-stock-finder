import type { StoreStockConnector } from '../connectors/types.js';

/**
 * Définition d'une enseigne. Chaque enseigne a son propre module (un fichier) :
 * pour ajouter ou modifier une enseigne, il suffit de créer/éditer son fichier
 * puis de l'enregistrer dans retailers/index.ts.
 */
export interface RetailerDefinition {
  id: string;
  name: string;
  /** Couleur des marqueurs sur la carte. */
  color: string;
  website?: string;
  /** Domaines reconnus pour les liens produits (ex : fnac.com). */
  domains: string[];
  /** L'enseigne possède-t-elle des magasins physiques ? */
  physicalStores: boolean;
  /** Reconnaissance des magasins dans OpenStreetMap (expressions régulières, insensibles à la casse). */
  osm?: {
    /** Testée sur le tag `brand`. */
    brand: string;
    /** Testée sur le tag `name` si `brand` est absent. */
    name?: string;
    /** Exclusions (ex : formats de proximité qui ne vendent pas de TCG). */
    exclude?: string;
  };
  /** Lien de recherche sur le site de l'enseigne (bouton « Chercher sur le site »). */
  searchUrl?: (query: string) => string;
  /** Page « cartes Pokémon » de l'enseigne (vérification générale, sans produit précis). */
  pokemonUrl?: string;
  stock: {
    /** Disponibilité en ligne vérifiable automatiquement via la page produit (données structurées schema.org). */
    online: 'product-page' | 'none';
    /** Disponibilité en magasin : connecteur automatique, ou seulement signalements. */
    store: 'connector' | 'user-reports';
    /** Explication honnête de ce qui est possible pour cette enseigne. */
    notes: string;
  };
  /** Connecteur de stock en magasin (si une source fiable existe). */
  storeStockConnector?: StoreStockConnector;
}
