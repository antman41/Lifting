import { useEffect, useState } from 'preact/hooks';
import { clearDraft, loadDraft, saveDraft, type Step } from '../draft';
import { BandDot, Chips, Stepper, toggle } from '../components';
import { applyMaxRule } from '../program';
import {
  deleteSession, exerciseNames, exerciseTimes, restsAfter, finalize, INJURY_AREAS, lastSetsFor, leadingWarmups, programHints, programTargets, setOrder, saveSession, SESSION_TAGS, SPLITS,
} from '../sessions';
import { getLoading, getNotesSettings, getPercents, useData } from '../store';
import { runNotesShortcut, sessionToText, shareText } from '../notes-text';
import {
  BAND_COLORS, type BandColor, type ExerciseEntry, type ExerciseKind, FLAGS, LIFT_NAMES, type Session, type SetEntry,
  WAVE_TARGET, WEEK_NAMES,
} from '../types';

export function SessionEditor({ initial, isNew, onClose }: { initial: Session; isNew: boolean; onClose: () => void }) {
  // A workout in progress is restored exactly as it was (sets, timers, arrow) after a reload or update.
  const [saved] = useState(() => {
    const d = loadDraft();
    return d && d.session.id === initial.id ? d : null;
  });
  // A saved workout can be resumed: timers and arrow come back and it's kept safe like a new one.
  const [resumed, setResumed] = useState(!isNew && !!saved?.resumed);
  const live = isNew || resumed;
  const [s, setS] = useState<Session>(() => structuredClone(saved?.session ?? initial));
  const names = useData(exerciseNames) ?? [];
  // Session clock and rest timer: nothing runs until "Start timer" is tapped.
  const [startedAt, setStartedAt] = useState<number | null>(saved?.startedAt ?? null);
  const [restStartedAt, setRestStartedAt] = useState<number | null>(saved?.restStartedAt ?? null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  const startTimer = () => {
    const t = Date.now();
    setNow(t);
    setStartedAt(t);
    setRestStartedAt(t);
  };
  const elapsed = startedAt === null ? 0 : Math.floor(Math.max(0, now - startedAt) / 1000);

  // Which set is up next: each Restart tap finishes the set the arrow is on and moves it along.
  const order = setOrder(s.exercises);
  const [pos, setPos] = useState(saved?.pos ?? 0);
  const [steps, setSteps] = useState<Step[]>(saved?.steps ?? []);
  useEffect(() => {
    if (live) saveDraft({ session: s, startedAt, restStartedAt, steps, pos, resumed: !isNew });
  }, [live, s, startedAt, restStartedAt, steps, pos]);
  const rests = restsAfter(s.exercises, order, pos);
  const current = live && startedAt !== null ? order[pos] : undefined;
  const resume = () => {
    const t = Date.now();
    // The clock carries on from how long the workout had already taken.
    setNow(t);
    setStartedAt(t - (s.durationSec ?? 0) * 1000);
    setRestStartedAt(t);
    // The arrow goes back to where it was at save, or else to the first set that isn't filled in.
    const at = s.nextSet;
    let k = at ? order.findIndex((o) => o.ex === at.ex && o.set === at.set) : -1;
    if (k < 0) k = order.findIndex((o) => s.exercises[o.ex].sets[o.set]?.reps === undefined);
    setPos(k >= 0 ? k : order.length);
    setResumed(true);
  };
  const times = startedAt === null ? new Map<number, number>() : exerciseTimes(steps, startedAt);
  /** Marks the arrow's set done. skipRest: move on without starting a rest (nothing goes into the rest trends). */
  const finishSet = (skipRest = false) => {
    const cur = order[pos];
    if (!cur) return;
    const at = Date.now();
    // Mark the set done: fill planned reps if still empty, and keep the time since the last rest started.
    const prev = steps.at(-1);
    const rested = !skipRest && restsAfter(s.exercises, order, pos);
    const exercises = s.exercises.slice();
    const e = { ...exercises[cur.ex], sets: exercises[cur.ex].sets.slice() };
    const x = { ...e.sets[cur.set] };
    if (x.reps === undefined && !x.amrap && x.target !== undefined) x.reps = x.target;
    if (prev && prev.rested !== false) x.restSec = Math.round((at - prev.at) / 1000);
    e.sets[cur.set] = x;
    exercises[cur.ex] = e;
    setS({ ...s, exercises });
    setSteps([...steps, { ...cur, at, rested }]);
    setPos(pos + 1);
    // One rest timer per superset round: it only restarts after the last exercise in the round.
    if (rested) setRestStartedAt(at);
    else if (skipRest) setRestStartedAt(null);
    setTimeout(() => document.querySelector('.set-row.current')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };
  const jumpTo = (ex: number, set: number) => {
    const k = order.findIndex((o) => o.ex === ex && o.set === set);
    if (k >= 0) setPos(k);
  };
  const targets = useData(async () => {
    if (!s.program) return [];
    return programTargets(s, await getPercents(s.program.lift), await getLoading());
  }, [s.program?.lift]);
  const hints = useData(async () => {
    if (!s.program) return [];
    return programHints(s, await getPercents(s.program.lift), await getLoading());
  }, [s.program?.lift]);

  const patch = (p: Partial<Session>) => setS({ ...s, ...p });
  const setEx = (i: number, e: ExerciseEntry) => {
    const exercises = s.exercises.slice();
    exercises[i] = e;
    patch({ exercises });
  };
  const removeEx = (i: number) => patch({ exercises: s.exercises.filter((_, j) => j !== i) });
  const addEx = () => patch({ exercises: [...s.exercises, { name: '', kind: 'accessory', sets: [{}] }] });

  const save = async () => {
    const amrapSet = s.exercises.find((e) => e.kind === 'main' && e.lift === s.program?.lift)?.sets.filter((x) => x.amrap).at(-1);
    if (s.program && s.program.week !== 4 && amrapSet && amrapSet.reps === undefined) {
      const ok = confirm(
        s.program.week === 3
          ? 'You haven\'t entered your + set reps. Save anyway? Your max will stay the same.'
          : 'You haven\'t entered your + set reps. Save anyway?',
      );
      if (!ok) return;
    }
    clearDraft();
    await saveSession(
      live && startedAt !== null
        ? {
            ...s,
            durationSec: Math.floor((Date.now() - startedAt) / 1000),
            nextSet: order[pos],
            exercises: s.exercises.map((e, i) => (times.get(i) ? { ...e, durationSec: (resumed ? e.durationSec ?? 0 : 0) + times.get(i)! } : e)),
          }
        : s,
    );
    onClose();
    // Only brand-new workouts go to Notes automatically; an edit would add a second copy.
    const notes = await getNotesSettings();
    if (isNew && notes.autoSend) runNotesShortcut(notes, sessionToText(finalize(s)));
  };
  const cancel = () => {
    if (isNew) {
      if (!confirm('Discard this workout? Nothing in it will be saved.')) return;
      clearDraft();
    } else if (resumed) {
      if (!confirm('Stop without saving? Anything you added since you tapped Resume will be lost.')) return;
      clearDraft();
    }
    onClose();
  };
  const remove = async () => {
    if (!confirm('Delete this session? This cannot be undone (unless you have a backup).')) return;
    await deleteSession(s.id);
    onClose();
  };

  const p = s.program;
  const mainIdx = s.exercises.findIndex((e) => e.kind === 'main' && e.lift === p?.lift);
  const amrapReps = mainIdx >= 0 ? s.exercises[mainIdx].sets.filter((x) => x.amrap).at(-1)?.reps : undefined;

  return (
    <section class="editor">
      <div class="editor-bar">
        <button class="link" onClick={cancel}>Cancel</button>
        <div class="editor-title">
          <strong>{isNew ? 'New session' : resumed ? 'Resumed session' : 'Edit session'}</strong>
          {live && startedAt !== null ? (
            <span class="session-clock" aria-label="Session time">{clock(elapsed)}</span>
          ) : isNew ? (
            <button class="start-timer" onClick={startTimer}>▶ Start timer</button>
          ) : !isNew && !resumed ? (
            <button class="start-timer" onClick={resume}>▶ Resume workout</button>
          ) : s.durationSec ? (
            <span class="muted small">Took {clock(s.durationSec)}</span>
          ) : null}
        </div>
        <button class="link strong" onClick={save}>Save</button>
      </div>
      {live && startedAt !== null && <RestTimer now={now} startedAt={restStartedAt} rests={rests} onRestart={() => finishSet()} onSkip={() => finishSet(true)} nextLabel={current ? nextSetLabel(s.exercises[current.ex], current.set) : 'All sets done'} />}

      {p && (
        <div class="card program-card">
          <div class="lift-head">
            <h2 class="lift-title">{LIFT_NAMES[p.lift]}</h2>
            <span class={`pill week-${p.week}`}>{p.week === 4 ? 'Deload' : `${p.wave} · ${WEEK_NAMES[p.week]}`}</span>
          </div>
          <p class="muted small">Based on max {p.max} lb. This session moves the program forward.</p>
          {p.week === 3 && (
            <p class="ok">
              {amrapReps === undefined
                ? `Enter your + set reps. Target ${WAVE_TARGET[p.wave]}.`
                : `New max: ${applyMaxRule(p.max, p.wave, amrapReps)} lb (${amrapReps - WAVE_TARGET[p.wave] > 0 ? '+' : ''}${amrapReps - WAVE_TARGET[p.wave]} vs target)`}
            </p>
          )}
        </div>
      )}

      {s.exercises.map((e, i) => (
        <ExerciseCard
          key={i}
          ex={e}
          names={names}
          targets={i === mainIdx && targets ? [...Array(leadingWarmups(e)).fill(undefined), ...targets] : undefined}
          hints={i === mainIdx && hints ? [...Array(leadingWarmups(e)).fill(undefined), ...hints] : undefined}
          currentSet={current?.ex === i ? current.set : undefined}
          doneSets={steps.filter((st) => st.ex === i).map((st) => st.set)}
          timeSec={times.get(i) ?? e.durationSec}
          onJump={current ? (set) => jumpTo(i, set) : undefined}
          startOpen={i === mainIdx || e.kind === 'main' || !e.name}
          date={s.date}
          canSuperset={i > 0 && s.exercises[i - 1].kind !== 'warmup' && s.exercises[i - 1].kind !== 'cardio'}
          onChange={(x) => setEx(i, x)}
          onRemove={() => removeEx(i)}
        />
      ))}
      <button class="btn" onClick={addEx}>+ Add exercise</button>

      <h2>Session</h2>
      <div class="card">
        <label class="field">
          <span>Date</span>
          <input type="date" value={s.date} onInput={(e) => patch({ date: (e.target as HTMLInputElement).value })} />
        </label>
        <label class="field">
          <span>Split / title</span>
          <input list="splits" value={s.title ?? ''} onInput={(e) => patch({ title: (e.target as HTMLInputElement).value })} />
          <datalist id="splits">{SPLITS.map((x) => <option key={x} value={x} />)}</datalist>
        </label>
        <span class="label">Tags</span>
        <Chips options={SESSION_TAGS} selected={s.tags} onToggle={(t) => patch({ tags: toggle(s.tags, t) })} />
        <span class="label">How did it feel? (1–5)</span>
        <div class="seg">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} class={s.rating === n ? 'on' : ''} onClick={() => patch({ rating: s.rating === n ? undefined : n })}>{n}</button>
          ))}
        </div>
        <span class="label">Anything bother you?</span>
        <Chips options={INJURY_AREAS} selected={s.injuries ?? []} onToggle={(t) => patch({ injuries: toggle(s.injuries, t) })} />
        <label class="field">
          <span>Notes</span>
          <textarea value={s.notes ?? ''} onInput={(e) => patch({ notes: (e.target as HTMLTextAreaElement).value })} />
        </label>
      </div>

      <button class="btn primary" onClick={save}>Save session</button>
      <button class="btn" onClick={async () => {
        try {
          const notes = await getNotesSettings();
          if (notes.autoSend) return runNotesShortcut(notes, sessionToText(finalize(s)));
          const how = await shareText(sessionToText(finalize(s)), s.date);
          if (how === 'copied') alert('Copied. Paste it into your notes.');
        } catch { /* closed the share sheet */ }
      }}>Send to Notes</button>
      {!isNew && <button class="btn danger" onClick={remove}>Delete session</button>}
    </section>
  );
}

