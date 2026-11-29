import type { CategoryId } from './types';

export const CATEGORIES: { id: CategoryId; label: string; icon: string }[] = [
  { id: 'kneipen', label: 'Kneipen & Bars', icon: 'beer' },
  { id: 'restaurants', label: 'Restaurants & Imbiss', icon: 'restaurant' },
  { id: 'cafes', label: 'Cafés & Bäckereien', icon: 'cafe' },
  { id: 'einkaufen', label: 'Einkaufen', icon: 'cart' },
  { id: 'sonstiges', label: 'Sonstiges', icon: 'pin' },
];

const OSM_KIND: Record<string, [CategoryId, string]> = {
  'amenity=pub': ['kneipen', 'Kneipe'],
  'amenity=bar': ['kneipen', 'Bar'],
  'amenity=biergarten': ['kneipen', 'Biergarten'],
  'amenity=nightclub': ['kneipen', 'Club'],
  'amenity=restaurant': ['restaurants', 'Restaurant'],
  'amenity=fast_food': ['restaurants', 'Imbiss'],
  'amenity=food_court': ['restaurants', 'Food Court'],
  'amenity=cafe': ['cafes', 'Café'],
  'amenity=ice_cream': ['cafes', 'Eisdiele'],
  'shop=bakery': ['cafes', 'Bäckerei'],
  'shop=pastry': ['cafes', 'Konditorei'],
  'shop=confectionery': ['cafes', 'Süßwaren'],
  'shop=supermarket': ['einkaufen', 'Supermarkt'],
  'shop=convenience': ['einkaufen', 'Laden'],
  'shop=kiosk': ['einkaufen', 'Kiosk'],
  'shop=beverages': ['einkaufen', 'Getränkemarkt'],
  'shop=alcohol': ['einkaufen', 'Spirituosen'],
  'shop=wine': ['einkaufen', 'Weinhandlung'],
  'shop=health_food': ['einkaufen', 'Reformhaus/Bioladen'],
  'shop=organic': ['einkaufen', 'Bioladen'],
  'shop=deli': ['einkaufen', 'Feinkost'],
  'shop=greengrocer': ['einkaufen', 'Obst & Gemüse'],
  'shop=butcher': ['einkaufen', 'Metzgerei'],
  'shop=chemist': ['einkaufen', 'Drogerie'],
  'shop=department_store': ['einkaufen', 'Kaufhaus'],
  'shop=coffee': ['einkaufen', 'Kaffeehandel'],
  'shop=tea': ['einkaufen', 'Teeladen'],
  'shop=farm': ['einkaufen', 'Hofladen'],
  'shop=frozen_food': ['einkaufen', 'Tiefkühlkost'],
  'craft=brewery': ['kneipen', 'Brauerei'],
};

export function categorizeOsm(tags: Record<string, string>): { category: CategoryId; kind?: string } {
  for (const k of ['amenity', 'shop', 'craft']) {
    const v = tags[k];
    if (!v) continue;
    const hit = OSM_KIND[`${k}=${v}`];
    if (hit) return { category: hit[0], kind: hit[1] };
    if (k === 'shop') return { category: 'einkaufen', kind: 'Geschäft' };
  }
  return { category: 'sonstiges' };
}

const GOOGLE_TYPES: [string, CategoryId, string][] = [
  ['pub', 'kneipen', 'Kneipe'],
  ['bar', 'kneipen', 'Bar'],
  ['night_club', 'kneipen', 'Club'],
  ['bakery', 'cafes', 'Bäckerei'],
  ['cafe', 'cafes', 'Café'],
  ['coffee_shop', 'cafes', 'Café'],
  ['ice_cream_shop', 'cafes', 'Eisdiele'],
  ['supermarket', 'einkaufen', 'Supermarkt'],
  ['grocery_store', 'einkaufen', 'Lebensmittel'],
  ['convenience_store', 'einkaufen', 'Laden'],
  ['liquor_store', 'einkaufen', 'Getränke'],
  ['food_store', 'einkaufen', 'Lebensmittel'],
  ['store', 'einkaufen', 'Geschäft'],
  ['restaurant', 'restaurants', 'Restaurant'],
  ['fast_food_restaurant', 'restaurants', 'Imbiss'],
  ['meal_takeaway', 'restaurants', 'Imbiss'],
  ['food', 'restaurants', 'Gastronomie'],
];

export function categorizeGoogle(types: string[] = [], primary?: string): { category: CategoryId; kind?: string } {
  const all = primary ? [primary, ...types] : types;
  for (const t of all) {
    const hit = GOOGLE_TYPES.find((g) => g[0] === t || t.endsWith('_restaurant') && g[0] === 'restaurant');
    if (hit) return { category: hit[1], kind: hit[2] };
  }
  return { category: 'sonstiges' };
}

const YELP_ALIASES: [RegExp, CategoryId, string][] = [
  [/pub|bar|beer|brewer|cocktail|wine_bar/, 'kneipen', 'Bar'],
  [/bakeri|cafe|coffee|icecream|dessert|patisserie/, 'cafes', 'Café/Bäckerei'],
  [/grocery|beverage|market|organic|healthmarkets|deli|convenience|shopping/, 'einkaufen', 'Geschäft'],
  [/.*/, 'restaurants', 'Restaurant'],
];

export function categorizeYelp(aliases: string[] = []): { category: CategoryId; kind?: string } {
  for (const a of aliases) {
    for (const [re, cat, kind] of YELP_ALIASES) if (re.test(a)) return { category: cat, kind };
  }
  return { category: 'sonstiges' };
}
