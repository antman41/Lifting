/** Writes sessions back out in Anthony's own note style, so they can live in the Notes app too. */
import { LIFT_NAMES, type Session, type SetEntry } from './types';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function dateText(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}/${d}/${String(y).slice(2)}`;
}

function setLine(x: SetEntry): string {
  const parts: string[] = [];
  if (x.bands?.length) parts.push(x.bands.map((b, i) => (i === 0 ? cap(b) : b)).join(' '));
  else if (x.weight !== undefined && x.weight > 0) parts.push(String(x.weight));
  if (x.amrap) parts.push(`${x.target ?? ''}+ got${x.reps !== undefined ? ` ${x.reps}` : ''}`.trim());
  else if (x.seconds !== undefined) parts.push(`${x.seconds} sec`);
  else if (x.reps !== undefined) parts.push(String(x.reps));
  if (x.flags?.length) parts.push(x.flags.map((f) => (f === 'warmup' ? 'WU' : f)).join(' '));
  if (x.note) parts.push(x.note);
  return parts.join(' ');
}

export function sessionToText(s: Session): string {
  const head = [dateText(s.date), s.title, ...s.tags].filter(Boolean).join(' ');
  const lines = [head];
  for (const e of s.exercises) {
    if (e.kind === 'warmup') {
      lines.push(e.name);
      continue;
    }
    if (e.kind === 'cardio') {
      const c = e.cardio ?? {};
      const t = c.seconds ? ` ${Math.floor(c.seconds / 60)}:${String(c.seconds % 60).padStart(2, '0')}` : '';
      lines.push(`${c.miles ?? ''} Mile run${t}`.trim());
      continue;
    }
    // Separate exercises get one blank line between them; supersets sit right under each other.
    if (!e.superset) lines.push('');
    const name = e.kind === 'main' && e.lift ? LIFT_NAMES[e.lift].replace('Strict Press', 'Strict') : e.name;
    lines.push(`${name}${e.skipped ? ' not today' : ''}${e.note ? ` (${e.note})` : ''}`);
    for (const x of e.sets) lines.push(setLine(x));
  }
  if (s.injuries?.length) lines.push('', `Tweaked: ${s.injuries.join(', ')}`);
  if (s.notes) lines.push('', s.notes);
  if (s.rating !== undefined) lines.push(`${s.ratingNote ? `${s.ratingNote} ` : 'Felt '}${s.rating}/5`);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function allToText(sessions: Session[]): string {
  const byYear = new Map<string, Session[]>();
  for (const s of sessions) {
    const y = s.date.slice(0, 4);
    byYear.set(y, [...(byYear.get(y) ?? []), s]);
  }
  return [...byYear.entries()]
    .map(([y, list]) => `Lifting ${y}\n${list.map(sessionToText).join('\n\n\n')}`)
    .join('\n\n\n');
}

/** Opens the share sheet (pick Notes), or copies to the clipboard where sharing isn't available. */
export async function shareText(text: string, title: string): Promise<'shared' | 'copied'> {
  if (navigator.share) {
    await navigator.share({ title, text });
    return 'shared';
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}

export interface NotesSettings {
  /** Run the Shortcut after every save. */
  autoSend: boolean;
  shortcutName: string;
}
export const DEFAULT_NOTES_SETTINGS: NotesSettings = { autoSend: false, shortcutName: 'Lifting Log' };

/**
 * Apple's documented URL for running a shortcut with text input:
 * shortcuts://run-shortcut?name=NAME&input=text&text=TEXT
 * The Shortcut appends the text to the "Lifting <year>" note, creating it if needed.
 */
export function shortcutUrl(name: string, text: string): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(text)}`;
}

export function runNotesShortcut(settings: NotesSettings, text: string) {
  // Notes' Append adds one line break itself; two more leave two blank lines between sessions.
  location.href = shortcutUrl(settings.shortcutName, `\n\n${text}`);
}
