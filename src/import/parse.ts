/**
 * Parser for Anthony's free-text lifting notes ("Lifting 2025" / "Lifting 2026").
 * Best effort: anything it can't read confidently goes to a review list instead of being guessed.
 */
import {
  type BandColor, type ExerciseEntry, type Flag, type Lift, type Session, type SetEntry,
} from '../types';

export interface ReviewItem {
  line: string;
  reason: string;
}

export interface ParsedSession {
  session: Session;
  raw: string[];
  review: ReviewItem[];
  /** Lines dropped because they are other people's sets or ignored games. */
  excluded: string[];
  bodyweight?: number;
  /** Year from the file header, used to re-parse an edited block. */
  headerYear: number;
}

// ---------- vocabulary ----------

const COLORS: Record<string, BandColor> = {
  green: 'green', blue: 'blue', red: 'red', black: 'black', orange: 'orange', yellow: 'yellow', purple: 'purple',
};
/** Abbreviations used at the start of band set lines. */
const BAND_ABBR: Record<string, BandColor[]> = {
  bl: ['black'], gb: ['green', 'blue'], gr: ['green', 'red'], g: ['green'], b: ['blue'], r: ['red'],
};

const WARMUP_RE = new RegExp(
  '^(' +
    [
      'spider', 'hip cars?\\b', 'side hip', 'shoulder cars?', 'hang\\b', 'squat jumps?', 'jump squats?', 'arm circles?',
      'bench wu', 'squat wu', 'bench warm ?up', 'bands? x\\s*\\d', 'band pulls x', 'lower back stretch',
      'wrist warm ?up', 'ankle mobility', 'stretch\\b', 'squat x\\s*\\d', 'spider lunge', '(inside |outside )?warm ?up',
      '\\d+x$', '\\d+x everything', '1x everything', 'shoulder cars?\\b',
    ].join('|') +
    ')',
  'i',
);

const OTHER_PEOPLE_RE = /\b(sydney|austin record)\b/i;
const IGNORED_RE = /putin taps/i;
const SPLIT_RE = /(chest and tri'?s|back and bi'?s|shoulders and legs|main lifts)/i;
const SESSION_TAG_RE = /\b(TEST|DELOAD|RESET)\b/gi;
const RATING_RE = /\b([1-5])\s*\/\s*5\b/;
const CARDIO_RE = /(\d+(?:\.\d+)?)\s*mile\s*run\s*(\d+):(\d{2})/i;

const FLAG_PATTERNS: [Flag, RegExp][] = [
  ['cheat', /\bcheat(ed|ing)?\b/i],
  ['failed', /\bfail(ed)?\b/i],
  ['help', /\b(with )?help(ed)?\b/i],
  ['barely', /\bbarely\b/i],
  ['drop', /\bdrop(ped)?\b/i],
];

const SKIP_RE = /\bnot today\b|\bskipped\b|\(skip\)|\bno sets today\b/i;

const INJURY_AREAS = ['shoulder', 'back', 'groin', 'knee', 'wrist', 'elbow', 'tricep', 'neck', 'hip'];
/** Phrases that mention a body part without meaning an injury. */
const NOT_INJURY_RE =
  /shoulder cars?|shoulders and legs|back and bi'?s|lower back stretch|on back|back [rl]\b|back at it|hip cars?|side hip|back from|tricep (rolls?|bands?|push|overhead)|triceps? (with|\d|1x|2x|3x|of)|push downs|back up|backed up|spider|bring back|went out/gi;
/** For these, only count when a hurt word is present. */
const NEEDS_HURT = new Set(['tricep', 'hip', 'neck', 'elbow']);
const HURT_RE = /tweak|bother|hurt|pain|killing|sore|strain|pull(ed)? (my|a)|didn'?t feel great|slept funny|cause|again|\bnot today\b/i;

const MAIN_NAMES: [RegExp, Lift][] = [
  [/^bench( test)?$/i, 'bench'],
  [/^strict( press)?( test)?$/i, 'strict'],
];

// ---------- helpers ----------

