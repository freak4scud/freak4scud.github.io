import type { Place, SourceRating } from './types';
import { distanceM } from './geo';

/**
 * Combine ratings from several sources into one score.
 * Bayesian average: few reviews pull the score towards a neutral prior, so a 5.0 from
 * 2 reviews does not beat a 4.6 from 900.
 */
export function combineRatings(ratings: SourceRating[], prior = 3.8, weight = 8): number | undefined {
  const usable = ratings.filter((r) => r.count > 0 && r.rating > 0);
  if (!usable.length) return undefined;
  const n = usable.reduce((s, r) => s + r.count, 0);
  const sum = usable.reduce((s, r) => s + r.rating * r.count, 0);
  return Math.round(((prior * weight + sum) / (weight + n)) * 10) / 10;
}

const STOP = new Set(['the', 'der', 'die', 'das', 'und', 'and', 'cafe', 'café', 'bar', 'pub', 'restaurant', 'gmbh', 'bäckerei', 'baeckerei']);

export function nameTokens(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((t) => t.length > 1 && !STOP.has(t)),
  );
}

export function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.size || !tb.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.min(ta.size, tb.size);
}

export function isSamePlace(a: Place, b: Place): boolean {
  const d = distanceM(a.lat, a.lon, b.lat, b.lon);
  if (d > 150) return false;
  const sim = nameSimilarity(a.name, b.name);
  return sim >= 0.5 || (d < 20 && sim > 0);
}

/** Merge b into a (a wins for basic fields, lists are combined). */
export function mergePlace(a: Place, b: Place): Place {
  const ratings = [...a.ratings];
  for (const r of b.ratings) if (!ratings.some((x) => x.source === r.source)) ratings.push(r);
  const features = Array.from(new Set([...a.features, ...b.features]));
  const reasons = Array.from(new Set([...a.match.reasons, ...b.match.reasons]));
  return {
    ...a,
    category: a.category === 'sonstiges' ? b.category : a.category,
    kind: a.kind ?? b.kind,
    address: a.address ?? b.address,
    phone: a.phone ?? b.phone,
    website: a.website ?? b.website,
    openingHours: mergeHours(a.openingHours, b.openingHours),
    ratings,
    photos: [...a.photos, ...b.photos].slice(0, 12),
    reviews: [...a.reviews, ...b.reviews],
    features,
    match: { level: a.match.level === 'confirmed' || b.match.level === 'confirmed' ? 'confirmed' : 'likely', reasons },
    sourceIds: { ...b.sourceIds, ...a.sourceIds },
    totalReviews: 0,
  };
}

function mergeHours(a: Place['openingHours'], b: Place['openingHours']): Place['openingHours'] {
  if (!a) return b;
  if (!b) return a;
  return { lines: a.lines ?? b.lines, osm: a.osm ?? b.osm, openNow: a.openNow ?? b.openNow };
}

export function mergeAll(lists: Place[][]): Place[] {
  const out: Place[] = [];
  for (const list of lists) {
    for (const p of list) {
      const i = out.findIndex((o) => isSamePlace(o, p));
      if (i >= 0) out[i] = mergePlace(out[i], p);
      else out.push(p);
    }
  }
  return out;
}

/** Final enrichment + ranking: rating quality, confidence of the match, and distance. */
export function finalize(places: Place[], lat: number, lon: number, radiusM: number): Place[] {
  return places
    .map((p) => {
      const distance = Math.round(distanceM(lat, lon, p.lat, p.lon));
      const combinedRating = combineRatings(p.ratings);
      const totalReviews = p.ratings.reduce((s, r) => s + r.count, 0);
      const ratingPart = (combinedRating ?? 3.5) / 5; // 0..1
      const matchPart = p.match.level === 'confirmed' ? 1 : 0.55;
      const distPart = Math.max(0, 1 - distance / (radiusM * 1.2));
      const openPart = p.openingHours?.openNow === false ? 0.85 : 1;
      const score = Math.round((ratingPart * 0.4 + matchPart * 0.35 + distPart * 0.25) * openPart * 1000) / 1000;
      return { ...p, distanceM: distance, combinedRating, totalReviews, score };
    })
    .filter((p) => (p.distanceM ?? 0) <= radiusM * 1.3)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}
