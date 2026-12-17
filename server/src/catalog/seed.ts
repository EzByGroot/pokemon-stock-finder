import type { DB } from '../db/index.js';
import { nowIso } from '../db/index.js';
import { slugify } from './categories.js';

/**
 * Catalogue de départ : produits scellés Pokémon TCG commercialisés en France.
 * Uniquement des références (nom, catégorie, extension) — AUCUN prix ni stock :
 * ceux-ci proviennent exclusivement des connecteurs ou des signalements.
 * Les images viennent du logo de l'extension (TCGdex) puis, dès qu'une page produit
 * est vérifiée, de la photo publiée par l'enseigne.
 *
 * Le catalogue s'enrichit ensuite : ajout manuel depuis l'interface, ou découverte
 * automatique quand on ajoute l'URL d'une page produit.
 */
interface SeedSet {
  setId: string;
  setName: string;
  serie: string;
  releaseDate: string;
  products: [category: string, name: string][];
}

const SEED: SeedSet[] = [
  {
    setId: 'me06', setName: 'Règne Delta', serie: 'me', releaseDate: '2026-11-06',
    products: [
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution – Règne Delta"],
      ['display', 'Display 36 boosters Méga-Évolution – Règne Delta'],
      ['booster', 'Booster Méga-Évolution – Règne Delta'],
      ['bundle', 'Bundle 6 boosters Méga-Évolution – Règne Delta'],
    ],
  },
  {
    setId: 'me05.5', setName: '30e Anniversaire', serie: 'me', releaseDate: '2026-09-16',
    products: [
      ['etb', "Coffret Dresseur d'Élite 30e Anniversaire"],
      ['bundle', 'Bundle 6 boosters 30e Anniversaire'],
      ['upc', 'Coffret Ultra-Premium 30e Anniversaire'],
      ['collection', 'Coffret Collection Classeur 30e Anniversaire'],
    ],
  },
  {
    setId: 'me05', setName: 'Nuit Noire', serie: 'me', releaseDate: '2026-07-17',
    products: [
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution – Nuit Noire"],
      ['display', 'Display 36 boosters Méga-Évolution – Nuit Noire'],
      ['booster', 'Booster Méga-Évolution – Nuit Noire'],
      ['bundle', 'Bundle 6 boosters Méga-Évolution – Nuit Noire'],
    ],
  },
  {
    setId: 'me04', setName: 'Chaos Ascendant', serie: 'me', releaseDate: '2026-05-22',
    products: [
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution – Chaos Ascendant"],
      ['display', 'Display 36 boosters Méga-Évolution – Chaos Ascendant'],
      ['booster', 'Booster Méga-Évolution – Chaos Ascendant'],
      ['bundle', 'Bundle 6 boosters Méga-Évolution – Chaos Ascendant'],
    ],
  },
  {
    setId: 'me03', setName: 'Équilibre Parfait', serie: 'me', releaseDate: '2026-03-27',
    products: [
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution – Équilibre Parfait"],
      ['display', 'Display 36 boosters Méga-Évolution – Équilibre Parfait'],
      ['booster', 'Booster Méga-Évolution – Équilibre Parfait'],
      ['bundle', 'Bundle 6 boosters Méga-Évolution – Équilibre Parfait'],
    ],
  },
  {
    setId: 'me02.5', setName: 'Héros Transcendants', serie: 'me', releaseDate: '2026-01-30',
    products: [
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution – Héros Transcendants"],
      ['bundle', 'Bundle 6 boosters Méga-Évolution – Héros Transcendants'],
    ],
  },
  {
    setId: 'me02', setName: 'Flammes Fantasmagoriques', serie: 'me', releaseDate: '2025-11-14',
    products: [
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution – Flammes Fantasmagoriques"],
      ['display', 'Display 36 boosters Méga-Évolution – Flammes Fantasmagoriques'],
      ['booster', 'Booster Méga-Évolution – Flammes Fantasmagoriques'],
    ],
  },
  {
    setId: 'me01', setName: 'Méga-Évolution', serie: 'me', releaseDate: '2025-09-26',
    products: [
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution (Méga-Gardevoir)"],
      ['etb', "Coffret Dresseur d'Élite Méga-Évolution (Méga-Lucario)"],
      ['display', 'Display 36 boosters Méga-Évolution'],
      ['booster', 'Booster Méga-Évolution'],
      ['bundle', 'Bundle 6 boosters Méga-Évolution'],
    ],
  },
  {
    setId: 'sv10.5b', setName: 'Foudre Noire', serie: 'sv', releaseDate: '2025-07-18',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Foudre Noire"],
    ],
  },
  {
    setId: 'sv10.5w', setName: 'Flamme Blanche', serie: 'sv', releaseDate: '2025-07-18',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Flamme Blanche"],
    ],
  },
  {
    setId: 'sv10', setName: 'Rivalités Destinées', serie: 'sv', releaseDate: '2025-05-30',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Rivalités Destinées"],
      ['display', 'Display 36 boosters Écarlate et Violet – Rivalités Destinées'],
      ['booster', 'Booster Écarlate et Violet – Rivalités Destinées'],
      ['bundle', 'Bundle 6 boosters Écarlate et Violet – Rivalités Destinées'],
    ],
  },
  {
    setId: 'sv09', setName: 'Aventures Ensemble', serie: 'sv', releaseDate: '2025-03-28',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Aventures Ensemble"],
      ['display', 'Display 36 boosters Écarlate et Violet – Aventures Ensemble'],
      ['booster', 'Booster Écarlate et Violet – Aventures Ensemble'],
      ['bundle', 'Bundle 6 boosters Écarlate et Violet – Aventures Ensemble'],
    ],
  },
  {
    setId: 'sv08.5', setName: 'Évolutions Prismatiques', serie: 'sv', releaseDate: '2025-01-17',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Évolutions Prismatiques"],
      ['bundle', 'Bundle 6 boosters Écarlate et Violet – Évolutions Prismatiques'],
      ['collection', 'Coffret Classeur Évolutions Prismatiques'],
      ['premium', 'Collection Super Premium Évolutions Prismatiques'],
    ],
  },
  {
    setId: 'sv08', setName: 'Étincelles Déferlantes', serie: 'sv', releaseDate: '2024-11-08',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Étincelles Déferlantes"],
      ['display', 'Display 36 boosters Écarlate et Violet – Étincelles Déferlantes'],
      ['booster', 'Booster Écarlate et Violet – Étincelles Déferlantes'],
    ],
  },
  {
    setId: 'sv07', setName: 'Couronne Stellaire', serie: 'sv', releaseDate: '2024-09-13',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Couronne Stellaire"],
      ['display', 'Display 36 boosters Écarlate et Violet – Couronne Stellaire'],
    ],
  },
  {
    setId: 'sv06.5', setName: 'Fable Nébuleuse', serie: 'sv', releaseDate: '2024-08-02',
    products: [['etb', "Coffret Dresseur d'Élite Écarlate et Violet – Fable Nébuleuse"]],
  },
  {
    setId: 'sv03.5', setName: '151', serie: 'sv', releaseDate: '2023-09-22',
    products: [
      ['etb', "Coffret Dresseur d'Élite Écarlate et Violet – 151"],
      ['bundle', 'Bundle 6 boosters Écarlate et Violet – 151'],
      ['upc', 'Coffret Ultra Premium Mew – Écarlate et Violet 151'],
      ['collection', 'Coffret Collection Électhor-ex – Écarlate et Violet 151'],
    ],
  },
];