export function normalize(line: string): string {
  return line
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

function flagsIn(text: string): Flag[] {
  return FLAG_PATTERNS.filter(([, re]) => re.test(text)).map(([f]) => f);
}

export function injuriesIn(text: string): string[] {
  const cleaned = text.toLowerCase().replace(NOT_INJURY_RE, ' ');
  const out: string[] = [];
  for (const area of INJURY_AREAS) {
    const re = new RegExp(`\\b${area}s?\\b`, 'i');
    if (!re.test(cleaned)) continue;
    if (NEEDS_HURT.has(area) && !HURT_RE.test(cleaned)) continue;
    out.push(area === 'knee' ? 'knees' : area);
  }
  return out;
}

function mainLift(name: string): Lift | undefined {
  const n = name.trim();
  for (const [re, lift] of MAIN_NAMES) if (re.test(n)) return lift;
  return undefined;
}

const num = (t: string) => (t.startsWith('.') ? Number(`0${t}`) : Number(t));
const NUM = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;

function bandsFromWords(words: string[]): BandColor[] {
  const out: BandColor[] = [];
  for (const w of words) {
    const c = COLORS[w.toLowerCase()];
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** Band set line: starts with colours or abbreviations, e.g. "Black green 10", "BL B 13", "GR 12". */
function parseBandLine(line: string): SetEntry | null {
  const words = line.split(' ');
  const bands: BandColor[] = [];
  let i = 0;
  for (; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[,.]$/, '');
    if (COLORS[w]) bands.push(COLORS[w]);
    else if (BAND_ABBR[w] && words[i] === words[i].toUpperCase()) bands.push(...BAND_ABBR[w]);
    else break;
  }
  if (!bands.length) return null;
  const rest = words.slice(i).join(' ');
  // "Green band punches 1x5" is an exercise, not a band set.
  if (/^bands?\b/i.test(rest) || /\d+x\d*/i.test(rest)) return null;
  const m = rest.match(new RegExp(`(${NUM})`));
  const set: SetEntry = { bands: [...new Set(bands)] };
  if (m) set.reps = num(m[1]);
  const note = rest.replace(m?.[0] ?? '', '').trim();
  if (note) set.note = note;
  const flags = flagsIn(rest);
  if (flags.length) set.flags = flags;
  return set;
}

// ---------- header / scheme parsing ----------

interface Slot {
  weight?: number;
  bands?: BandColor[];
  reps?: number;
  plus?: boolean;
}

interface Scheme {
  slots: Slot[];
  /** Weight/bands for sets that follow when no slot says otherwise. */
  weight?: number;
  bands?: BandColor[];
  /** The header itself had complete sets (e.g. "5x8+ 185 got 15"). */
  complete: boolean;
  /** An AMRAP was written with "+" but no result. */
  missingResult: boolean;
  /** The header gave reps but not weights, so lone numbers below are weights. */
  numbersAreWeights: boolean;
  seconds: boolean;
  note: string;
}

const SECONDS_NAME_RE = /plank|flutter|6 inches|knee to elbow|hold|kicks|butterfly/i;

/**
 * Walks the text after the exercise name, e.g. "5x3+ - 215 -4", "3x 8 95 lb", "4x 45lb 1x no weight",
 * "2x3 4x7+", "5x 5 3 2 1 1 5+", "3x 8 8 10 135".
 */
export function parseScheme(rest: string, name: string, isMain: boolean): Scheme {
  const secondsy = SECONDS_NAME_RE.test(name);
  const tokens = rest
    .replace(/(\d)\s*(lbs?|lb\.)\b/gi, '$1lb')
    .replace(/\b(\d+)\s+lbs?\b/gi, '$1lb')
    .replace(/(\d)\s*sec(ond)?s?\b/gi, '$1sec')
    .split(/\s+/)
    .filter(Boolean);
  type Seg = { count: number; reps?: number; plus?: boolean; repsList: { reps: number; plus: boolean }[]; weight?: number; bands?: BandColor[]; result?: number };
  const segs: Seg[] = [];
  const loose: { reps: number; plus: boolean }[] = [];
  let weight: number | undefined;
  let bands: BandColor[] = [];
  let expectResult = false;
  let result: number | undefined;
  let missingResult = false;
  const notes: string[] = [];
  let seconds = false;
  const cur = () => segs.at(-1);

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const low = t.toLowerCase().replace(/[,;:]$/, '');
    let m: RegExpMatchArray | null;
    if (low === '-' || low === '/') continue;
    if ((m = low.match(/^(\d+)x(\d+)?(\+)?$/))) {
      const count = Number(m[1]);
      let reps = m[2] ? Number(m[2]) : undefined;
      let segWeight: number | undefined;
      // "3x75" / "3x45" = 3 sets at 75 lb.
      if (reps !== undefined && reps > 30 && !secondsy) {
        segWeight = reps;
        reps = undefined;
      }
      segs.push({ count, reps, plus: !!m[3], repsList: [], weight: segWeight });
      expectResult = false;
      continue;
    }
    if ((m = low.match(/^x(\d+)$/))) {
      segs.push({ count: Number(m[1]), repsList: [] });
      continue;
    }
    if (low === 'got') {
      expectResult = true;
      continue;
    }
    if ((m = low.match(new RegExp(`^-?(${NUM})(lb|s|sec)?(\\+)?(\\?)?$`)))) {
      const n = num(m[1]);
      const unit = m[2];
      const plus = !!m[3];
      if (unit === 'sec' || (unit === 's' && secondsy)) {
        seconds = true;
        const s = cur();
        if (s && s.reps === undefined) s.reps = n;
        else loose.push({ reps: n, plus: false });
        continue;
      }
      if (unit === 'lb' || unit === 's') {
        const s = cur();
        if (s && s.weight === undefined) s.weight = n;
        else weight = n;
        expectResult = isMain || !!s?.plus || loose.some((x) => x.plus);
        continue;
      }
      if (expectResult || (low.startsWith('-') && (cur()?.weight !== undefined || weight !== undefined))) {
        result = n;
        expectResult = false;
        continue;
      }
      const s = cur();
      if (s) {
        if (s.reps === undefined && s.weight === undefined && !plus && n > 30) {
          s.weight = n;
          expectResult = isMain || !!s.plus;
        } else if (s.reps === undefined && s.repsList.length === 0 && (n <= 30 || plus)) {
          // "4x 8+" or "3x 8 95": first small number after a bare count is reps...
          const next = tokens[i + 1]?.toLowerCase();
          if (next && /^\d+(\+)?$/.test(next) && Number(next) <= 30 && !plus) s.repsList.push({ reps: n, plus });
          else {
            s.reps = n;
            s.plus = s.plus || plus;
          }
        } else if (s.repsList.length > 0 && (n <= 30 || plus)) {
          s.repsList.push({ reps: n, plus });
        } else if (s.weight === undefined && n > 30) {
          s.weight = n;
          expectResult = isMain || !!s.plus || s.repsList.some((x) => x.plus);
        } else if (s.weight !== undefined && (s.plus || isMain) && result === undefined) {
          result = n;
        } else {
          notes.push(t);
        }
      } else {
        loose.push({ reps: n, plus });
      }
      continue;
    }
    if ((m = low.match(/^(\d+)(\+)?\?$/))) {
      notes.push(t);
      continue;
    }
    if (COLORS[low]) {
      bands.push(COLORS[low]);
      continue;
    }
    if (low === 'band' || low === 'bands') continue;
    if (low === 'no' && tokens[i + 1]?.toLowerCase() === 'weight') {
      const s = cur();
      if (s) s.weight = 0;
      else weight = 0;
      i++;
      continue;
    }
    notes.push(t);
  }

  // Build slots.
  const slots: Slot[] = [];
  const b = bands.length ? [...new Set(bands)] : undefined;
  for (const s of segs) {
    const w = s.weight ?? weight;
    if (s.repsList.length > 0) {
      // "5x 5 3 2 1 1 5+" or "3x 8 8 10": the list wins over the count.
      for (const r of s.repsList) slots.push({ weight: w, bands: b, reps: r.reps, plus: r.plus });
      if (s.reps !== undefined) slots.push({ weight: w, bands: b, reps: s.reps, plus: s.plus });
    } else {
      for (let k = 0; k < s.count; k++) slots.push({ weight: w, bands: b, reps: s.reps, plus: s.plus && k === s.count - 1 });
    }
  }
  if (!segs.length && loose.length) {
    if (loose.length === 2 && !loose.some((x) => x.plus) && weight === undefined && !b) {
      // "Hutch forearm workout 65 15" = weight then reps (or reps then weight if the first is smaller).
      const [a, c] = loose.map((x) => x.reps);
      if (a > c) slots.push({ weight: a, reps: c });
      else slots.push({ weight: c, reps: a });
    } else {
      for (const r of loose) slots.push({ weight, bands: b, reps: r.reps, plus: r.plus });
    }
  }

  const plusSlots = slots.filter((x) => x.plus);
  if (result !== undefined) {
    const target = plusSlots.at(-1) ?? slots.at(-1);
    if (target) {
      if (!target.plus) target.plus = true;
      (target as Slot & { target?: number }).target = target.reps;
      target.reps = result;
    }
  } else if (plusSlots.length && plusSlots.every((x) => x.weight !== undefined)) {
    missingResult = true;
  }

  const complete = slots.length > 0 && slots.every((x) => x.reps !== undefined && (x.weight !== undefined || x.bands));
  const numbersAreWeights = slots.length > 0 && slots.every((x) => x.reps !== undefined && x.weight === undefined && !x.bands);

  return {
    slots,
    weight,
    bands: b,
    complete,
    missingResult,
    numbersAreWeights,
    seconds,
    note: notes.join(' '),
  };
}

// ---------- line classification ----------

const SPECIAL_HEADERS: [RegExp, (m: RegExpMatchArray) => { name: string; rest: string }][] = [
  [/^(\d+) sit ups in (\d+) minute(.*)$/i, (m) => ({ name: 'Sit ups (1 min)', rest: `1x${m[1]}${m[3]}` })],
  [/^"?(\d+)"? ?sec(?:ond)?s? (.+?)(?: x(\d+))?$/i, (m) => ({ name: m[2], rest: `${m[3] ?? 1}x ${m[1]}sec` })],
  [/^(6 inches)(.*)$/i, (m) => ({ name: m[1], rest: m[2] })],
  [/^(\d+) up (\d+) down(.*)$/i, (m) => ({ name: `${m[1]} up ${m[2]} down`, rest: m[3] })],
  [/^(\d+)x ([a-z].*)$/i, (m) => {
    // "3x shrugs", "2x hutch curls 85" -> count moves after the name.
    const words = m[2].split(' ');
    const k = words.findIndex((w) => /^\d/.test(w));
    const name = (k < 0 ? words : words.slice(0, k)).join(' ');
    const after = k < 0 ? '' : words.slice(k).join(' ');
    return { name, rest: `${m[1]}x ${after}` };
  }],
];

function isSetLine(line: string): boolean {
  if (!/^(\d|\.\d|~)/.test(line)) return false;
  if (/^\d+ (inches|sec|second|sit ups|up \d|set\b|mile)/i.test(line)) return false;
  if (/^\d+x [a-z]/i.test(line) && !/^\d+x (no weight|\d)/i.test(line)) return false;
  return true;
}

function splitHeader(line: string): { name: string; rest: string } {
  for (const [re, fn] of SPECIAL_HEADERS) {
    const m = line.match(re);
    if (m) return fn(m);
  }
  const words = line.split(' ');
  let k = 1;
  for (; k < words.length; k++) {
    const w = words[k].toLowerCase();
    if (/^(\d|\.\d|-\d|x\d)/.test(w)) break;
    if (COLORS[w] && k > 0) break;
    if (w === 'no' && words[k + 1]?.toLowerCase() === 'weight') break;
  }
  return { name: words.slice(0, k).join(' '), rest: words.slice(k).join(' ') };
}

// ---------- block parsing ----------

interface Open {
  ex: ExerciseEntry;
  scheme: Scheme;
  slotIdx: number;
  /** Header line, for review messages. */
  line: string;
  hadSetLines: boolean;
}

/** Parses one set line in the context of the open exercise. Returns sets, or null if unreadable. */
function parseSetLine(line: string, o: Open, review: ReviewItem[]): SetEntry[] | null {
  const flags = flagsIn(line);
  const uncertain = /\?/.test(line);
  const take = (): Slot | undefined => o.scheme.slots[o.slotIdx++];
  const withMeta = (s: SetEntry): SetEntry => {
    if (flags.length) s.flags = [...new Set([...(s.flags ?? []), ...flags])];
    return s;
  };
  if (uncertain) review.push({ line, reason: 'Uncertain number ("?")' });

  // Weight change inside a block: "2x 25lb", "1x no weight", "2x 65 reverse".
  let m = line.match(/^(\d+)x\s+(?:(\d+(?:\.\d+)?)\s*(?:lbs?)?|no weight)\b(.*)$/i);
  if (m && !line.match(/^\d+x\d/)) {
    const w = m[2] !== undefined ? Number(m[2]) : 0;
    o.scheme.slots = o.scheme.slots.slice(0, o.slotIdx);
    for (let k = 0; k < Number(m[1]); k++) o.scheme.slots.push({ weight: w });
    o.scheme.weight = w;
    if (m[3].trim()) o.ex.note = [o.ex.note, m[3].trim()].filter(Boolean).join('; ');
    return [];
  }

  // Inline scheme in a set line: "115 4x7+ got 9", "120 4x got 10", "3x10+ 85 10", "1x15 135 cause shoulder", "3x12 green".
  m = line.match(/^(?:(\d+(?:\.\d+)?)\s+)?(\d+)x(\d+)?(\+)?\s*(.*)$/i);
  if (m) {
    const w = m[1] !== undefined ? Number(m[1]) : undefined;
    const sub = parseScheme(`${m[2]}x${m[3] ?? ''}${m[4] ?? ''} ${m[5]}`, o.ex.name, o.ex.kind === 'main');
    const count = sub.slots.length;
    const sets: SetEntry[] = [];
    for (let k = 0; k < count; k++) {
      const sl = sub.slots[k];
      const prior = take();
      const reps = sl.reps ?? prior?.reps;
      const set: SetEntry = {
        weight: w ?? sl.weight ?? prior?.weight ?? o.scheme.weight,
        bands: sl.bands ?? prior?.bands ?? o.scheme.bands,
        reps,
      };
      if (sl.plus || (prior?.plus && k === count - 1)) {
        set.amrap = true;
        set.target = (sl as Slot & { target?: number }).target ?? prior?.reps ?? sl.reps;
      }
      // "120 4x got 10": result applies to the last set; earlier sets use the slot reps.
      const got = line.match(/got\s+(\d+(?:\.\d+)?)/i);
      if (got && k === count - 1) {
        set.reps = Number(got[1]);
        set.amrap = true;
      } else if (got && sl.reps === Number(got[1]) && k < count - 1) {
        set.reps = prior?.reps;
      }
      sets.push(withMeta(clean(set)));
    }
    if (sub.note) sets.at(-1)!.note = sub.note;
    if (sub.missingResult) review.push({ line, reason: 'AMRAP set with no reps written' });
    return sets;
  }

  // "8+ 110 9": target+, weight, reps
  m = line.match(/^(\d+)\+\s+(\d+(?:\.\d+)?)\s+(\d+)\b(.*)$/);
  if (m) {
    take();
    return [withMeta(clean({ weight: Number(m[2]), reps: Number(m[3]), amrap: true, target: Number(m[1]), note: m[4].trim() || undefined }))];
  }
  // "130 3+ 4", "225 5+ got 8 new max is 279.4", "185 10+ got 14", "240 3+ got 3"
  m = line.match(/^(\d+(?:\.\d+)?)\s+(\d+)\+\s*(?:got\s*)?(\d+(?:\.\d+)?)?(.*)$/i);
  if (m) {
    take();
    if (m[3] === undefined) review.push({ line, reason: 'AMRAP set with no reps written' });
    return [withMeta(clean({ weight: Number(m[1]), reps: m[3] !== undefined ? Number(m[3]) : undefined, amrap: true, target: Number(m[2]), note: m[4].trim() || undefined }))];
  }
  // "215 got 10" -> fills the remaining slots up to the + slot.
  m = line.match(/^(\d+(?:\.\d+)?)\s+got\s+(\d+(?:\.\d+)?)(.*)$/i);
  if (m) {
    const w = Number(m[1]);
    const sets: SetEntry[] = [];
    let sl: Slot | undefined;
    while ((sl = take())) {
      if (sl.plus) {
        sets.push(withMeta(clean({ weight: w, reps: Number(m[2]), amrap: true, target: sl.reps, note: m[3].trim() || undefined })));
        break;
      }
      sets.push(clean({ weight: w, reps: sl.reps }));
    }
    if (!sets.length) sets.push(withMeta(clean({ weight: w, reps: Number(m[2]), amrap: true })));
    return sets;
  }

  // Plain numbers with optional units and trailing words.
  const nums: { n: number; unit?: string }[] = [];
  const words: string[] = [];
  const tokens = line
    .replace(/(\d)\s+lbs?\b/gi, '$1lb')
    .split(' ');
  let seenWord = false;
  for (const t of tokens) {
    const mm = t.match(new RegExp(`^~?(${NUM})(lbs?|s)?(\\?)?[,.]?$`, 'i'));
    if (mm && (!seenWord || /lb|s/i.test(mm[2] ?? ''))) nums.push({ n: num(mm[1]), unit: mm[2]?.toLowerCase().startsWith('l') ? 'lb' : mm[2] });
    else {
      seenWord = true;
      words.push(t);
    }
  }
  const bandsHere = bandsFromWords(words);
  const note = words.filter((w) => !COLORS[w.toLowerCase()]).join(' ').trim() || undefined;
  const explicit = nums.find((x) => x.unit === 'lb' || (x.unit === 's' && !SECONDS_NAME_RE.test(o.ex.name)));
  const bare = nums.filter((x) => x !== explicit).map((x) => x.n);
  if (!nums.length) return null;

  const mk = (s: SetEntry, sl?: Slot): SetEntry => {
    const set: SetEntry = {
      weight: s.weight ?? sl?.weight ?? o.scheme.weight,
      bands: bandsHere.length ? bandsHere : (sl?.bands ?? o.scheme.bands),
      reps: s.reps ?? sl?.reps,
    };
    if (o.scheme.seconds && set.reps !== undefined && !s.weight) {
      set.seconds = set.reps;
      delete set.reps;
    }
    if (sl?.plus) {
      set.amrap = true;
      set.target = sl.reps;
    }
    return withMeta(clean(set));
  };

  if (explicit) {
    // "40 lbs 8 7 8 7" = four sets at 40.
    const reps = bare.length ? bare : [undefined];
    const sets = reps.map((r) => mk({ weight: explicit.n, reps: r }, take()));
    if (note) sets[sets.length - 1].note = note;
    return sets;
  }
  if (bare.length === 1) {
    const sl = take();
    const n = bare[0];
    const asWeight =
      (sl && sl.reps !== undefined && sl.weight === undefined && !sl.bands) ||
      (!sl && o.scheme.numbersAreWeights) ||
      (o.ex.kind === 'main' && n >= 45 && (!sl || sl.weight === undefined) && !o.scheme.weight && sl?.reps !== undefined);
    const set = asWeight ? mk({ weight: n }, sl) : mk({ reps: n }, sl);
    return [note ? { ...set, note } : set];
  }
  if (bare.length === 2 && !o.scheme.bands && !bandsHere.length) {
    const sl = o.scheme.slots[o.slotIdx];
    const slotsWantReps = sl && sl.reps === undefined && (sl.weight !== undefined || sl.bands);
    const slotsWantWeights = sl && sl.reps !== undefined && sl.weight === undefined && bare.every((n) => n >= 20);
    if (slotsWantReps) return bare.map((n) => mk({ reps: n }, take()));
    if (slotsWantWeights) return bare.map((n) => mk({ weight: n }, take()));
    const [a, b] = bare;
    const set = a > b ? mk({ weight: a, reps: b }, take()) : mk({ weight: b, reps: a }, take());
    return [note ? { ...set, note } : set];
  }
  // Lists: "7 6 5 4 3" (reps), "135 145 155" (weights when the header gave reps), "10 10 10 8 8".
  const sl = o.scheme.slots[o.slotIdx];
  const weights = sl && sl.reps !== undefined && sl.weight === undefined && !sl.bands && bare.every((n) => n >= 20);
  const sets = bare.map((n) => (weights ? mk({ weight: n }, take()) : mk({ reps: n }, take())));
  if (note && sets.length) sets[sets.length - 1].note = note;
  return sets;
}

function clean(s: SetEntry): SetEntry {
  const out: SetEntry = {};
  for (const [k, v] of Object.entries(s)) {
    if (v === undefined || (Array.isArray(v) && !v.length)) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

function finishOpen(o: Open, review: ReviewItem[]) {
  const informative = o.scheme.slots.some((sl) => sl.reps !== undefined || sl.weight !== undefined || sl.bands);
  if (!o.hadSetLines && o.scheme.slots.length && !informative) {
    o.ex.note = [o.ex.note, `${o.scheme.slots.length} sets`].filter(Boolean).join('; ');
  } else if (!o.hadSetLines && o.scheme.slots.length) {
    // Header carried everything ("Bench 5x8+ 185 got 15", "Curls 3x12 - 25s").
    o.ex.sets = o.scheme.slots.map((sl) => {
      const set: SetEntry = clean({
        weight: sl.weight ?? o.scheme.weight,
        bands: sl.bands ?? o.scheme.bands,
        reps: sl.plus && o.scheme.missingResult ? undefined : sl.reps,
        amrap: sl.plus || undefined,
        target: sl.plus ? (sl as Slot & { target?: number }).target ?? sl.reps : undefined,
      });
      if (o.scheme.seconds && set.reps !== undefined) {
        set.seconds = set.reps;
        delete set.reps;
      }
      return set;
    });
    if (o.scheme.missingResult) review.push({ line: o.line, reason: 'AMRAP set with no reps written' });
  }
  if (o.ex.sets.length === 0 && o.scheme.slots.length === 0 && /\d/.test(o.line) && !o.ex.skipped) {
    review.push({ line: o.line, reason: "Couldn't read sets from this line" });
  }
}

export interface DateInfo {
  date: string;
  hadYear: boolean;
}

const DATE_RE = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s|$)\s*(.*)$/;

export function parseDateLine(line: string, headerYear: number): (DateInfo & { rest: string }) | null {
  const m = line.match(DATE_RE);
  if (!m) return null;
  const mo = Number(m[1]);
  const d = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let y = headerYear;
  if (m[3]) y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${y}-${p(mo)}-${p(d)}`, hadYear: !!m[3], rest: m[4] ?? '' };
}

export function parseSessionBlock(dateLine: string, body: string[], headerYear: number, order: number, now: string): ParsedSession {
  const head = normalize(dateLine);
  const dl = parseDateLine(head, headerYear)!;
  const review: ReviewItem[] = [];
  const excluded: string[] = [];
  const session: Session = {
    id: `import-${order}-${dl.date}`,
    date: dl.date,
    order,
    createdAt: now,
    tags: [],
    exercises: [],
    source: 'import',
    importFlags: [],
  };
  const notes: string[] = [];
  let bodyweight: number | undefined;

  // Tags and title from the date line.
  let rest = dl.rest;
  const tagMatches = rest.match(SESSION_TAG_RE) ?? [];
  session.tags = [...new Set(tagMatches.map((t) => t.toUpperCase()))];
  rest = rest.replace(SESSION_TAG_RE, ' ');
  const split = rest.match(SPLIT_RE);
  if (split) {
    session.title = split[1].charAt(0).toUpperCase() + split[1].slice(1);
    rest = rest.replace(SPLIT_RE, ' ');
  }
  const cardio = rest.match(CARDIO_RE);
  if (cardio) {
    session.exercises.push({
      name: 'Run', kind: 'cardio', sets: [],
      cardio: { miles: Number(cardio[1]), seconds: Number(cardio[2]) * 60 + Number(cardio[3]) },
    });
    rest = rest.replace(CARDIO_RE, ' ');
  }
  const bw = rest.match(/\bbulk start\s+(\d{3}(?:\.\d)?)/i);
  if (bw) bodyweight = Number(bw[1]);
  rest = rest.replace(/\s+/g, ' ').trim();
  if (rest) notes.push(rest);
  session.injuries = injuriesIn(rest);

  let open: Open | null = null;
  let lastMain: Open | null = null;
  const close = () => {
    if (open) {
      finishOpen(open, review);
      open = null;
    }
  };

  // A blank line separates exercises; two exercises with no blank line between them are a superset.
  let blankSinceLastExercise = true;
  for (const rawLine of body) {
    const line = normalize(rawLine);
    if (!line) {
      close();
      blankSinceLastExercise = true;
      continue;
    }
    if (IGNORED_RE.test(line) || OTHER_PEOPLE_RE.test(line)) {
      excluded.push(line);
      continue;
    }
    for (const inj of injuriesIn(line)) if (!session.injuries!.includes(inj)) session.injuries!.push(inj);

    const rating = line.match(RATING_RE);
    if (rating && !/\d+x/i.test(line)) {
      close();
      session.rating = Number(rating[1]);
      session.ratingNote = line.replace(RATING_RE, '').replace(/\s+/g, ' ').trim() || undefined;
      continue;
    }
    const gotLine = line.match(/^got\s+(\d+(?:\.\d+)?)\b(.*)$/i);
    if (gotLine && open && !(open as Open).hadSetLines) {
      // "Bench 5x8+ 165 ..." then "Got 18" on the next line.
      const o = open as Open;
      const plus = o.scheme.slots.filter((x) => x.plus).at(-1);
      if (plus) {
        (plus as Slot & { target?: number }).target = plus.reps;
        plus.reps = Number(gotLine[1]);
        o.scheme.missingResult = false;
        continue;
      }
    }
    if (/^build up to/i.test(line) && open) {
      (open as Open).ex.note = line;
      continue;
    }
    if (WARMUP_RE.test(line)) {
      close();
      session.exercises.push({ name: line, kind: 'warmup', sets: [] });
      continue;
    }
    if (open && (isSetLine(line) || parseBandLine(line))) {
      const o = open as Open;
      o.hadSetLines = true;
      // Consume header slots the line didn't use yet only through parseSetLine.
      const bandSet = !isSetLine(line) ? parseBandLine(line) : null;
      let sets: SetEntry[] | null;
      if (bandSet) {
        const sl = o.scheme.slots[o.slotIdx++];
        if (bandSet.reps === undefined && sl?.reps !== undefined) bandSet.reps = sl.reps;
        sets = [bandSet];
      } else {
        sets = parseSetLine(line, o, review);
      }
      if (sets === null) review.push({ line, reason: "Couldn't read this set" });
      else o.ex.sets.push(...sets);
      continue;
    }
    if (isSetLine(line) && !open) {
      review.push({ line, reason: 'Numbers with no exercise above them' });
      continue;
    }
    if (/^(no |\(|second set|outside warmup|inside warmup)/i.test(line) || /^shoulder$/i.test(line) || /^groin|^felt it/i.test(line)) {
      close();
      notes.push(line);
      continue;
    }

    // New exercise header.
    close();
    const { name: rawName, rest: schemeText } = splitHeader(line);
    let name = rawName.replace(/\s+-$/, '').trim();
    const skipped = SKIP_RE.test(line);
    const testInName = /\btest\b/i.test(name);
    const lift = mainLift(name);
    if (lift && testInName && !session.tags.includes('TEST')) session.tags.push('TEST');
    if (lift) name = lift === 'bench' ? 'Bench' : 'Strict Press';
    const ex: ExerciseEntry = { name, kind: lift ? 'main' : 'accessory', sets: [] };
    if (lift) ex.lift = lift;
    if (skipped) ex.skipped = true;
    const prev = session.exercises.at(-1);
    if (!blankSinceLastExercise && prev && (prev.kind === 'main' || prev.kind === 'accessory')) ex.superset = true;
    blankSinceLastExercise = false;
    const scheme = parseScheme(schemeText.replace(SKIP_RE, ' '), name, !!lift);
    const hdrFlags = flagsIn(schemeText);
    const noteBits = [scheme.note.replace(SKIP_RE, '').replace(/\(\s*\)/g, '').trim()].filter(Boolean);
    if (noteBits.length) ex.note = noteBits.join(' ');
    if (hdrFlags.length && scheme.slots.length) {
      const last = scheme.slots.at(-1) as Slot & { flags?: Flag[] };
      last.flags = hdrFlags;
    }
    if (/\?/.test(schemeText)) review.push({ line, reason: 'Uncertain number ("?")' });
    session.exercises.push(ex);
    open = { ex, scheme, slotIdx: 0, line, hadSetLines: false };
    if (lift) lastMain = open;
  }
  close();
  void lastMain;

  // Header flags onto the materialised last set.
  for (const e of session.exercises) {
    const flagged = e.sets.at(-1);
    if (flagged && e.note) {
      const f = flagsIn(e.note);
      if (f.length) flagged.flags = [...new Set([...(flagged.flags ?? []), ...f])];
    }
  }

  // A main lift line that is only a warmup ramp before the real one ("Bench 135, 185" then "Bench 5x4+").
  for (const lift of ['bench', 'strict'] as Lift[]) {
    const mains = session.exercises.filter((e) => e.kind === 'main' && e.lift === lift && !e.skipped);
    if (mains.length > 1) {
      for (const e of mains.slice(0, -1)) if (!e.sets.some((s) => s.amrap)) e.kind = 'warmup';
    }
  }

  // Lines like "Bench 135, 185, 205 5 5 3" that slipped through as a main lift with comma lists.
  session.notes = notes.join('\n') || undefined;
  if (!session.injuries!.length) delete session.injuries;
  if (!session.title && session.exercises.some((e) => e.kind === 'main' && e.lift === 'bench')) session.title = 'Bench day';
  if (!session.title && session.exercises.some((e) => e.kind === 'main' && e.lift === 'strict')) session.title = 'Strict day';

  return { session, raw: [dateLine, ...body], review, excluded, bodyweight, headerYear };
}

export function parseLog(text: string, now = new Date().toISOString(), defaultYear = new Date().getFullYear()): ParsedSession[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let year = defaultYear;
  const blocks: { dateLine: string; body: string[]; year: number }[] = [];
  let current: { dateLine: string; body: string[]; year: number } | null = null;
  for (const line of lines) {
    const n = normalize(line);
    const header = n.match(/^lifting\s+(\d{4})$/i);
    if (header) {
      year = Number(header[1]);
      current = null;
      continue;
    }
    if (parseDateLine(n, year)) {
      current = { dateLine: line, body: [], year };
      blocks.push(current);
      continue;
    }
    if (current) current.body.push(line);
  }
  const parsed = blocks.map((b, i) => parseSessionBlock(b.dateLine, b.body, b.year, i, now));
  flagDates(parsed);
  return parsed;
}

/** Flags out-of-order, duplicate and header-year-mismatch dates. Keeps file order; never re-dates. */
export function flagDates(parsed: ParsedSession[]) {
  const seen = new Map<string, number>();
  let prev: string | undefined;
  parsed.forEach((p, i) => {
    const s = p.session;
    const flags = (s.importFlags = (s.importFlags ?? []).filter((f) => !f.startsWith('Date')));
    if (prev && s.date < prev) flags.push(`Date out of order (after ${prev})`);
    if (seen.has(s.date)) flags.push(`Date duplicated (also entry #${seen.get(s.date)! + 1})`);
    const year = Number(s.date.slice(0, 4));
    if (year !== p.headerYear) flags.push(`Date year ${year} differs from file header ${p.headerYear}`);
    if (!seen.has(s.date)) seen.set(s.date, i);
    prev = s.date;
    if (!flags.length) delete s.importFlags;
  });
}

/** Re-parse one edited block (used by the preview's "fix" editor). */
export function reparse(p: ParsedSession, rawText: string, now: string): ParsedSession {
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((l) => parseDateLine(normalize(l), p.headerYear));
  if (first < 0) throw new Error('The first line needs a date like 12/16/26.');
  const out = parseSessionBlock(lines[first], lines.slice(first + 1), p.headerYear, p.session.order, now);
  out.session.id = p.session.id;
  return out;
}
