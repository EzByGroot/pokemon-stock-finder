# Étude des sources de données de stock

Objectif : savoir **où sont les produits Pokémon TCG en stock en magasin physique**, sans jamais inventer de données.

## Constat général (décembre 2026)

| Type de source | Disponibilité réelle | Utilisée ? |
|---|---|---|
| API officielles de stock des enseignes | **Aucune enseigne française ne publie d'API publique de stock par magasin** (Fnac, Cultura, Micromania, Leclerc, Carrefour, Auchan, Smyths, JouéClub, King Jouet, Boulanger…). Les sites affichent parfois un stock « retrait magasin », mais via des appels internes non documentés, souvent protégés par un anti-robot (DataDome, Akamai…) et interdits par leurs CGU. | Non. Un emplacement est prévu par enseigne (`storeStockConnector`) pour brancher un accès officiel ou partenaire le jour où il existe. |
| API de partenariat / affiliation | Amazon Product Advertising API (exige un compte Partenaires actif avec des ventes), flux d'affiliation Awin/Effiliation (Fnac, Cdiscount…) : **stock en ligne uniquement**, pas par magasin, et accès sur inscription. | Pas encore : à ajouter comme connecteur si vous obtenez un accès. |
| Données structurées des pages produits (schema.org `Product`/`Offer` en JSON-LD, microdonnées, Open Graph) | Publiées par la plupart des e-commerçants pour Google Shopping. Donnent la **disponibilité en ligne** et le **prix**. Format standard et stable. | **Oui** : connecteur `product-page`. |
| Localisation des magasins | **OpenStreetMap** (API Overpass) : données ouvertes (ODbL), toutes enseignes et boutiques indépendantes, adresses, horaires. | **Oui** : connecteur `osm-overpass`. |
| Catalogue Pokémon TCG | **TCGdex** (API publique gratuite, noms français, logos des extensions). Les produits scellés (ETB, displays…) n'y figurent pas : le catalogue de départ est fourni, puis enrichi. | **Oui** : connecteur `tcgdex`. |
| Constat en magasin | La personne qui passe en magasin ou appelle sait. C'est aujourd'hui la **seule source fiable de stock magasin** pour la plupart des enseignes. | **Oui** : connecteur `user-report` (signalements datés). |
| Trackers commerciaux / Discord d'alertes | Existent (TCGRadar, serveurs Discord) mais sans API ouverte et avec des conditions d'utilisation propres. | Non. |

## Ce que fait chaque connecteur

### `osm-overpass` : magasins physiques
- Une seule requête Overpass couvre toutes les tuiles de 0,5° manquantes autour de la position. Le cache est de 14 jours par tuile, puis la recherche se fait en local (SQLite + calcul de distance).
- Le classement se fait par enseigne, d'après les tags `brand` et `name`, avec des exclusions : les formats de proximité (Carrefour City/Express, Intermarché Contact, drives…) vendent rarement du TCG.
- Les boutiques spécialisées sont reconnues par leur type (`shop=games|toys|collector|anime|comics|hobby|video_games|model`) ou par leur nom (« Pokémon », « TCG »…).

### `product-page` : stock en ligne et prix
- Pour chaque page produit surveillée : lecture du JSON-LD (y compris `@graph`, `AggregateOffer` et les variantes), puis des microdonnées, puis d'Open Graph.
- Correspondance des valeurs `availability` :
  - `InStock` → 🟢 En stock
  - `LimitedAvailability` → 🟠 Stock limité (aussi si la page indique « plus que N exemplaires »)
  - `OutOfStock`, `SoldOut` et `Discontinued` → 🔴 Rupture de stock
  - `PreOrder`, une valeur inconnue ou une page sans donnée → ⚪ Stock inconnu
- **Politesse** :
  - respect de `robots.txt` ;
  - 10 s minimum entre deux requêtes vers un même domaine ;
  - cache HTTP de 15 min ;
  - User-Agent explicite ;
  - revérification toutes les 30 min seulement.
- **Échec** (403 anti-robot, délai dépassé, robots.txt) : le statut devient « Stock inconnu » avec le message d'erreur. On ne conserve jamais un ancien « En stock » qui pourrait être faux.

### `user-report` : stock en magasin
- Le signalement est saisi depuis la carte ou la fiche produit : statut constaté, prix et note. Il est daté et affiché « Signalement en magasin ».

## Capacités par enseigne

| Enseigne | Magasins (OSM) | Stock en ligne (page produit) | Stock magasin |
|---|---|---|---|
| Micromania-Zing | ✅ | ✅ | signalements |
| Fnac | ✅ | ✅ (anti-robot fréquent → inconnu) | signalements |
| Cultura | ✅ | ✅ | signalements |
| Carrefour (hyper, Market) | ✅ | ✅ | signalements |
| E.Leclerc / Espace Culturel | ✅ | ✅ | signalements |
| Auchan | ✅ | ✅ | signalements |
| Intermarché | ✅ | – | signalements |
| Smyths Toys | ✅ | ✅ | signalements (stock magasin visible sur le site mais sans API publique) |
| JouéClub | ✅ | ✅ | signalements |
| King Jouet | ✅ | ✅ | signalements |
| Boulanger | ✅ | ✅ | signalements |
| La Grande Récré | ✅ | ✅ | signalements |
| Super U / Hyper U | ✅ | – | signalements |
| Action | ✅ | – | signalements |
| Cdiscount | – (en ligne) | ✅ | – |
| Amazon.fr | – (en ligne) | ✅ (souvent refusé → inconnu) | – |
| Pokémon Center | – (en ligne) | ✅ | – |
| Boutiques spécialisées | ✅ | ✅ si e-shop | signalements |
| Tout autre e-shop | – | ✅ (enseigne `web:<domaine>` créée automatiquement) | – |

## Pistes pour aller plus loin
1. **Accès partenaires** : demander un flux produits ou stock aux enseignes, ou passer par les plateformes d'affiliation. Une fois l'accès obtenu, implémenter `storeStockConnector` dans le module de l'enseigne : l'exécution périodique sur les produits suivis est déjà en place (`jobs/scheduler.ts`).
2. **Mode multi-utilisateurs** : partager les signalements entre plusieurs personnes (authentification, réputation des signalements) pour obtenir une vraie couverture communautaire.
3. **Navigateur sans tête** : envisageable techniquement pour les pages qui n'affichent le stock qu'en JavaScript, mais seulement si les CGU du site le permettent. Ce n'est pas fait volontairement.
