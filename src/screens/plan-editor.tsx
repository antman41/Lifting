import { useEffect, useState } from 'preact/hooks';
import { Stepper } from '../components';
import { listNames } from '../friend';
import { sync } from '../link';
import { activeItems, editPlan, getPlan, planFromSuggestions } from '../plan';
import { exerciseNames } from '../sessions';
import { todayISO, useData } from '../store';
import { LIBRARY, type Suggestion } from '../suggest';
import { formatDate } from './log';

/** Edits the strict day exercise list, which linked friends share. */
export function PlanEditor({ friends, suggestions, onClose }: { friends: string[]; suggestions: Suggestion[]; onClose: () => void }) {
  const plan = useData(getPlan);
  const logged = useData(exerciseNames) ?? [];
  const [name, setName] = useState('');
  useEffect(() => {
    // Offline is fine: changes are sent the next time there's signal.
    sync().catch(() => undefined);
  }, []);
  if (!plan) return null;

  const items = activeItems(plan);
  const last = plan.reduce<(typeof plan)[number] | undefined>((a, b) => (!a || b.at > a.at ? b : a), undefined);
  const names = [...new Set([...logged, ...LIBRARY.map((e) => e.name)])];
  const add = async () => {
    if (!name.trim()) return;
    await editPlan({ type: 'add', name });
    setName('');
  };
  const clear = () => confirm(friends.length
    ? `Empty the list for you, ${listNames(friends)}? You'll each go back to the app's own suggestions.`
    : "Empty the list? You'll go back to the app's own suggestions.") && editPlan({ type: 'clear' });

  return (
    <section>
      <div class="editor-bar">
        <span />
        <strong>Strict day exercises</strong>
        <button class="link strong" onClick={onClose}>Done</button>
      </div>
      <p class="muted small">
        {friends.length
          ? `Shared with ${listNames(friends)}. Any of you can change it. Weights come from your own log, and only the exercises you enter reps for get saved to it.`
          : 'This list replaces the suggested exercises on strict day. Link with a friend in the Friend tab to share it.'}
      </p>
      {items.length === 0 && (
        <div class="card">
          <p>No list yet, so strict day uses the app's suggestions: {suggestions.map((s) => s.exercise).join(', ')}.</p>
          <button class="btn primary" onClick={() => planFromSuggestions(suggestions)}>Start with these</button>
        </div>
      )}
      {items.map((i, k) => (
        <div class="card plan-item" key={i.id}>
          <div class="plan-head">
            <strong>{i.name}</strong>
            <button class="mini" disabled={k === 0} aria-label={`Move ${i.name} up`} onClick={() => editPlan({ type: 'move', id: i.id, by: -1 })}>↑</button>
            <button class="mini" disabled={k === items.length - 1} aria-label={`Move ${i.name} down`} onClick={() => editPlan({ type: 'move', id: i.id, by: 1 })}>↓</button>
            <button class="mini danger" aria-label={`Remove ${i.name}`} onClick={() => editPlan({ type: 'remove', id: i.id })}>Remove</button>
          </div>
          <div class="row">
            <div><span class="label">Sets</span>
              <Stepper label={`${i.name} sets`} value={i.sets} min={1} onChange={(v) => v !== undefined && editPlan({ type: 'change', id: i.id, sets: v })} />
            </div>
            <div><span class="label">Reps</span>
              <Stepper label={`${i.name} reps`} value={i.reps} min={1} base={10} placeholder="auto" onChange={(v) => editPlan({ type: 'change', id: i.id, reps: v ?? null })} />
            </div>
          </div>
        </div>
      ))}
      <h2>Add an exercise</h2>
      <div class="card">
        <input list="plan-names" aria-label="Exercise to add" placeholder="Exercise (e.g. Skull crushers)" maxLength={40} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        <datalist id="plan-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
        <button class="btn" disabled={!name.trim()} onClick={add}>Add</button>
      </div>
      {last && (
        <p class="muted small" style={{ marginTop: '12px' }}>Last change{last.by ? ` by ${last.by}` : ''}: {formatDate(todayISO(new Date(last.at)))}</p>
      )}
      {items.length > 0 && <button class="btn danger" onClick={clear}>Use the app's suggestions instead</button>}
    </section>
  );
}
