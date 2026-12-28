import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Place, RouteAlert, RouteInfo, SpeedCamera } from '../../shared/types';
import { CATEGORIES } from '../../shared/categories';
import { MAX_RADIUS, MIN_RADIUS, formatRadius, snapRadius } from '../../shared/radius';
import { iconSvg, type IconName } from './Icon';
import { GOOGLE_MAP, loadGoogleMaps } from '../lib/google';
import { distanceM } from '../../shared/geo';
import { ALERT_LABEL } from './RouteAlerts';

interface Props {
  places: Place[];
  center: { lat: number; lon: number };
  radiusM: number;
  /** Suche entlang der Strecke: zeigt die Route statt des Suchkreises. */
  route?: RouteInfo;
  alerts?: RouteAlert[];
  cameras?: SpeedCamera[];
  onOpen: (p: Place) => void;
  /** Called when the person wants to search the visible map area. */
  onSearchArea: (a: { lat: number; lon: number; radiusM: number }) => void;
}

/** Kostenlose OpenStreetMap-Karte; Google-Karte nur mit VITE_GOOGLE_MAP=1 (jede Ansicht kostet bei Google). */
export function MapView(props: Props) {
  return GOOGLE_MAP && !props.route ? <GoogleMapView {...props} /> : <LeafletMapView {...props} />;
}

const pinIcon = (p: Place) => (CATEGORIES.find((c) => c.id === p.category)?.icon ?? 'pin') as IconName;

