import type { Place } from '../../shared/types';
import { formatDistance } from '../../shared/geo';
import { formatDetour } from '../../shared/route';
import { Stars, SOURCE_LABEL } from './Stars';
import { isOpen } from '../lib/hours';
import { Icon } from './Icon';

export function PlaceCard({ place, onOpen, favorite, highlight }: { place: Place; onOpen: () => void; favorite: boolean; highlight: string[] }) {
  const open = isOpen(place);
  const thumb = place.photos[0]?.url;
  return (
    <button className="card" onClick={onOpen}>
      <div className="card-thumb" style={thumb ? { backgroundImage: `url("${thumb}")` } : undefined}>
        {!thumb && <span>{place.name.slice(0, 1)}</span>}
      </div>
      <div className="card-body">
        <div className="card-title">
          <strong>{place.name}</strong>
          {favorite && <span title="Favorit" className="fav"><Icon name="heart" size={16} filled /></span>}
        </div>
        <div className="muted small">
          {place.kind ?? 'Ort'} · {place.stop ? <><span className="detour">{formatDetour(place.stop)}</span> · nach {formatDistance(place.stop.alongM)}</> : formatDistance(place.distanceM)}
          {open != null && <span className={open ? 'open' : 'closed'}> · {open ? 'geöffnet' : 'geschlossen'}</span>}
        </div>
        <div className="rating-row">
          <Stars value={place.combinedRating} />
          {place.combinedRating != null && <b>{place.combinedRating.toFixed(1).replace('.', ',')}</b>}
          {place.ratings.map((r) => (
            <span key={r.source} className={`src src-${r.source}`}>
              {SOURCE_LABEL[r.source]} {r.rating.toFixed(1).replace('.', ',')} ({r.count})
            </span>
          ))}
        </div>
        <div className="chips">
          <span className={`chip ${place.match.level}`}>{place.match.level === 'confirmed' ? <><Icon name="check" size={13} /> Gesichert</> : <><Icon name="maybe" size={13} /> Könnte es geben</>}</span>
          <span className="chip reason">{place.match.reasons[0]}</span>
          {place.features.map((f) => (
            <span key={f} className={`chip feature ${highlight.includes(f) ? 'hl' : ''}`}>{f}</span>
          ))}
        </div>
      </div>
    </button>
  );
}
