/**
 * How much the dashboard's "At a glance" card says: the viewer's choice,
 * one for every profile, kept in localStorage.
 */
import type {SummaryDetail} from '../types';

export const GLANCE_DETAIL_KEY = 'di.glance.detail';

/** The levels, the shortest first, with their names in the card's menu. */
export const GLANCE_DETAILS: ReadonlyArray<{
  value: SummaryDetail;
  label: string;
}> = [
  {value: 'brief', label: 'Brief'},
  {value: 'standard', label: 'Standard'},
  {value: 'detailed', label: 'Detailed'},
];

/** The saved level; `standard` when none, or one this version lacks. */
export function readGlanceDetail(): SummaryDetail {
  try {
    const saved = localStorage.getItem(GLANCE_DETAIL_KEY);
    return GLANCE_DETAILS.find(d => d.value === saved)?.value ?? 'standard';
  } catch {
    return 'standard';
  }
}

/** Keeps the level; a browser that refuses the storage loses it at reload. */
export function saveGlanceDetail(detail: SummaryDetail): void {
  try {
    localStorage.setItem(GLANCE_DETAIL_KEY, detail);
  } catch {
    // Private mode, or the storage is full: the choice lasts this open.
  }
}
