/**
 * The workout being logged right now, kept in localStorage so an app reload, an update,
 * or switching tabs doesn't lose it (timers included). Cleared on Save or Discard.
 */
import type { Session } from './types';

export interface Step {
  ex: number;
  set: number;
  at: number;
  /** The rest timer restarted at this tap (false in the middle of a superset round). */
  rested?: boolean;
}

export interface OpenDraft {
  session: Session;
  startedAt: number | null;
  restStartedAt: number | null;
  steps: Step[];
  pos: number;
  /** A saved workout reopened with Resume (saving updates it instead of adding a new one). */
  resumed?: boolean;
}

const KEY = 'openDraft';

export function loadDraft(): OpenDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as OpenDraft) : null;
  } catch {
    return null;
  }
}

export function saveDraft(d: OpenDraft) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* storage full: nothing else to do */
  }
}

export function clearDraft() {
  localStorage.removeItem(KEY);
}
