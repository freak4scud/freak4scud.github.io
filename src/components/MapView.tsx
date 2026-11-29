import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Place } from '../../shared/types';
import { CATEGORIES } from '../../shared/categories';
import { MAX_RADIUS, MIN_RADIUS, formatRadius, snapRadius } from '../../shared/radius';
import { iconSvg, type IconName } from './Icon';

interface Props {
  places: Place[];
  center: { lat: number; lon: number };
  radiusM: number;
  onOpen: (p: Place) => void;
  /** Called when the person wants to search the visible map area. */
  onSearchArea: (a: { lat: number; lon: number; radiusM: number }) => void;
}

export function MapView({ places, center, radiusM, onOpen, onSearchArea }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const programmatic = useRef(false);
  const [area, setArea] = useState<{ lat: number; lon: number; radiusM: number } | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true }).setView([center.lat, center.lon], 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on('moveend', () => {
      if (programmatic.current) {
        programmatic.current = false;
        return;
      }
      const b = m.getBounds();
      const c = m.getCenter();
      // Radius = distance from the centre to the nearer edge, snapped to the slider steps.
      const half = Math.min(c.distanceTo(L.latLng(b.getNorth(), c.lng)), c.distanceTo(L.latLng(c.lat, b.getEast())));
      const r = snapRadius(Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, half)));
      setArea({ lat: c.lat, lon: c.lng, radiusM: r });
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    setArea(null);
    const circle = L.circle([center.lat, center.lon], { radius: radiusM, color: '#e7a77c', weight: 2, fillColor: '#f6c9a3', fillOpacity: 0.08, interactive: false }).addTo(g);
    L.circleMarker([center.lat, center.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2b7cff', fillOpacity: 1 }).addTo(g).bindTooltip('Suchmittelpunkt');
    for (const p of places) {
      const icon = (CATEGORIES.find((c) => c.id === p.category)?.icon ?? 'pin') as IconName;
      const mk = L.marker([p.lat, p.lon], {
        icon: L.divIcon({ className: `pin pin-${p.match.level}`, html: `<span>${iconSvg(icon, 17)}</span>`, iconSize: [34, 34], iconAnchor: [17, 34] }),
        title: p.name,
      });
      mk.on('click', () => onOpen(p));
      mk.addTo(g);
    }
    programmatic.current = true;
    m.invalidateSize();
    m.fitBounds(circle.getBounds(), { padding: [12, 12] });
  }, [places, center.lat, center.lon, radiusM]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      {area && (
        <button className="btn primary map-search" onClick={() => { onSearchArea(area); setArea(null); }}>
          Hier suchen · {formatRadius(area.radiusM)}
        </button>
      )}
    </div>
  );
}