function SearchAreaButton({ area, onSearch }: { area: { lat: number; lon: number; radiusM: number } | null; onSearch: () => void }) {
  return area ? (
    <button className="btn primary map-search" onClick={onSearch}>
      Hier suchen · {formatRadius(area.radiusM)}
    </button>
  ) : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function GoogleMapView({ places, center, radiusM, onOpen, onSearchArea }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const gm = useRef<any>(null);
  const map = useRef<any>(null);
  const overlays = useRef<any[]>([]);
  const programmatic = useRef(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [area, setArea] = useState<{ lat: number; lon: number; radiusM: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then((maps) => {
        if (cancelled || !el.current) return;
        gm.current = maps;
        const m = new maps.Map(el.current, {
          center: { lat: center.lat, lng: center.lon },
          zoom: 14,
          clickableIcons: false,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          gestureHandling: 'greedy',
        });
        m.addListener('idle', () => {
          if (programmatic.current) {
            programmatic.current = false;
            return;
          }
          const b = m.getBounds();
          const c = m.getCenter();
          if (!b || !c) return;
          const ne = b.getNorthEast();
          const half = Math.min(distanceM(c.lat(), c.lng(), ne.lat(), c.lng()), distanceM(c.lat(), c.lng(), c.lat(), ne.lng()));
          setArea({ lat: c.lat(), lon: c.lng(), radiusM: snapRadius(Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, half))) });
        });
        map.current = m;
        setReady(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const maps = gm.current;
    const m = map.current;
    if (!ready || !maps || !m) return;
    overlays.current.forEach((o) => o.setMap(null));
    overlays.current = [];
    setArea(null);
    const c = { lat: center.lat, lng: center.lon };
    const circle = new maps.Circle({ map: m, center: c, radius: radiusM, strokeColor: '#e7a77c', strokeWeight: 2, fillColor: '#f6c9a3', fillOpacity: 0.08, clickable: false });
    const me = new maps.Marker({
      map: m,
      position: c,
      title: 'Suchmittelpunkt',
      icon: { path: maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#2b7cff', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 },
      zIndex: 1000,
    });
    overlays.current.push(circle, me);
    for (const p of places) {
      const color = p.match.level === 'confirmed' ? '#2f9e6a' : '#e08a3c';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42"><path d="M17 41C17 41 2 26 2 16a15 15 0 0 1 30 0c0 10-15 25-15 25z" fill="#fff" stroke="${color}" stroke-width="2.5"/><g transform="translate(8 7)" color="#1d2b2e">${iconSvg(pinIcon(p), 18)}</g></svg>`;
      const mk = new maps.Marker({
        map: m,
        position: { lat: p.lat, lng: p.lon },
        title: p.name,
        icon: { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`, scaledSize: new maps.Size(34, 42), anchor: new maps.Point(17, 41) },
      });
      mk.addListener('click', () => onOpen(p));
      overlays.current.push(mk);
    }
    programmatic.current = true;
    m.fitBounds(circle.getBounds(), 12);
  }, [ready, places, center.lat, center.lon, radiusM]);

  if (failed) return <LeafletMapView places={places} center={center} radiusM={radiusM} onOpen={onOpen} onSearchArea={onSearchArea} />;
  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <SearchAreaButton area={area} onSearch={() => { if (area) onSearchArea(area); setArea(null); }} />
    </div>
  );
}

/** Leaflet liest Tooltip-Texte als HTML; Texte aus fremden Quellen deshalb als reinen Text einsetzen. */
function plain(text: string) {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

function LeafletMapView({ places, center, radiusM, route, alerts, cameras, onOpen, onSearchArea }: Props) {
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
    let bounds: L.LatLngBounds;
    if (route) {
      L.polyline(route.line, { color: '#fff', weight: 8, opacity: 0.8, interactive: false }).addTo(g);
      bounds = L.polyline(route.line, { color: '#2b7cff', weight: 4.5, interactive: false }).addTo(g).getBounds();
      for (const [end, name, fill] of [[route.from, 'Start', '#2b7cff'], [route.to, 'Ziel', '#24363a']] as const) {
        L.circleMarker([end.lat, end.lon], { radius: 8, color: '#fff', weight: 3, fillColor: fill, fillOpacity: 1 }).addTo(g).bindTooltip(plain(`${name}: ${end.label}`));
        bounds.extend([end.lat, end.lon]);
      }
      for (const p of places) bounds.extend([p.lat, p.lon]);
    } else {
      bounds = L.circle([center.lat, center.lon], { radius: radiusM, color: '#e7a77c', weight: 2, fillColor: '#f6c9a3', fillOpacity: 0.08, interactive: false }).addTo(g).getBounds();
      L.circleMarker([center.lat, center.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2b7cff', fillOpacity: 1 }).addTo(g).bindTooltip('Suchmittelpunkt');
    }
    for (const p of places) {
      const icon = pinIcon(p);
      const mk = L.marker([p.lat, p.lon], {
        icon: L.divIcon({ className: `pin pin-${p.match.level}`, html: `<span>${iconSvg(icon, 17)}</span>`, iconSize: [34, 34], iconAnchor: [17, 34] }),
        title: p.name,
      });
      mk.on('click', () => onOpen(p));
      mk.addTo(g);
    }
    programmatic.current = true;
    m.invalidateSize();
    m.fitBounds(bounds, { padding: route ? [36, 36] : [12, 12] });
  }, [places, center.lat, center.lon, radiusM, route]);

  // Eigene Ebene, damit nachgeladene Meldungen den Kartenausschnitt nicht verschieben.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const g = L.layerGroup().addTo(m);
    const sign = (lat: number, lon: number, cls: string, char: string, text: string) =>
      L.marker([lat, lon], { icon: L.divIcon({ className: `sign ${cls}`, html: char, iconSize: [24, 24] }), alt: text }).bindTooltip(plain(text), { className: 'sign-tip' }).addTo(g);
    for (const a of alerts ?? []) sign(a.lat, a.lon, `sign-${a.kind}`, '!', `${ALERT_LABEL[a.kind]}: ${a.title}`);
    for (const c of cameras ?? []) sign(c.lat, c.lon, 'sign-blitzer', 'B', `Blitzer (${c.mobile ? 'zeitweise' : 'fest'})${c.text ? `: ${c.text}` : ''}`);
    return () => {
      g.remove();
    };
  }, [alerts, cameras]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <SearchAreaButton area={route ? null : area} onSearch={() => { if (area) onSearchArea(area); setArea(null); }} />
    </div>
  );
}
