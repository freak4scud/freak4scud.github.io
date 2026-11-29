import type { Intent } from '../../../shared/intents';
import type { Place, SourceId } from '../../../shared/types';

export interface SearchContext {
  lat: number;
  lon: number;
  radiusM: number;
  fetchImpl?: typeof fetch;
}

export interface Provider {
  id: SourceId;
  label: string;
  /** Short note on terms/costs, shown in the app's "Datenquellen" screen. */
  note: string;
  /** Returns a reason string when the provider cannot run (e.g. missing key). */
  unavailable(): string | undefined;
  search(intent: Intent, ctx: SearchContext): Promise<Place[]>;
}
