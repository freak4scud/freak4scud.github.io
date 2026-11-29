import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Prefs } from '../lib/prefs';
import { DIET_INTENTS } from '../../shared/intents';
import { fetchSources, type SourceInfo } from '../lib/api';
import { RadiusSlider } from './RadiusSlider';
import { AuthBox } from './AuthBox';
import { Icon } from './Icon';

interface Props {
  prefs: Prefs;
  update: (p: Partial<Prefs>) => void;
  session: Session | null;
  onClose: () => void;
  onSearch: (q: string) => void;
  recovery?: boolean;
  onRecoveryDone?: () => void;
  authError?: string;
}

export function Account({ prefs, update, session, onClose, onSearch, recovery, onRecoveryDone, authError }: Props) {
  const [sources, setSources] = useState<SourceInfo[] | null>(null);

  useEffect(() => {
    fetchSources().then((s) => setSources(s.sources)).catch(() => setSources([]));
  }, []);

  const toggleDiet = (d: string) => update({ diets: prefs.diets.includes(d) ? prefs.diets.filter((x) => x !== d) : [...prefs.diets, d] });

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Profil" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>Profil & Vorlieben</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="close" /></button>
        </div>

        <section>
          <h3>Konto</h3>
          <AuthBox session={session} recovery={recovery} onRecoveryDone={onRecoveryDone} initialError={authError} />
        </section>

        <section>
          <h3>Name bei Erfahrungen</h3>
          <input placeholder="z. B. Jonas" value={prefs.displayName} onChange={(e) => update({ displayName: e.target.value })} />
        </section>

        <section>
          <h3>Meine Ernährung</h3>
          <p className="muted small">Passende Orte werden in jeder Suche hervorgehoben und weiter oben angezeigt.</p>
          <div className="chips">
            {DIET_INTENTS.map((d) => (
              <button key={d.id} className={`chip toggle ${prefs.diets.includes(d.label) ? 'on' : ''}`} onClick={() => toggleDiet(d.label)}>{d.label}</button>
            ))}
          </div>
        </section>

        <section>
          <h3>Standard-Suchradius</h3>
          <RadiusSlider value={prefs.radius} onChange={(r) => update({ radius: r })} />
        </section>

        {prefs.favoriteSearches.length > 0 && (
          <section>
            <h3>Lieblingssuchen</h3>
            <div className="chips">
              {prefs.favoriteSearches.map((s) => (
                <span key={s} className="chip toggle on">
                  <button className="link" onClick={() => { onSearch(s); onClose(); }}>{s}</button>
                  <button className="link" aria-label={`${s} entfernen`} onClick={() => update({ favoriteSearches: prefs.favoriteSearches.filter((x) => x !== s) })}><Icon name="close" size={14} /></button>
                </span>
              ))}
            </div>
          </section>
        )}

        {prefs.favoritePlaces.length > 0 && (
          <section>
            <h3>Lieblingsorte</h3>
            <ul className="plain">{prefs.favoritePlaces.map((p) => <li key={p.key}><Icon name="heart" size={14} /> {p.name}</li>)}</ul>
          </section>
        )}

        <section>
          <h3>Datenquellen</h3>
          {sources == null ? <p className="muted">Wird geladen …</p> : (
            <ul className="plain">
              {sources.map((s) => (
                <li key={s.id}>
                  <span className={`dot ${s.active ? 'on' : ''}`} /> <b>{s.label}</b> – {s.note}
                  {!s.active && s.reason && <span className="muted small"> ({s.reason})</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">Gespeicherte Suchen werden jede Woche automatisch neu abgefragt.</p>
        </section>
      </div>
    </div>
  );
}
