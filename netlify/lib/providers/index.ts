import type { Provider } from './types';
import { osmProvider } from './osm';
import { googleProvider } from './google';
import { yelpProvider } from './yelp';
import { foursquareProvider } from './foursquare';
import { tripadvisorProvider } from './tripadvisor';

/**
 * Registry of data sources. To add a source (e.g. Foursquare, Tripadvisor, a gluten-free
 * community list), implement `Provider` in a new file and add it here. Order matters:
 * earlier providers win when fields conflict during merging.
 */
export const PROVIDERS: Provider[] = [osmProvider, googleProvider, tripadvisorProvider, foursquareProvider, yelpProvider];
