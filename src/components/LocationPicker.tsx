import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Icon } from './Icon';
import { gpsLocation, gpsPermission, reverseLabel, searchAddress, type GpsState, type Loc, type LocMode } from '../lib/location';
import type { Prefs } from '../lib/prefs';

interface Props {
  current: Loc | null;
  mode: LocMode;
  prefs: Prefs;
  update: (p: Partial<Prefs>) => void;
  onPick: (loc: Loc, mode: LocMode) => void;
  onClose: () => void;
}

const LINE: Record<string, string> = {
  gps: '<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="8"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
};
const Line = ({ name }: { name: string }) => (
  <svg className="ico" viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: LINE[name] }} />
);

const GPS_TEXT: Record<GpsState, string> = {
  granted: 'Erlaubt – dein Standort wird bei jedem Start neu bestimmt.',
  prompt: 'Dein Browser fragt einmal nach, ob du den Standort teilen willst.',
  denied: 'Blockiert. Erlaube den Standort in den Browser-Einstellungen (Schloss-Symbol neben der Adresse → Standort → Zulassen) oder wähle unten einen Ort.',
  unsupported: 'Dieses Gerät kann keinen Standort bestimmen. Wähle unten einen Ort.',
};

export function LocationPicker({ current, mode, prefs, update, onPick, onClose }: Props) {
  const [gps, setGps] = useState<GpsState>('prompt');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Loc[] | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [saveName, setSaveName] = useState('');

  useEffect(() => {
    gpsPermission().then(setGps);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function useGps() {
    setBusy(true);
    setErr('');
    try {
      const loc = await gpsLocation();
      setGps('granted');
      onPick(loc, 'gps');
    } catch (e: any) {
      setErr(e.message);
      gpsPermission().then(setGps);
    } finally {
      setBusy(false);
    }
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const r = await searchAddress(q.trim());
      setHits(r);
      if (!r.length) setErr('Nichts gefunden. Versuch es mit Stadt und Straße, z. B. „Köln, Venloer Straße“.');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  function savePlace() {
    if (!current || !saveName.trim()) return;
    const name = saveName.trim();
    update({ savedPlaces: [...prefs.savedPlaces.filter((p) => p.name.toLowerCase() !== name.toLowerCase()), { name, ...current }] });
    setSaveName('');
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet loc-sheet" role="dialog" aria-modal="true" aria-label="Standort wählen" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div>
            <h2>Standort wählen</h2>
            {current && <p className="muted small loc-now"><Icon name="pin" size={14} /> Aktuell: <b>{current.label}</b>{mode === 'gps' ? ' (GPS)' : ''}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="close" /></button>
        </div>

        <button className="loc-option" onClick={useGps} disabled={busy || gps === 'unsupported'}>
          <span className="loc-option-icon"><Line name="gps" /></span>
          <span>
            <b>Meinen Standort verwenden (GPS)</b>
            <span className="muted small">{GPS_TEXT[gps]}</span>
          </span>
        </button>

        <form className="loc-option loc-search" onSubmit={search}>
          <span className="loc-option-icon"><Line name="search" /></span>
          <span className="grow">
            <b>Adresse oder Ort eingeben</b>
            <span className="row">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="z. B. Köln Ehrenfeld oder Venloer Str. 1" aria-label="Adresse oder Ort" enterKeyHint="search" />
              <button className="btn" disabled={busy}>Suchen</button>
            </span>
          </span>
        </form>
        {hits && hits.length > 0 && (
          <ul className="loc-hits">
            {hits.map((h, i) => (
              <li key={i}><button onClick={() => onPick(h, 'fixed')}><Icon name="pin" size={16} /> {h.label}</button></li>
            ))}
          </ul>
        )}

        <button className="loc-option" onClick={() => setShowMap((v) => !v)}>
          <span className="loc-option-icon"><Line name="map" /></span>
          <span>
            <b>Auf der Karte wählen</b>
            <span className="muted small">Tippe auf die Karte, um einen Punkt zu setzen.</span>
          </span>
        </button>
        {showMap && <PickMap start={current} onPick={(l) => onPick(l, 'fixed')} />}

        {err && <p className="error">{err}</p>}

        <h3>Gespeicherte Orte</h3>
        {prefs.savedPlaces.length === 0 && <p className="muted small">Noch keine. Speichere z. B. „Zuhause“ oder „Arbeit“, dann reicht später ein Tipp.</p>}
        <ul className="loc-hits">
          {prefs.savedPlaces.map((p) => (
            <li key={p.name} className="saved">
              <button onClick={() => onPick({ lat: p.lat, lon: p.lon, label: p.name }, 'fixed')}><Line name="star" /> <b>{p.name}</b> <span className="muted small">{p.label}</span></button>
              <button className="icon-btn small" aria-label={`${p.name} löschen`} onClick={() => update({ savedPlaces: prefs.savedPlaces.filter((x) => x.name !== p.name) })}><Line name="trash" /></button>
            </li>
          ))}
        </ul>
        {current && (
          <div className="row">
            <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Aktuellen Ort speichern als … (z. B. Zuhause)" aria-label="Name für diesen Ort" />
            <button className="btn" onClick={savePlace} disabled={!saveName.trim()}>Speichern</button>
          </div>
        )}
        <p className="muted small">Dein Standort wird nur für die Suche verwendet und nicht gespeichert – außer du speicherst einen Ort selbst.</p>
      </div>
    </div>
  );
}

function PickMap({ start, onPick }: { start: Loc | null; onPick: (l: Loc) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [point, setPoint] = useState<{ lat: number; lon: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const center: [number, number] = start ? [start.lat, start.lon] : [51.1657, 10.4515];
    const m = L.map(el.current).setView(center, start ? 14 : 6);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    let mk: L.CircleMarker | null = null;
    m.on('click', (e: L.LeafletMouseEvent) => {
      mk?.remove();
      mk = L.circleMarker(e.latlng, { radius: 9, color: '#fff', weight: 3, fillColor: '#e7a77c', fillOpacity: 1 }).addTo(m);
      setPoint({ lat: e.latlng.lat, lon: e.latlng.lng });
    });
    setTimeout(() => m.invalidateSize(), 50);
    return () => {
      m.remove();
    };
  }, []);

  return (
    <div className="pick-map">
      <div ref={el} className="map small-map" />
      <button
        className="btn primary"
        disabled={!point || busy}
        onClick={async () => {
          if (!point) return;
          setBusy(true);
          onPick({ ...point, label: await reverseLabel(point.lat, point.lon) });
        }}
      >
        {point ? 'Diesen Punkt übernehmen' : 'Erst auf die Karte tippen'}
      </button>
    </div>
  );
}