export function tcgdexLogo(serie: string, setId: string) {
  return `https://assets.tcgdex.net/fr/${serie}/${setId}/logo.png`;
}

export function seedCatalog(db: DB) {
  // v2 : ajout des extensions 2026 (les produits existants ne sont pas touchés).
  const already = db.prepare("SELECT value FROM meta WHERE key = 'catalog_seed_v2'").get();
  if (already) return;
  const now = nowIso();
  const setStmt = db.prepare(
    `INSERT INTO sets(id, name, serie, release_date, logo_url, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
  );
  const prodStmt = db.prepare(
    `INSERT INTO products(id, name, category, set_id, set_name, image_url, release_date, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'catalog', ?) ON CONFLICT(id) DO NOTHING`,
  );
  db.transaction(() => {
    for (const s of SEED) {
      const logo = tcgdexLogo(s.serie, s.setId);
      setStmt.run(s.setId, s.setName, s.serie, s.releaseDate, logo, now);
      for (const [category, name] of s.products) prodStmt.run(slugify(name), name, category, s.setId, s.setName, logo, s.releaseDate, now);
    }
    db.prepare("INSERT INTO meta(key, value) VALUES ('catalog_seed_v2', ?) ON CONFLICT(key) DO NOTHING").run(now);
  })();
}
