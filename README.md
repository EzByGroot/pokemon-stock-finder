# Pokémon Stock Finder

Application web (installable sur téléphone, PWA) pour **trouver les produits Pokémon TCG en stock dans les magasins autour de soi** : ETB, displays, boosters, bundles, coffrets, coffrets Premium, UPC, Pokébox, collections spéciales.

> **Règle d'or : aucun stock n'est inventé.** Une disponibilité ne s'affiche que si elle vient d'une source identifiée (page produit de l'enseigne, signalement daté). Sinon le statut est ⚪ « Stock inconnu ». Le mode démonstration est fictif, désactivé par défaut et marqué « DÉMO » partout.

![Accueil](docs/screenshots/1-home-demo.png)

| Carte | Fiche produit |
|---|---|
| ![Carte](docs/screenshots/3-map-store.png) | ![Produit](docs/screenshots/6-product.png) |

**Version mobile** (carte plein écran avec panneau coulissant, filtres en panneau, barre d'actions) :

| Carte | Magasin | Filtres | Produit |
|---|---|---|---|
| ![](docs/screenshots/03-map-peek.png) | ![](docs/screenshots/05-map-store.png) | ![](docs/screenshots/07-filters.png) | ![](docs/screenshots/09-product.png) |

*(Captures en mode démo, avec des données fictives. Le fond de carte et les logos n'étaient pas chargés dans l'environnement de capture, qui n'a pas d'accès Internet.)*

## Démarrage rapide

Prérequis : Node.js ≥ 20.

```bash
npm install
npm run dev            # API sur :8787 + interface sur http://localhost:5173
```

En production (un seul serveur sert l'API et l'interface) :

```bash
npm run build
npm start              # http://localhost:8787
```

Autres commandes :

```bash
npm test                               # tests (27 tests : parsing, robots.txt, OSM, API, alertes, démo)
npm run sync:stores -- 48.85 2.35 50   # pré-charge les magasins OSM autour d'un point
npm run demo:load -- 48.85 2.35        # charge des données FICTIVES de démonstration
npm run demo:clear                     # les supprime
```

> La géolocalisation et les notifications push exigent un **contexte sécurisé** : `localhost`, ou HTTPS en production (derrière Caddy ou Nginx, par exemple).

## Version gratuite en ligne (GitHub Pages)

La façon la plus simple d'utiliser l'application sur téléphone, **sans serveur à payer** :

| | Version gratuite (GitHub Pages) | Version serveur |
|---|---|---|
| Hébergement | GitHub Pages, gratuit, HTTPS | Votre serveur (VPS, Railway…) |
| Magasins réels (OpenStreetMap) | ✅ France : pré-calculés chaque jour par GitHub Actions et publiés avec le site (chargement instantané) ; ailleurs : interrogés par votre navigateur | ✅ interrogés par le serveur |
| GPS, iPhone et Android | ✅ | ✅ |
| Stock en ligne + prix (pages produits) | ✅ vérifié toutes les 30 min par GitHub Actions | ✅ vérifié toutes les 30 min |
| Ajouter une page produit | en modifiant `data/links.json` sur GitHub | depuis l'app |
| Signalements, favoris, alertes | gardés dans votre navigateur (un appareil) | partagés via le serveur |
| Notifications | quand l'app est ouverte ou récemment utilisée | push, même app fermée |

**Mise en place** (une seule fois) :
1. Mettre ce projet dans un dépôt GitHub **public** (Pages et Actions sont gratuits pour les dépôts publics).
2. Dans le dépôt : *Settings → Pages → Source : GitHub Actions*.
3. Le workflow `.github/workflows/pages.yml` se lance à chaque modification et toutes les 30 minutes ; l'app est disponible sur `https://<votre-compte>.github.io/<nom-du-dépôt>/`.

**Magasins** : `npm run export:stores -w server` interroge Overpass par carrés de 2° × 2° (France métropolitaine et outre-mer), au plus une fois par jour et par carré, et écrit `web/public/stores/<lat>_<lon>.json` (un fichier par carré de 1°) et `stores/index.json`. Un carré en échec (serveurs Overpass saturés) est réessayé à l'exécution suivante ; en attendant, l'app interroge Overpass elle-même pour cette zone.

**Ajouter une page produit à surveiller** : bouton « Page produit » dans Recherche → il prépare la ligne à ajouter dans `data/links.json`, par exemple :

```json
[
  { "url": "https://www.exemple.fr/produit/etb-151.html" },
  { "url": "https://www.exemple.fr/produit/display.html", "productId": "display-ecarlate-et-violet-151" }
]
```

Sans `productId`, le produit est reconnu automatiquement d'après le nom affiché sur la page. Construire localement : `npm run export:static -w server && npm run build:standalone -w web` (résultat dans `web/dist-standalone`).

**Photos des produits** : à chaque exécution, GitHub Actions cherche la photo officielle de l'emballage sur [Poképédia](https://www.pokepedia.fr) (photos des boîtes françaises). Une photo n'est retenue que si le titre correspond au type de produit et à l'extension. Elle est téléchargée une seule fois, puis servie avec l'application. Pour imposer une photo, ajoutez une source dans `data/product-images.json`, par exemple `{ "display-36-boosters-mega-evolution-regne-delta": [{ "page": "https://www.exemple.fr/produit/display.html" }] }`. Les sources possibles sont `image` (adresse directe), `page` (page produit) et `pokepedia` (titre de page). Les Displays et Bundles n'ont pas de photo sur Poképédia : ils prennent celle de l'enseigne dès que leur page produit est surveillée.

Limites propres à cette version : GitHub ne garantit pas l'heure exacte des tâches planifiées (souvent quelques minutes de retard), les tâches planifiées sont mises en pause après 60 jours sans activité sur le dépôt, et certains sites d'enseignes bloquent les serveurs de GitHub (la page passe alors en « Stock inconnu », jamais en « En stock »).

## Fonctionnalités

- **Pensée pour le téléphone** :
  - carte plein écran avec un panneau coulissant (on le tire vers le haut ou le bas) ;
  - barre d'onglets en bas ;
  - position et rayon repliés en une ligne ;
  - filtres dans un panneau ;
  - barre d'actions fixe sur la fiche produit (Suivre, Alerte, Signaler) ;
  - fenêtres qui s'ouvrent depuis le bas ;
  - grandes zones tactiles, pas de zoom automatique sur iPhone ;
  - testée de l'iPhone SE (320 px) aux grands écrans.

- **Géolocalisation** : autorisation demandée à la première visite et position GPS. On peut aussi chercher une ville (Nominatim / OpenStreetMap) ou déplacer la carte puis cliquer sur « Rechercher dans cette zone ».
- **Rayon** : curseur de 5, 10, 20, 30, 50, 75, 100, 150 ou 200 km.
- **Carte interactive** (Leaflet, fond sombre) : magasins colorés selon le stock connu et cerclés de la couleur de l'enseigne. La fiche magasin donne l'adresse, la distance, l'itinéraire, les stocks connus et un bouton pour signaler un stock.
- **Enseignes** :
  - Micromania, Fnac, Cultura, Carrefour, E.Leclerc, Auchan, Intermarché ;
  - Smyths Toys, JouéClub, King Jouet, Boulanger, La Grande Récré, Super/Hyper U, Action ;
  - les boutiques spécialisées indépendantes ;
  - en ligne uniquement : Cdiscount, Amazon, Pokémon Center ;
  - tout autre e-shop.
- **Affichage des stocks** : magasin, adresse, distance, produit, photo, prix, statut (🟢 🟠 🔴 ⚪), date et heure de vérification, source et lien.
- **Recherche et filtres** : nom (insensible aux accents), catégorie, enseigne, prix min/max, disponibles uniquement. Tri par distance, prix ou disponibilité. Deux vues : produits ou offres par magasin.
- **Favoris** : produits suivis, avec leur disponibilité dans le rayon.
- **Alertes** : par produit, avec la distance maximale, les enseignes à surveiller et l'option « vente en ligne incluse ». Chaque alerte s'active ou se désactive. Notification dans l'app et **Web Push** (Android, ordinateur, iPhone avec iOS 16.4 ou plus si l'app est ajoutée à l'écran d'accueil). Pour éviter les fausses alertes, un « retour en stock » n'est compté que si le dernier statut connu était « rupture » ou « inconnu ».
- **Pages produits surveillées** : collez l'URL d'un produit chez une enseigne. Le produit est identifié automatiquement, puis la page est revérifiée toutes les 30 min.
- **Signalements** : stock constaté en magasin, daté et marqué comme tel.

## Architecture et choix techniques

```
pokemon-stock-finder/
├── server/                 API Node.js + TypeScript
│   └── src/
│       ├── retailers/      UN MODULE PAR ENSEIGNE (fnac.ts, cultura.ts, …) + registre index.ts
│       ├── connectors/     sources de stock : product-page (schema.org), user-reports, registry
│       ├── stores/         découverte des magasins OpenStreetMap (Overpass) + cache par zone
│       ├── catalog/        catalogue, catégories, synchronisation TCGdex
│       ├── stock/          enregistrement des observations, historique, requêtes et filtres
│       ├── alerts/         moteur d'alertes + Web Push (VAPID)
│       ├── jobs/           planificateur (vérifications périodiques)
│       ├── lib/            client HTTP « poli » (cache, robots.txt, délai par domaine), géo
│       ├── routes/         API REST
│       └── demo/           données de démonstration (fictives, marquées)
├── web/                    interface React + Vite (PWA)
│   ├── public/sw.js        service worker (réception des notifications push)
│   └── src/pages/          Accueil, Carte, Recherche, Produit, Favoris, Alertes, Paramètres
└── docs/SOURCES.md         étude détaillée des sources de stock
```

| Besoin | Choix | Pourquoi |
|---|---|---|
| Backend | **Node.js + TypeScript + Fastify** | Un seul langage du front au back. Fastify est rapide, validé et léger. |
| Validation | **zod** | Les entrées de l'API sont typées et vérifiées. |
| Base de données | **SQLite** (better-sqlite3, mode WAL) | Aucun serveur à installer, transactions, largement suffisant pour un usage personnel ou petit groupe. Le schéma est simple à migrer vers PostgreSQL/PostGIS si l'app grandit. |
| Historique | Table `stock_observations` (tout l'historique) + `stock_current` (dernier état) | Audit des sources, détection des retours en stock, futures courbes de prix. |
| Magasins | **OpenStreetMap / Overpass** | Données ouvertes et gratuites, couvrant toutes les enseignes et les indépendants. |
| Stock en ligne | **Données structurées schema.org** | Standard publié par les marchands, plus stable qu'un scraping HTML. |
| Cache et politesse | Cache SQLite, robots.txt, 10 s par domaine, file d'attente par domaine | Ne pas surcharger les sites. |
| Carte | **Leaflet** + react-leaflet, fond OpenStreetMap assombri | Libre, léger, rendu canvas pour des milliers de points. |
| Frontend | **React 18 + Vite + TypeScript**, CSS sur mesure | Rapide, responsive, thème sombre aux couleurs Pokémon (jaune, rouge, bleu). |
| Notifications | **Web Push (VAPID)** + service worker | Standard, gratuit, sans service tiers. Clés générées au premier lancement. |
| Tests | **Vitest** + faux réseau | Les connecteurs sont testés sur des pages types, sans dépendre d'Internet. |

## Ajouter une enseigne ou un connecteur

1. Créez `server/src/retailers/mon-enseigne.ts` :

```ts
import type { RetailerDefinition } from './types.js';
export const monEnseigne: RetailerDefinition = {
  id: 'mon-enseigne',
  name: 'Mon Enseigne',
  color: '#123456',
  domains: ['mon-enseigne.fr'],              // reconnaissance des URL produits
  physicalStores: true,
  osm: { brand: '^mon enseigne', name: '^mon enseigne' }, // reconnaissance OSM
  searchUrl: (q) => `https://www.mon-enseigne.fr/recherche?q=${encodeURIComponent(q)}`,
  stock: { online: 'product-page', store: 'user-reports', notes: '…' },
  // Le jour où une API officielle ou partenaire existe :
  // storeStockConnector: { id: 'mon-enseigne-stock', description: '…', async check(ctx, product, stores) { return [/* Observation[] */]; } },
};
```

2. Ajoutez-la dans `server/src/retailers/index.ts` (tableau `RETAILERS`).

Un `storeStockConnector` est automatiquement exécuté par le planificateur pour les produits ayant une alerte active, sur les magasins de l'enseigne situés dans le rayon de l'alerte. Il passe par `ctx.http` (cache, robots.txt, délais).

## Configuration (variables d'environnement)

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | 8787 | Port HTTP |
| `DATA_DIR` | `./data` | Base SQLite et clés VAPID |
| `CHECK_INTERVAL_MIN` | 30 | Fréquence de revérification d'une page produit |
| `PER_HOST_DELAY_SEC` | 10 | Délai minimum entre deux requêtes vers un même site |
| `HTTP_CACHE_TTL_MIN` | 15 | Durée du cache HTTP |
| `STORES_TTL_DAYS` | 14 | Durée de validité du cache des magasins OSM |
| `OVERPASS_URL`, `NOMINATIM_URL`, `TCGDEX_URL` | services publics | Possibilité d'utiliser vos propres instances |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | générées | Clés Web Push |

## Limites connues (honnêtes)

- **Pas de stock magasin automatique pour l'instant** : aucune enseigne n'offre d'API publique (voir [docs/SOURCES.md](docs/SOURCES.md)). Le stock magasin vient des signalements, le stock en ligne des pages produits. L'architecture est prête pour brancher une vraie source.
- Les sites protégés par un anti-robot (Fnac, Amazon…) peuvent refuser les vérifications. L'app affiche alors « Stock inconnu » avec la raison.
- Le catalogue de départ couvre les produits majeurs jusqu'à fin 2025. Les nouveautés s'ajoutent en un clic, ou automatiquement en collant l'URL d'une page produit.
- Application mono-utilisateur, sans authentification : à héberger pour soi, ou derrière une protection d'accès.

---
Application non officielle, sans lien avec Nintendo, The Pokémon Company, Creatures, GAME FREAK ou les enseignes citées. Données © contributeurs OpenStreetMap (ODbL), fond de carte © OpenStreetMap, extensions © TCGdex.
