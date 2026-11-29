/**
 * Maps what the user types ("Guinness", "glutenfrei") to a search plan for every data source.
 * New intents can be added here without touching the providers.
 */
export interface Intent {
  id: string;
  label: string;
  kind: 'product' | 'diet' | 'generic';
  synonyms: string[];
  /** Overpass tag filters; each entry becomes one `nwr<filter>(around:...)` statement. */
  osmFilters: string[];
  /** Returns reasons when the OSM tags confirm the item is really offered there. */
  confirm: (tags: Record<string, string>) => string[];
  /** Optional "probably offered" hint when not confirmed (e.g. Irish pub → Guinness likely). */
  hint?: (tags: Record<string, string>) => string | undefined;
  /** Feature label added to confirmed places (e.g. "glutenfrei"). */
  feature?: string;
  googleQuery: string;
  yelpTerm: string;
}

const yes = (v?: string) => v === 'yes' || v === 'only' || v === 'limited';
const has = (v: string | undefined, re: RegExp) => !!v && re.test(v);
const nameHas = (t: Record<string, string>, re: RegExp) =>
  has(t.name, re) || has(t.brand, re) || has(t.description, re);

function dietIntent(id: string, label: string, osmKey: string, synonyms: string[], google: string, yelp: string): Intent {
  return {
    id,
    label,
    kind: 'diet',
    synonyms,
    feature: label.toLowerCase(),
    osmFilters: [`["diet:${osmKey}"~"^(yes|only|limited)$"]`],
    confirm: (t) => {
      const v = t[`diet:${osmKey}`];
      if (v === 'only') return [`ausschließlich ${label.toLowerCase()}`];
      if (v === 'limited') return [`teilweise ${label.toLowerCase()}`];
      if (yes(v)) return [`${label} laut OpenStreetMap`];
      return [];
    },
    googleQuery: google,
    yelpTerm: yelp,
  };
}

const BEER_PLACES = `["amenity"~"^(pub|bar|biergarten)$"]`;
const DRINK_SHOPS = `["shop"~"^(beverages|alcohol|supermarket|kiosk)$"]`;

