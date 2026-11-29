export function Stars({ value, size = 14 }: { value?: number; size?: number }) {
  if (value == null) return <span className="muted small">noch keine Bewertung</span>;
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className="stars" style={{ fontSize: size }} aria-label={`${value.toFixed(1)} von 5 Sternen`}>
      <span className="stars-bg">★★★★★</span>
      <span className="stars-fg" style={{ width: `${pct}%` }}>★★★★★</span>
    </span>
  );
}

export const SOURCE_LABEL: Record<string, string> = { google: 'Google', yelp: 'Yelp', foursquare: 'Foursquare', tripadvisor: 'Tripadvisor', osm: 'OSM', community: 'Community' };
