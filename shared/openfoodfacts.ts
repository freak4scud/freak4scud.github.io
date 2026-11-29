import type { Place } from './types';
import type { Intent } from './intents';

/**
 * Open Food Facts (offene Produktdatenbank, ODbL): Welche Ladenketten führen Produkte zum Suchbegriff?
 * Liefert keine Orte, sondern reichert Läden dieser Ketten in der Trefferliste an.
 */
export interface OffProduct {
  product_name?: string;
  brands?: string;
  stores?: string;
}

/** Bekannte Ketten: Anzeigename + Muster für Ladennamen und das OFF-Feld "stores". */
export const CHAINS: [string, RegExp][] = [
  ['REWE', /\brewe\b/i],
  ['EDEKA', /\bedeka\b|\be\s?center\b|\bmarktkauf\b/i],
  ['Lidl', /\blidl\b/i],
  ['Aldi', /\baldi\b/i],
  ['Kaufland', /\bkaufland\b/i],
  ['Penny', /\bpenny\b/i],
  ['Netto', /\bnetto\b/i],
  ['Norma', /\bnorma\b/i],
  ['Globus', /\bglobus\b/i],
  ['tegut', /\btegut\b/i],
  ['dm', /^dm\b|\bdm[- ]drogerie/i],
  ['Rossmann', /\brossmann\b/i],
  ['Alnatura', /\balnatura\b/i],
  ["denn's", /\bdenn'?s\b/i],
  ['Bio Company', /\bbio ?company\b/i],
  ['Basic', /^basic\b/i],
  ['Metro', /\bmetro\b/i],
  ['Hit', /^hit\b/i],
];

/** OFF-Label je Ernährungsform (für Suche nach Label statt Freitext). */
const DIET_LABELS: Record<string, string> = {
  glutenfrei: 'en:no-gluten',
  laktosefrei: 'en:no-lactose',
  vegan: 'en:vegan',
  vegetarisch: 'en:vegetarian',
  halal: 'en:halal',
  koscher: 'en:kosher',
};

/** URL der OFF-Suche (nur Produkte in Deutschland, nur die Felder, die wir brauchen). */
export function offSearchUrl(intent: Intent, q: string): string | null {
  if (intent.kind === 'generic' && !q.trim()) return null;
  const p = new URLSearchParams({
    action: 'process',
    json: '1',
    page_size: '100',
    fields: 'product_name,brands,stores',
    tagtype_0: 'countries',
    tag_contains_0: 'contains',
    tag_0: 'germany',
  });
  const label = intent.kind === 'diet' ? DIET_LABELS[intent.id] : undefined;
  if (label) {
    p.set('tagtype_1', 'labels');
    p.set('tag_contains_1', 'contains');
    p.set('tag_1', label);
  } else {
    p.set('search_terms', intent.kind === 'product' ? intent.label : q.trim());
    p.set('search_simple', '1');
  }
  return `https://world.openfoodfacts.org/cgi/search.pl?${p}`;
}

/** Zählt, wie viele Produkte je Kette laut OFF erhältlich sind. */
export function chainCounts(products: OffProduct[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const pr of products) {
    const stores = (pr.stores ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const seen = new Set<string>();
    for (const s of stores) for (const [name, re] of CHAINS) if (re.test(s)) seen.add(name);
    for (const n of seen) out.set(n, (out.get(n) ?? 0) + 1);
  }
  return out;
}

/** Läden einer Kette, die laut OFF passende Produkte führt, bekommen einen Hinweis (und mindestens „Könnte es geben“). */
export function enrichWithOff(places: Place[], counts: Map<string, number> | null | undefined): Place[] {
  if (!counts || counts.size === 0) return places;
  return places.map((pl) => {
    if (pl.category !== 'einkaufen') return pl;
    const chain = CHAINS.find(([name, re]) => counts.has(name) && re.test(pl.name));
    if (!chain) return pl;
    const n = counts.get(chain[0])!;
    const reason = `Laut Open Food Facts bei ${chain[0]} erhältlich (${n} ${n === 1 ? 'Produkt' : 'Produkte'})`;
    if (pl.match.reasons.includes(reason)) return pl;
    return { ...pl, match: { level: pl.match.level, reasons: [...pl.match.reasons, reason] } };
  });
}
