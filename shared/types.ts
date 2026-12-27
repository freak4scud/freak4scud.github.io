export type CategoryId = 'einkaufen' | 'kneipen' | 'restaurants' | 'cafes' | 'sonstiges';
export type SourceId = 'osm' | 'google' | 'apify' | 'yelp' | 'foursquare' | 'tripadvisor' | 'community';

export interface SourceRating {
  source: SourceId;
  rating: number; // 0..5
  count: number;
  url?: string;
}

export interface Photo {
  url: string;
  source: SourceId;
  attribution?: string;
}

export interface Review {
  source: SourceId;
  author: string;
  rating?: number;
  text: string;
  time?: string; // ISO or relative text
  photoUrl?: string;
}

export interface Place {
  key: string; // stable id, e.g. "osm:node/123" or "google:ChIJ..."
  name: string;
  category: CategoryId;
  kind?: string; // e.g. "Pub", "Supermarkt"
  lat: number;
  lon: number;
  distanceM?: number;
  address?: string;
  phone?: string;
  website?: string;
  openingHours?: { lines?: string[]; osm?: string; openNow?: boolean };
  ratings: SourceRating[];
  combinedRating?: number;
  totalReviews: number;
  photos: Photo[];
  reviews: Review[];
  match: { level: 'confirmed' | 'likely'; reasons: string[] };
  features: string[]; // e.g. "glutenfrei", "vegan"
  sourceIds: Partial<Record<SourceId, string>>;
  score?: number;
  /** Nur bei der Suche entlang einer Strecke: zusätzliche Fahrzeit und Lage ab Start. */
  stop?: { detourS: number; alongM: number; estimated: boolean };
}

export interface RoutePoint {
  lat: number;
  lon: number;
  label: string;
}

export interface RouteInfo {
  from: RoutePoint;
  to: RoutePoint;
  /** [lat, lon] */
  line: [number, number][];
  distanceM: number;
  durationS: number;
  maxDetourMin: number;
  /** So weit links und rechts der Strecke wurde gesucht. */
  corridorM: number;
  /** Es gab mehr Treffer, als berechnet wurden: gezeigt wird eine über die Strecke verteilte Auswahl. */
  selection: boolean;
}

export interface SourceStatus {
  id: SourceId;
  ok: boolean;
  count: number;
  error?: string;
  skipped?: string;
}

export interface SearchResponse {
  query: string;
  intent: { id: string; label: string; kind: 'product' | 'diet' | 'generic' };
  center: { lat: number; lon: number };
  radiusM: number;
  fetchedAt: string;
  cached: boolean;
  sources: SourceStatus[];
  places: Place[];
  /** Hinweis für die Nutzer, z. B. wenn eine Datenquelle gerade gestört ist. */
  notice?: string;
  /** Gesetzt, wenn entlang einer Strecke statt im Umkreis gesucht wurde. */
  route?: RouteInfo;
}
