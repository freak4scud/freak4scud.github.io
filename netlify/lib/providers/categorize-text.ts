import type { CategoryId } from '../../../shared/types';

/** Maps free-text category names (Foursquare, Tripadvisor) onto the app's categories. */
export function categorizeText(names: string[]): { category: CategoryId; kind?: string } {
  const all = names.join(' ').toLowerCase();
  const kind = names[0];
  if (/pub|bar|brewer|beer|brauerei|kneipe|cocktail|wine bar|weinbar|nightclub|biergarten/.test(all)) return { category: 'kneipen', kind };
  if (/bakery|bäckerei|café|cafe|coffee|kaffee|dessert|ice cream|eis|patisserie|konditorei/.test(all)) return { category: 'cafes', kind };
  if (/supermarket|grocery|market|store|shop|laden|kiosk|liquor|beverage|getränke|deli|organic|bio/.test(all)) return { category: 'einkaufen', kind };
  if (/restaurant|food|imbiss|pizza|burger|sushi|kebab|döner|steak|diner|bistro|grill|kitchen|küche/.test(all)) return { category: 'restaurants', kind };
  return { category: 'sonstiges', kind };
}