export const INTENTS: Intent[] = [
  {
    id: 'guinness',
    label: 'Guinness',
    kind: 'product',
    synonyms: ['guinness', 'stout', 'irish stout', 'dunkles irisches bier'],
    osmFilters: [BEER_PLACES, DRINK_SHOPS, `["cuisine"~"irish",i]`, `["brewery"~"guinness",i]`, `["amenity"~"^(restaurant|cafe|fast_food)$"]["name"~"irish|celtic|shamrock|dubliner|galway|kilkenny|guinness",i]`],
    // "Gesichert" only when Guinness itself is recorded for the place.
    confirm: (t) => {
      const r: string[] = [];
      if (has(t.brewery, /guinness/i)) r.push('Guinness im Ausschank');
      if (t['drink:guinness'] && t['drink:guinness'] !== 'no') r.push('Guinness laut OpenStreetMap');
      if (nameHas(t, /guinness/i)) r.push('Guinness in Name oder Beschreibung');
      return r;
    },
    hint: (t) =>
      has(t.cuisine, /irish/i) || nameHas(t, /irish|celtic|shamrock|dubliner|galway|kilkenny/i) ? 'Irish Pub – Guinness sehr wahrscheinlich' : undefined,
    googleQuery: 'Guinness',
    yelpTerm: 'guinness irish pub',
  },
  {
    id: 'bier',
    label: 'Bier',
    kind: 'product',
    synonyms: ['bier', 'beer', 'craft beer', 'craftbeer', 'pils', 'weizen', 'ipa'],
    osmFilters: [BEER_PLACES, `["craft"="brewery"]`, `["shop"~"^(beverages|alcohol)$"]`],
    confirm: (t) => (t.craft === 'brewery' || t.microbrewery === 'yes' ? ['Eigene Brauerei'] : t.brewery ? [`Bier: ${t.brewery}`] : []),
    googleQuery: 'Craft Beer Bar',
    yelpTerm: 'beer',
  },
  {
    id: 'wein',
    label: 'Wein',
    kind: 'product',
    synonyms: ['wein', 'wine', 'weinbar', 'rotwein', 'weißwein', 'weisswein'],
    osmFilters: [`["shop"="wine"]`, `["amenity"="bar"]["name"~"wein|wine|vino",i]`, `["amenity"="restaurant"]["cuisine"~"wine",i]`],
    confirm: (t) => (t.shop === 'wine' ? ['Weinhandlung'] : nameHas(t, /wein|wine|vino/i) ? ['Weinbar'] : []),
    googleQuery: 'Weinbar',
    yelpTerm: 'wine bar',
  },
  {
    id: 'cocktail',
    label: 'Cocktails',
    kind: 'product',
    synonyms: ['cocktail', 'cocktails', 'drinks', 'gin tonic', 'mojito', 'aperol'],
    osmFilters: [`["amenity"="bar"]`, `["amenity"~"^(pub|nightclub)$"]["cocktails"="yes"]`],
    confirm: (t) => (t.cocktails === 'yes' || nameHas(t, /cocktail/i) ? ['Cocktailbar'] : []),
    googleQuery: 'Cocktailbar',
    yelpTerm: 'cocktail bar',
  },
  {
    id: 'kaffee',
    label: 'Kaffee',
    kind: 'product',
    synonyms: ['kaffee', 'coffee', 'espresso', 'cappuccino', 'flat white', 'latte'],
    osmFilters: [`["amenity"="cafe"]`, `["shop"="coffee"]`],
    confirm: (t) => (t.shop === 'coffee' || has(t.cuisine, /coffee/i) ? ['Kaffee-Spezialist'] : []),
    googleQuery: 'Café Specialty Coffee',
    yelpTerm: 'coffee',
  },
  {
    id: 'eis',
    label: 'Eis',
    kind: 'product',
    synonyms: ['eis', 'eiscreme', 'gelato', 'ice cream', 'eisdiele'],
    osmFilters: [`["amenity"="ice_cream"]`, `["cuisine"~"ice_cream",i]`],
    confirm: (t) => (t.amenity === 'ice_cream' || has(t.cuisine, /ice_cream/) ? ['Eisdiele'] : []),
    googleQuery: 'Eisdiele',
    yelpTerm: 'ice cream',
  },
  {
    id: 'pommes',
    label: 'Pommes',
    kind: 'product',
    synonyms: ['pommes', 'pommes frites', 'fritten', 'frites', 'french fries', 'fries', 'pommesbude', 'frittenbude'],
    osmFilters: [
      `["cuisine"~"french_fries|chips|friterie|frites",i]`,
      `["name"~"pommes|fritten|frites|fries|friterie",i]`,
      `["amenity"="fast_food"]["cuisine"~"burger|kebab|sausage|currywurst|german|regional|fish_and_chips|chicken",i]`,
      `["amenity"="fast_food"][!"cuisine"]`,
    ],
    confirm: (t) =>
      has(t.cuisine, /french_fries|chips|friterie|frites/i) ? ['Pommes laut OpenStreetMap'] : nameHas(t, /pommes|fritten|frites|fries|friterie/i) ? ['Pommes im Namen'] : [],
    hint: (t) => (t.amenity === 'fast_food' ? 'Imbiss – Pommes gibt es hier meistens' : undefined),
    googleQuery: 'Pommes frites',
    yelpTerm: 'french fries',
  },
  ...['pizza', 'sushi', 'burger', 'kebab', 'ramen', 'tacos', 'curry', 'pasta', 'steak'].map((c): Intent => ({
    id: c,
    label: c === 'kebab' ? 'Döner/Kebab' : c[0].toUpperCase() + c.slice(1),
    kind: 'product',
    synonyms: c === 'kebab' ? ['kebab', 'döner', 'doener', 'dürüm'] : [c],
    osmFilters: [`["cuisine"~"${c}",i]`, `["name"~"${c === 'kebab' ? 'döner|doner|kebab' : c}",i]`],
    confirm: (t) => (has(t.cuisine, new RegExp(c, 'i')) ? [`Küche: ${t.cuisine.replace(/_/g, ' ')}`] : nameHas(t, new RegExp(c, 'i')) ? ['Im Namen'] : []),
    googleQuery: c === 'kebab' ? 'Döner' : c,
    yelpTerm: c,
  })),
  dietIntent('glutenfrei', 'Glutenfrei', 'gluten_free', ['glutenfrei', 'gluten free', 'gluten-free', 'ohne gluten', 'zöliakie', 'zoeliakie', 'celiac'], 'glutenfrei', 'gluten free'),
  dietIntent('laktosefrei', 'Laktosefrei', 'lactose_free', ['laktosefrei', 'lactose free', 'ohne laktose', 'laktoseintoleranz'], 'laktosefrei', 'lactose free'),
  dietIntent('vegan', 'Vegan', 'vegan', ['vegan', 'pflanzlich', 'plant based'], 'vegan', 'vegan'),
  dietIntent('vegetarisch', 'Vegetarisch', 'vegetarian', ['vegetarisch', 'vegetarian', 'veggie'], 'vegetarisch', 'vegetarian'),
  dietIntent('halal', 'Halal', 'halal', ['halal'], 'halal', 'halal'),
  dietIntent('koscher', 'Koscher', 'kosher', ['koscher', 'kosher'], 'koscher', 'kosher'),
];

export const DIET_INTENTS = INTENTS.filter((i) => i.kind === 'diet');

const norm = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ß ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Escape a user string for use inside an Overpass regex literal. */
export function overpassRegex(s: string): string {
  return s.replace(/[\\"^$.|?*+()[\]{}]/g, '\\$&');
}

export function resolveIntent(query: string): Intent {
  const q = norm(query);
  if (!q) throw new Error('Leere Suche');
  for (const intent of INTENTS) {
    if (intent.synonyms.some((s) => norm(s) === q)) return intent;
  }
  for (const intent of INTENTS) {
    if (intent.synonyms.some((s) => q.includes(norm(s)) && norm(s).length >= 4)) return intent;
  }
  const raw = query.trim().slice(0, 60);
  const re = overpassRegex(raw);
  const reTest = new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  return {
    id: `q:${q}`,
    label: raw,
    kind: 'generic',
    synonyms: [q],
    osmFilters: [`["name"~"${re}",i]`, `["cuisine"~"${re}",i]`, `["brand"~"${re}",i]`, `["description"~"${re}",i]`],
    confirm: (t) => (nameHas(t, reTest) || has(t.cuisine, reTest) ? ['Treffer in Name oder Beschreibung'] : []),
    googleQuery: raw,
    yelpTerm: raw,
  };
}

/** Extra diet filters (from preferences) narrow any search: "Pizza" + glutenfrei. */
export function dietFeatures(tags: Record<string, string>): string[] {
  return DIET_INTENTS.filter((d) => d.confirm(tags).length > 0).map((d) => d.label);
}
