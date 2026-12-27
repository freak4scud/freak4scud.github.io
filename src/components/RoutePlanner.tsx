import type { Prefs } from '../lib/prefs';
import { searchAddress, type Loc } from '../lib/location';
import { DETOUR_STEPS } from '../../shared/route';
import { Icon } from './Icon';

/** Ein Eingabefeld: was getippt wurde, und sobald gesucht wurde der gefundene Ort samt Alternativen. */
export interface RouteEnd {
  text: string;
  loc: Loc | null;
  hits: Loc[];
}
export const EMPTY_END: RouteEnd = { text: '', loc: null, hits: [] };

/** Text → Ort: gespeicherter Ort („Zuhause“) oder Adresssuche. Schon gefundene Orte werden nicht neu gesucht. */
export async function resolveEnd(end: RouteEnd, savedPlaces: Prefs['savedPlaces'], what: string): Promise<RouteEnd> {
  if (end.loc) return end;
  const text = end.text.trim();
  const saved = savedPlaces.find((p) => p.name.toLowerCase() === text.toLowerCase());
  if (saved) return { text: saved.name, loc: { lat: saved.lat, lon: saved.lon, label: saved.name }, hits: [] };
  const hits = await searchAddress(text);
  if (!hits.length) throw new Error(`${what} „${text}“ nicht gefunden. Versuch es mit Stadt und Straße, z. B. „Köln, Venloer Straße“.`);
  return { text: hits[0].label, loc: hits[0], hits };
}

interface Props {
  from: RouteEnd;
  to: RouteEnd;
  here: Loc | null;
  maxDetour: number;
  savedPlaces: Prefs['savedPlaces'];
  onChange: (from: RouteEnd, to: RouteEnd) => void;
  /** Ein anderer Treffer für Start oder Ziel wurde gewählt. */
  onPick: (from: RouteEnd, to: RouteEnd) => void;
  onMaxDetour: (min: number) => void;
}

export function RoutePlanner({ from, to, here, maxDetour, savedPlaces, onChange, onPick, onMaxDetour }: Props) {
  const field = (id: 'from' | 'to', label: string, end: RouteEnd, placeholder: string) => {
    const wrap = (e: RouteEnd): [RouteEnd, RouteEnd] => (id === 'from' ? [e, to] : [from, e]);
    return (
      <div className="route-field">
        <label htmlFor={`route-${id}`}>{label}</label>
        <input
          id={`route-${id}`}
          value={end.text}
          onChange={(e) => onChange(...wrap({ text: e.target.value, loc: null, hits: [] }))}
          placeholder={placeholder}
          list="route-saved"
          enterKeyHint="search"
        />
        {end.hits.length > 1 && (
          <select
            aria-label={`${label}: anderen Ort wählen`}
            value=""
            onChange={(e) => {
              const loc = end.hits[Number(e.target.value)];
              onPick(...wrap({ ...end, text: loc.label, loc }));
            }}
          >
            <option value="" disabled>Anderer Ort gemeint? {end.hits.length - 1} weitere</option>
            {end.hits.map((h, i) => h !== end.loc && <option key={i} value={i}>{h.label}</option>)}
          </select>
        )}
      </div>
    );
  };

  return (
    <div className="route-plan">
      <div className="route-ends">
        <div className="route-fields">
          {field('from', 'Von', from, here ? `${here.label} (oder Adresse eingeben)` : 'Startadresse oder Ort')}
          {field('to', 'Nach', to, 'Zieladresse oder Ort')}
        </div>
        <button type="button" className="icon-btn" onClick={() => onChange(to, from)} aria-label="Start und Ziel tauschen" title="Start und Ziel tauschen"><Icon name="swap" /></button>
      </div>
      <datalist id="route-saved">{savedPlaces.map((p) => <option key={p.name} value={p.name} />)}</datalist>
      <label className="route-detour">
        Höchstens
        <select value={maxDetour} onChange={(e) => onMaxDetour(Number(e.target.value))}>
          {DETOUR_STEPS.map((m) => <option key={m} value={m}>{m} Min.</option>)}
        </select>
        Umweg
      </label>
    </div>
  );
}