const KINDS: ExerciseKind[] = ['accessory', 'warmup', 'cardio'];

function ExerciseCard({
  ex, names, targets, hints, startOpen, date, canSuperset, currentSet, doneSets, timeSec, onJump, onChange, onRemove,
}: {
  ex: ExerciseEntry;
  names: string[];
  targets?: (number | undefined)[];
  hints?: ({ pct: number; exact: number } | undefined)[];
  currentSet?: number;
  doneSets: number[];
  timeSec?: number;
  onJump?: (set: number) => void;
  startOpen: boolean;
  date: string;
  canSuperset: boolean;
  onChange: (e: ExerciseEntry) => void;
  onRemove: () => void;
}) {
  const [bandMode, setBandMode] = useState(() => ex.sets.some((x) => x.bands?.length));
  const setSet = (i: number, x: SetEntry) => {
    const sets = ex.sets.slice();
    sets[i] = x;
    onChange({ ...ex, sets });
  };
  const addSet = () => {
    const last = ex.sets.at(-1);
    const copy: SetEntry = last ? { weight: last.weight, bands: last.bands, reps: last.reps, seconds: last.seconds } : {};
    onChange({ ...ex, sets: [...ex.sets, copy] });
  };
  const fillLast = async () => {
    const sets = await lastSetsFor(ex.name, date);
    if (sets) {
      onChange({ ...ex, sets: sets.map((x) => ({ weight: x.weight, bands: x.bands, reps: x.reps, seconds: x.seconds })) });
      setBandMode(sets.some((x) => x.bands?.length));
    }
  };
  const isMain = ex.kind === 'main';
  const [open, setOpen] = useState(startOpen);
  const isCurrent = currentSet !== undefined;
  useEffect(() => {
    if (isCurrent) setOpen(true);
  }, [isCurrent]);
  const timeTag = timeSec ? <span class="ex-time">⏱ {clock(timeSec)}</span> : null;

  if (ex.kind === 'warmup' && !ex.sets.length) {
    return (
      <label class="card ex-warm">
        <input type="checkbox" checked={!ex.skipped} onChange={() => onChange({ ...ex, skipped: !ex.skipped || undefined })} />
        <span>{ex.name}</span>
        <span class="muted small">warm-up</span>
      </label>
    );
  }
  const done = ex.sets.filter((x) => x.reps !== undefined || x.seconds !== undefined).length;
  const top = ex.sets.filter((x) => x.weight).at(-1);
  const summary = ex.skipped ? 'Skipped' : `${ex.sets.length} set${ex.sets.length === 1 ? '' : 's'}${top ? ` · up to ${top.weight} lb` : ''}${done ? ` · ${done} filled in` : ''}`;

  if (!open) {
    return (
      <button class={`card ex-card ex-collapsed ${ex.skipped ? 'skipped' : ''} ${ex.superset && canSuperset ? 'superset' : ''}`} onClick={() => setOpen(true)}>
        <span class="ex-collapsed-name">{ex.name || 'New exercise'} {timeTag}</span>
        <span class="muted small">{ex.note?.startsWith('Plan: ') ? ex.note : summary}</span>
        <span class="ex-chevron" aria-hidden="true">▸</span>
      </button>
    );
  }

  return (
    <div class={`card ex-card ${ex.skipped ? 'skipped' : ''} ${ex.superset && canSuperset ? 'superset' : ''}`}>
      {ex.superset && canSuperset && <div class="superset-tag">Superset with exercise above</div>}
      {isMain ? (
        <h3 class="ex-title">{ex.name} {timeTag}</h3>
      ) : (
        <>
          <button class="ex-close" onClick={() => setOpen(false)} aria-label="Collapse">▾ Done with this one</button>
          <input
            class="ex-name"
            list="ex-names"
            placeholder="Exercise (e.g. Skull crushers)"
            value={ex.name}
            onInput={(e) => onChange({ ...ex, name: (e.target as HTMLInputElement).value })}
          />
          <datalist id="ex-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
          <div class="ex-tools">
            <select value={ex.kind} onChange={(e) => onChange({ ...ex, kind: (e.target as HTMLSelectElement).value as ExerciseKind })}>
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <button class={bandMode ? 'mini on' : 'mini'} onClick={() => setBandMode(!bandMode)}>Bands</button>
            <button class="mini" onClick={fillLast} disabled={!ex.name.trim()}>Last time</button>
            <button class={ex.skipped ? 'mini on' : 'mini'} onClick={() => onChange({ ...ex, skipped: !ex.skipped })}>Skipped</button>
            {canSuperset && (
              <button class={ex.superset ? 'mini on' : 'mini'} onClick={() => onChange({ ...ex, superset: !ex.superset || undefined })}>Superset ↑</button>
            )}
          </div>
        </>
      )}

      <input
        class="ex-note-input"
        placeholder="Note (optional)"
        value={ex.note ?? ''}
        onInput={(e) => onChange({ ...ex, note: (e.target as HTMLInputElement).value || undefined })}
      />
      {ex.kind === 'cardio' ? (
        <div class="row">
          <label class="field"><span>Miles</span>
            <input type="number" inputMode="decimal" value={ex.cardio?.miles ?? ''} onInput={(e) => onChange({ ...ex, cardio: { ...ex.cardio, miles: Number((e.target as HTMLInputElement).value) || undefined } })} />
          </label>
          <label class="field"><span>Time (min)</span>
            <input type="number" inputMode="decimal" value={ex.cardio?.seconds ? ex.cardio.seconds / 60 : ''} onInput={(e) => onChange({ ...ex, cardio: { ...ex.cardio, seconds: Math.round(Number((e.target as HTMLInputElement).value) * 60) || undefined } })} />
          </label>
        </div>
      ) : (
        ex.sets.map((x, i) => (
          <SetRow
            key={i}
            n={i + 1 - leadingWarmups(ex)}
            set={x}
            bandMode={bandMode}
            target={targets?.[i] ?? x.target}
            hint={hints?.[i]}
            current={currentSet === i}
            done={doneSets.includes(i)}
            onJump={onJump ? () => onJump(i) : undefined}
            onChange={(y) => setSet(i, y)}
            onRemove={() => onChange({ ...ex, sets: ex.sets.filter((_, j) => j !== i) })}
          />
        ))
      )}

      {ex.kind !== 'cardio' && (
        <div class="row">
          <button class="btn small-btn" onClick={addSet}>+ Set</button>
          {!isMain && <button class="btn small-btn danger" onClick={onRemove}>Remove</button>}
        </div>
      )}
    </div>
  );
}

