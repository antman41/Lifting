export type Lift = 'bench' | 'strict';
export const LIFTS: Lift[] = ['bench', 'strict'];
export const LIFT_NAMES: Record<Lift, string> = { bench: 'Bench', strict: 'Strict Press' };

export type WaveId = '10s' | '8s' | '5s' | '3s';
export const WAVES: WaveId[] = ['10s', '8s', '5s', '3s'];
export const WAVE_TARGET: Record<WaveId, number> = { '10s': 10, '8s': 8, '5s': 5, '3s': 3 };
/** 1 = accumulation, 2 = intensification, 3 = realization (test), 4 = deload */
export type Week = 1 | 2 | 3 | 4;
export const WEEK_NAMES: Record<Week, string> = {
  1: 'Accumulation',
  2: 'Intensification',
  3: 'Test',
  4: 'Deload',
};

export type Flag = 'cheat' | 'failed' | 'help' | 'barely' | 'drop' | 'warmup';
export const FLAGS: Flag[] = ['cheat', 'failed', 'help', 'barely', 'drop'];

export type BandColor = 'green' | 'blue' | 'red' | 'black' | 'orange' | 'yellow' | 'purple';
export const BAND_COLORS: BandColor[] = ['yellow', 'orange', 'red', 'green', 'blue', 'black', 'purple'];

export interface SetEntry {
  /** Pounds on the bar/dumbbell/belt. Absent for band or bodyweight sets. */
  weight?: number;
  /** Band colors used together, e.g. ['black','green']. */
  bands?: BandColor[];
  reps?: number;
  /** Seconds, for holds/planks. */
  seconds?: number;
  amrap?: boolean;
  /** Target reps for an AMRAP set (e.g. 8 for "8+"). */
  target?: number;
  flags?: Flag[];
  note?: string;
  /**
   * Seconds from finishing the set before to finishing this one (rest plus the set itself),
   * from the rest timer's Restart taps. Used for the rest-vs-performance trends.
   */
  restSec?: number;
}

export type ExerciseKind = 'main' | 'accessory' | 'warmup' | 'cardio';

export interface ExerciseEntry {
  name: string;
  kind: ExerciseKind;
  lift?: Lift;
  sets: SetEntry[];
  note?: string;
  /** "not today" / "skipped": kept for the record but never counted. */
  skipped?: boolean;
  /** Supersetted with the exercise right above it (written with no blank line between them in Notes). */
  superset?: boolean;
  /** Time spent on this exercise, worked out from the rest timer's Restart taps (seconds). */
  durationSec?: number;
  /** Distance in miles and time in seconds for cardio. */
  cardio?: { miles?: number; seconds?: number };
}

/** Present when a session counts toward the Juggernaut program. */
export interface ProgramMark {
  lift: Lift;
  wave: WaveId;
  week: Week;
  /** Max the weights were based on. */
  max: number;
  /** AMRAP reps on the last set (test week uses this for the max rule). */
  amrapReps?: number;
}

export interface Session {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** Sort key within the same date; also preserves import file order. */
  order: number;
  createdAt: string;
  tags: string[];
  title?: string;
  notes?: string;
  rating?: number;
  ratingNote?: string;
  injuries?: string[];
  exercises: ExerciseEntry[];
  program?: ProgramMark;
  /** Where it came from: 'app' or 'import'. */
  source?: 'app' | 'import';
  /** Import warnings shown again in the log (e.g. out-of-order date). */
  importFlags?: string[];
  /** Where the set arrow was when the workout was saved, so Resume picks up there. */
  nextSet?: { ex: number; set: number };
  /** How long the session took, from tapping start to Save (seconds). */
  durationSec?: number;
}
