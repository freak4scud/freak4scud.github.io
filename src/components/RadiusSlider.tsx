import { RADIUS_STEPS, formatRadius, radiusIndex } from '../../shared/radius';

export function RadiusSlider({ value, onChange, onCommit }: { value: number; onChange: (r: number) => void; onCommit?: (r: number) => void }) {
  const idx = radiusIndex(value);
  return (
    <div className="radius">
      <span className="radius-label">Umkreis <b>{formatRadius(RADIUS_STEPS[idx])}</b></span>
      <input
        type="range"
        min={0}
        max={RADIUS_STEPS.length - 1}
        step={1}
        value={idx}
        aria-label="Suchradius"
        aria-valuetext={formatRadius(RADIUS_STEPS[idx])}
        onChange={(e) => onChange(RADIUS_STEPS[Number(e.target.value)])}
        onPointerUp={(e) => onCommit?.(RADIUS_STEPS[Number((e.target as HTMLInputElement).value)])}
        onKeyUp={(e) => onCommit?.(RADIUS_STEPS[Number((e.target as HTMLInputElement).value)])}
      />
      <div className="radius-scale" aria-hidden="true"><span>50 m</span><span>1 km</span><span>5 km</span><span>20 km</span></div>
    </div>
  );
}
