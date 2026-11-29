/** Map and search defaults (README: default county; plan Global Constraints). */
export const BROWARD_CENTER = { lat: 26.15, lon: -80.3 } as const;
export const DEFAULT_ZOOM = 10;
export const DEFAULT_RADIUS_MILES = 5;
export const RADIUS_BOUNDS = { min: 0.25, max: 25 } as const;
export const DEFAULT_ROOF_AGE_YEARS = 15;
/** Roofs younger than this were likely just replaced: permit leads on them rank last (list and agent). */
export const YOUNG_ROOF_YEARS = 10;
/**
 * "Long-open" permit: open this many years. Open time is counted to the date the status is known
 * as of (the Oracle's status_as_of): retrieval for current sources, 2021-01-05 for Fort
 * Lauderdale's frozen layer, so a stale snapshot never makes a permit look long-open.
 */
export const LONG_OPEN_YEARS = 5;
export const COUNTY_LABEL = "Broward County, FL";
