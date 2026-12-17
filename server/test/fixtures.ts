export const jsonLdInStock = `<!doctype html><html><head><title>ETB</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Coffret Dresseur d'Élite Écarlate et Violet – Aventures Ensemble","image":["https://shop.example/etb.jpg"],"gtin13":"0820650558498",
"offers":{"@type":"Offer","price":"54.99","priceCurrency":"EUR","availability":"https://schema.org/InStock"}}</script></head><body>ETB</body></html>`;

export const jsonLdOutOfStock = jsonLdInStock.replace('InStock', 'OutOfStock');

export const jsonLdGraphAggregate = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Product","name":"Display Rivalités Destinées","offers":{"@type":"AggregateOffer","lowPrice":189.9,"priceCurrency":"EUR","offers":[{"@type":"Offer","price":199.9,"availability":"OutOfStock"},{"@type":"Offer","price":189.9,"availability":"http://schema.org/LimitedAvailability"}]}}]}</script></head><body></body></html>`;

export const jsonLdPreorder = jsonLdInStock.replace('InStock', 'PreOrder');
export const jsonLdLimitedText = jsonLdInStock.replace('<body>ETB</body>', '<body>Vite ! Plus que 2 exemplaires en stock</body>');

export const microdata = `<html><body><div itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Booster Méga-Évolution</h1>
<div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="5,99"><meta itemprop="priceCurrency" content="EUR"><link itemprop="availability" href="https://schema.org/OutOfStock"></div></div></body></html>`;

export const openGraph = `<html><head><meta property="og:title" content="Pokébox"><meta property="product:availability" content="in stock"><meta property="product:price:amount" content="24.90"></head><body></body></html>`;

export const noData = `<html><head><title>Page</title></head><body>Bonjour</body></html>`;

export const overpassResponse = {
  elements: [
    { type: 'node', id: 1, lat: 48.86, lon: 2.35, tags: { shop: 'video_games', brand: 'Micromania-Zing', name: 'Micromania-Zing Châtelet', 'addr:street': 'Rue de Rivoli', 'addr:housenumber': '10', 'addr:postcode': '75001', 'addr:city': 'Paris' } },
    { type: 'way', id: 2, center: { lat: 48.87, lon: 2.36 }, tags: { shop: 'supermarket', brand: 'Carrefour City', name: 'Carrefour City' } },
    { type: 'way', id: 3, center: { lat: 48.9, lon: 2.4 }, tags: { shop: 'supermarket', brand: 'Carrefour', name: 'Carrefour Aubervilliers' } },
    { type: 'node', id: 4, lat: 48.85, lon: 2.34, tags: { shop: 'games', name: 'Le Repaire du Joueur' } },
    { type: 'node', id: 5, lat: 48.85, lon: 2.33, tags: { shop: 'bakery', name: 'Boulangerie Dupont' } },
    { type: 'node', id: 6, lat: 48.95, lon: 2.3, tags: { shop: 'supermarket', brand: 'E.Leclerc', name: 'E.Leclerc' } },
    { type: 'node', id: 7, lat: 48.95, lon: 2.31, tags: { shop: 'supermarket', brand: 'E.Leclerc Drive', name: 'E.Leclerc Drive' } },
    { type: 'node', id: 8, lat: 48.84, lon: 2.37, tags: { shop: 'books', name: 'Fnac Bastille' } },
    { type: 'node', id: 9, lat: 50.5, lon: 3.0, tags: { shop: 'toys', brand: 'King Jouet', name: 'King Jouet Lille' } },
  ],
};

/** Faux réseau : route les URL vers des réponses préparées. */
export function fakeFetch(routes: Record<string, () => { status?: number; body: string | object }>) {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    if (!key) return new Response('not found', { status: 404 });
    const r = routes[key]();
    const body = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    return new Response(body, { status: r.status ?? 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/html' : 'application/json' } });
  }) as typeof fetch;
  return { fn, calls };
}