function SetRow({
  n, set, bandMode, target, hint, current, done, onJump, onChange, onRemove,
}: {
  n: number;
  current?: boolean;
  done?: boolean;
  onJump?: () => void;
  hint?: { pct: number; exact: number };
  set: SetEntry;
  bandMode: boolean;
  target?: number;
  onChange: (s: SetEntry) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div class={`set-row${set.amrap ? ' amrap' : ''}${current ? ' current' : ''}${done ? ' done' : ''}${set.flags?.includes('warmup') ? ' warm' : ''}`}>
      {current && <div class="set-arrow">▶ You're on this set</div>}
      <div class="set-line">
        <button class="set-n" onClick={() => setOpen(!open)} aria-label="more options">
          {done ? '✓' : set.flags?.includes('warmup') ? 'W' : n}
          {set.flags?.some((f) => f !== 'warmup') ? '•' : ''}
        </button>
        {bandMode ? null : (
          <Stepper wide label="weight" value={set.weight} step={5} onChange={(v) => onChange({ ...set, weight: v })} placeholder="lb" />
        )}
        {bandMode && <span class="band-label">{set.bands?.length ? set.bands.join(' + ') : 'Pick bands'}</span>}
        <Stepper
          label="reps"
          value={set.reps}
          onChange={(v) => onChange({ ...set, reps: v })}
          base={target}
          placeholder={target !== undefined ? `${target}${set.amrap ? '+' : ''}` : 'reps'}
        />
      </div>
      {hint && <div class="set-hint">{Number.isInteger(hint.pct) ? hint.pct : hint.pct.toFixed(1)}% of max · exact {hint.exact} lb</div>}
      {bandMode && (
          <div class="band-pick">
            {BAND_COLORS.map((c) => (
              <button
                key={c}
                class={set.bands?.includes(c) ? 'band on' : 'band'}
                onClick={() => onChange({ ...set, bands: toggle(set.bands, c) as BandColor[] })}
                aria-label={c}
              >
                <BandDot color={c} />
              </button>
            ))}
          </div>
      )}
      {open && (
        <div class="set-more">
          <Chips options={FLAGS} selected={set.flags ?? []} onToggle={(f) => onChange({ ...set, flags: toggle(set.flags, f) })} />
          <div class="row">
            <label class="check"><input type="checkbox" checked={!!set.amrap} onChange={() => onChange({ ...set, amrap: !set.amrap || undefined })} /> + set (AMRAP)</label>
            {onJump && !current && <button class="mini" onClick={() => { onJump(); setOpen(false); }}>I'm on this set</button>}
            <button class="mini danger" onClick={onRemove}>Delete set</button>
          </div>
          <input placeholder="Set note" value={set.note ?? ''} onInput={(e) => onChange({ ...set, note: (e.target as HTMLInputElement).value || undefined })} />
        </div>
      )}
    </div>
  );
}

function clock(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const REST_KEY = 'restSeconds';

/**
 * Rest timer: counts down from the set length (default 3:00, adjustable, remembered).
 * At zero the screen flashes and keeps flashing, counting the extra time, until Restart is tapped.
 */
function RestTimer({
  now, startedAt, rests, onRestart, onSkip, nextLabel,
}: { now: number; startedAt: number | null; rests: boolean; onRestart: () => void; onSkip: () => void; nextLabel: string }) {
  const [length, setLength] = useState(() => Number(localStorage.getItem(REST_KEY)) || 180);
  // startedAt null: the last set was done with "No rest", so the timer sits idle.
  const idle = startedAt === null;
  const left = idle ? length : length - Math.floor(Math.max(0, now - startedAt) / 1000);
  const done = !idle && left <= 0;
  const adjust = (d: number) => {
    const next = Math.max(15, Math.min(15 * 60, length + d));
    setLength(next);
    localStorage.setItem(REST_KEY, String(next));
  };
  return (
    <>
      {done && <div class="rest-flash" aria-hidden="true" />}
      <div class={done ? 'rest-bar done' : 'rest-bar'}>
        <div class="rest-time">
          <span class="muted small">{idle ? 'No rest' : done ? 'Rest over' : 'Rest'}</span>
          <b>{idle ? '—' : done ? `+${clock(-left)}` : clock(left)}</b>
        </div>
        <button class="mini" onClick={() => adjust(-30)} aria-label="30 seconds shorter">−30s</button>
        <span class="rest-len muted small">{clock(length)}</span>
        <button class="mini" onClick={() => adjust(30)} aria-label="30 seconds longer">+30s</button>
        <button class={done ? 'mini on' : 'mini'} onClick={onRestart}>{rests ? 'Restart' : 'Next ↓'}</button>
        <div class="rest-next muted small">
          <span>
            Up next: {nextLabel}.{' '}
            {rests ? 'After each set: Restart to rest, or No rest to go straight on.' : 'Superset: tap Next to go straight to the other exercise; rest starts after it.'}
          </span>
          {rests && <button class="mini" onClick={onSkip}>No rest →</button>}
        </div>
      </div>
    </>
  );
}

function nextSetLabel(e: ExerciseEntry | undefined, set: number) {
  if (!e) return '';
  const lead = leadingWarmups(e);
  return set < lead ? `${e.name} warm-up ${set + 1}` : `${e.name} set ${set + 1 - lead}`;
}
