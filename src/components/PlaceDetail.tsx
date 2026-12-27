import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Place, RouteInfo } from '../../shared/types';
import { formatDistance } from '../../shared/geo';
import { formatDetour } from '../../shared/route';
import { Stars, SOURCE_LABEL } from './Stars';
import { hoursLines, isOpen } from '../lib/hours';
import { addExperience, deleteExperience, loadExperiences, photoUrl, supabase, type Experience } from '../lib/supabase';
import { Icon } from './Icon';

interface Props {
  place: Place;
  topic: string;
  /** Bei der Suche entlang der Strecke: Navigation mit dem Ort als Zwischenstopp. */
  route?: RouteInfo;
  session: Session | null;
  displayName: string;
  favorite: boolean;
  onToggleFavorite: () => void;
  onClose: () => void;
  onLogin: () => void;
}

export function PlaceDetail({ place, topic, route, session, displayName, favorite, onToggleFavorite, onClose, onLogin }: Props) {
  const [exps, setExps] = useState<Experience[]>([]);
  const [form, setForm] = useState({ rating: 5, text: '', photo: undefined as File | undefined });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const open = isOpen(place);
  const lines = hoursLines(place);
  const stop = place.stop && route ? place.stop : null;
  const nav = stop
    ? `https://www.google.com/maps/dir/?api=1&origin=${route!.from.lat},${route!.from.lon}&waypoints=${place.lat},${place.lon}&destination=${route!.to.lat},${route!.to.lon}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}`;

  const reload = () => loadExperiences(place.key).then(setExps).catch(() => {});
  useEffect(() => {
    reload();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [place.key]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await addExperience({ place_key: place.key, place_name: place.name, rating: form.rating, text: form.text.trim(), topic, author_name: displayName, photo: form.photo });
      setForm({ rating: 5, text: '', photo: undefined });
      await reload();
    } catch (e: any) {
      setErr(e.message ?? 'Speichern fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  }

  const photos = [...exps.filter((x) => x.photo_path).map((x) => ({ url: photoUrl(x.photo_path)!, attribution: `Foto: ${x.author_name}` })), ...place.photos];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={place.name} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div>
            <h2>{place.name}</h2>
            <div className="muted">
              {place.kind ?? 'Ort'} · {stop ? `${formatDetour(stop)} · nach ${formatDistance(stop.alongM)} auf deiner Strecke` : `${formatDistance(place.distanceM)} entfernt`}
              {open != null && <span className={open ? 'open' : 'closed'}> · {open ? 'jetzt geöffnet' : 'jetzt geschlossen'}</span>}
            </div>
          </div>
          <div className="head-actions">
            <button className="icon-btn" onClick={onToggleFavorite} aria-label={favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten'}><Icon name="heart" filled={favorite} className={favorite ? 'fav' : ''} /></button>
            <button className="icon-btn" onClick={onClose} aria-label="Schließen"><Icon name="close" /></button>
          </div>
        </div>

        {photos.length > 0 && (
          <div className="photos">
            {photos.map((p, i) => (
              <figure key={i}>
                <img src={p.url} alt="" loading="lazy" />
                {p.attribution && <figcaption>{p.attribution}</figcaption>}
              </figure>
            ))}
          </div>
        )}

        <div className="actions">
          <a className="btn primary" href={nav} target="_blank" rel="noreferrer"><Icon name="route" size={16} /> {stop ? 'Route mit Zwischenstopp' : 'Route'}</a>
          {place.phone && <a className="btn" href={`tel:${place.phone.replace(/\s/g, '')}`}><Icon name="phone" size={16} /> Anrufen</a>}
          {place.website && <a className="btn" href={place.website} target="_blank" rel="noreferrer"><Icon name="globe" size={16} /> Website</a>}
        </div>

        <section>
          <h3>Warum hier?</h3>
          <p className={`level-banner ${place.match.level}`}>
            {place.match.level === 'confirmed' ? `Gesichert: „${topic}“ ist hier wirklich eingetragen oder erwähnt.` : `Könnte es geben: Orte dieser Art führen „${topic}“ üblicherweise.`}
          </p>
          <div className="chips">
            {place.match.reasons.map((r) => <span key={r} className={`chip ${place.match.level}`}>{r}</span>)}
            {place.features.map((f) => <span key={f} className="chip feature">{f}</span>)}
          </div>
          {place.match.level === 'likely' && <p className="muted small">Am besten kurz nachfragen. Teile danach deine Erfahrung, damit andere es wissen!</p>}
        </section>

        <section>
          <h3>Bewertungen</h3>
          <div className="rating-big">
            <span className="big">{place.combinedRating?.toFixed(1).replace('.', ',') ?? '–'}</span>
            <div>
              <Stars value={place.combinedRating} size={18} />
              <div className="muted small">aus {place.totalReviews} Bewertungen, gewichtet nach Anzahl</div>
            </div>
          </div>
          <ul className="sources">
            {place.ratings.map((r) => (
              <li key={r.source}>
                <span className={`src src-${r.source}`}>{SOURCE_LABEL[r.source]}</span> {r.rating.toFixed(1).replace('.', ',')} ★ · {r.count} Bewertungen
                {r.url && <> · <a href={r.url} target="_blank" rel="noreferrer">ansehen</a></>}
              </li>
            ))}
            {!place.ratings.length && <li className="muted">Noch keine Bewertungen bei den angebundenen Quellen.</li>}
          </ul>
        </section>

        {(lines.length > 0 || place.address) && (
          <section>
            <h3>Infos</h3>
            {place.address && <p><Icon name="pin" size={15} /> {place.address}</p>}
            {lines.length > 0 && (
              <ul className="hours">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
            )}
          </section>
        )}

        <section>
          <h3>Erfahrungen</h3>
          {exps.map((x) => (
            <article key={x.id} className="review">
              <div><b>{x.author_name}</b> <Stars value={x.rating} /> <span className="muted small">{new Date(x.created_at).toLocaleDateString('de-DE')}{x.topic ? ` · ${x.topic}` : ''}</span></div>
              {x.text && <p>{x.text}</p>}
              {x.photo_path && <img className="review-photo" src={photoUrl(x.photo_path)} alt="" loading="lazy" />}
              {session?.user.id === x.user_id && <button className="link" onClick={() => deleteExperience(x.id).then(reload)}>Löschen</button>}
            </article>
          ))}
          {place.reviews.map((r, i) => (
            <article key={i} className="review">
              <div><b>{r.author}</b> {r.rating != null && <Stars value={r.rating} />} <span className="muted small">{r.time} · via {SOURCE_LABEL[r.source]}</span></div>
              <p>{r.text}</p>
            </article>
          ))}
          {!exps.length && !place.reviews.length && <p className="muted">Noch keine Erfahrungen – sei die erste Person!</p>}

          {!supabase ? null : session ? (
            <form className="exp-form" onSubmit={submit}>
              <label>
                Deine Bewertung
                <select value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}>
                  {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)}{'☆'.repeat(5 - n)}</option>)}
                </select>
              </label>
              <textarea placeholder={`Wie war's? Gab es ${topic}?`} maxLength={2000} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
              <label className="file">
                <Icon name="camera" size={16} /> Foto {form.photo ? `(${form.photo.name})` : 'hinzufügen'}
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setForm({ ...form, photo: e.target.files?.[0] })} />
              </label>
              {err && <p className="error">{err}</p>}
              <button className="btn primary" disabled={busy}>{busy ? 'Speichere…' : 'Erfahrung teilen'}</button>
            </form>
          ) : (
            <button className="btn" onClick={onLogin}>Anmelden, um eine Erfahrung zu teilen</button>
          )}
        </section>
      </div>
    </div>
  );
}
