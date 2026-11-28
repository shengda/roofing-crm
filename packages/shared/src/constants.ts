/** Map and search defaults (README: default county; plan Global Constraints). */
export const BROWARD_CENTER = { lat: 26.15, lon: -80.3 } as const;
export const DEFAULT_ZOOM = 10;
export const DEFAULT_RADIUS_MILES = 5;
export const RADIUS_BOUNDS = { min: 0.25, max: 25 } as const;
export const DEFAULT_ROOF_AGE_YEARS = 15;
/** Roofs younger than this were likely just replaced: permit leads on them rank last (list and agent). */
export const YOUNG_ROOF_YEARS = 10;
/**
 * "Long-open" permit: open this many years. 7, not 5: Fort Lauderdale's permit layer ends in
 * January 2021, so every open permit there is already 5+ years old and 5 would mark them all.
 */
export const LONG_OPEN_YEARS = 7;
export const COUNTY_LABEL = "Broward County, FL";
