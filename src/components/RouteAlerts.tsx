import type { RouteAlert } from '../../shared/types';
import { formatDistance } from '../../shared/geo';
import { formatDuration } from '../../shared/route';
import type { useRouteAlerts } from '../lib/routeAlerts';
import { Icon } from './Icon';

export const ALERT_LABEL: Record<RouteAlert['kind'], string> = { sperrung: 'Sperrung', stau: 'Stau', warnung: 'Gefahr', wetter: 'Wetter', baustelle: 'Baustelle' };

function Row({ a }: { a: RouteAlert }) {
  return (
    <li>
      <span className={`alert-kind alert-${a.kind}`}>{ALERT_LABEL[a.kind]}</span>
      <div>
        <b>{a.title}</b>
        <span className="muted"> · {a.alongM < 500 ? 'am Start' : `nach ${formatDistance(a.alongM)}`}{a.delayMin ? ` · +${a.delayMin} Min.` : ''}</span>
        {a.text && <p>{a.text}</p>}
      </div>
    </li>
  );
}

/** Meldungen und (auf Wunsch) Blitzer zur berechneten Strecke. */
export function RouteAlerts({ result, cams, reload, showCams, hideCams }: ReturnType<typeof useRouteAlerts>) {
  const main = result?.alerts.filter((a) => a.kind !== 'baustelle') ?? [];
  const works = result?.alerts.filter((a) => a.kind === 'baustelle') ?? [];
  const delay = main.reduce((s, a) => s + (a.delayMin ?? 0), 0);
  return (
    <section className="alerts" aria-label="Verkehr und Warnungen">
      <div className="alerts-head">
        <h3>Verkehr und Warnungen</h3>
        {result && <button className="link" onClick={reload}><Icon name="refresh" size={13} /> Stand {new Date(result.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</button>}
      </div>
      {!result && <p className="muted">Meldungen werden geladen …</p>}
      {result && (
        <>
          {delay > 0 && <p><b>Staus kosten gerade etwa {formatDuration(delay * 60)} zusätzlich.</b></p>}
          {main.length > 0 && <ul>{main.map((a) => <Row key={a.id} a={a} />)}</ul>}
          {main.length === 0 && !result.failed.length && <p className="muted">Keine Staus, Sperrungen oder Unwetter auf den Autobahnen deiner Strecke gemeldet.</p>}
          {works.length > 0 && (
            <details>
              <summary>{works.length === 1 ? '1 Baustelle' : `${works.length} Baustellen`} auf der Strecke</summary>
              <ul>{works.map((a) => <Row key={a.id} a={a} />)}</ul>
            </details>
          )}
          {result.failed.length > 0 && <p>Nicht vollständig geladen: {result.failed.join(', ')}. Es können Meldungen fehlen.</p>}
          <p className="muted">Verkehr nur für Autobahnen in Deutschland. Quellen: Autobahn GmbH, Deutscher Wetterdienst über Bright Sky.</p>
        </>
      )}

      <div className="cams">
        {cams === null ? (
          <button className="btn small" onClick={showCams}>Blitzer vor der Fahrt ansehen</button>
        ) : (
          <button className="btn small" onClick={hideCams}>Blitzer ausblenden</button>
        )}
        {cams !== null && <p className="cams-law">Nur zur Planung vor der Fahrt. Während der Fahrt ist es verboten, sich Blitzer anzeigen zu lassen, auch über das Handy von Mitfahrenden (§ 23 Abs. 1c StVO).</p>}
        {cams === 'laden' && <p className="muted">Blitzer werden geladen …</p>}
        {cams && cams !== 'laden' && (
          <>
            {cams.cameras.length > 0 && (
              <ul>
                {cams.cameras.map((c) => (
                  <li key={`${c.lat},${c.lon}`}>
                    <span className="alert-kind alert-blitzer">{c.mobile ? 'Mobil' : 'Fest'}</span>
                    <div>
                      nach {formatDistance(c.alongM)}{c.text && ` · ${c.text}`}
                      <span className="muted"> · {c.source}{c.mobile ? ', wird zeitweise kontrolliert' : ''}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!cams.cameras.length && !cams.failed.length && <p className="muted">Keine eingetragenen Blitzer an dieser Strecke.</p>}
            {cams.failed.length > 0 && <p>Gerade nicht erreichbar: {cams.failed.join(', ')}. Es können Blitzer fehlen.</p>}
            <p className="muted">Die Liste ist nicht vollständig und kennt keine aktuellen mobilen Kontrollen. Nur Deutschland.</p>
          </>
        )}
      </div>
    </section>
  );
}
