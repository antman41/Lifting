import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { allSessions, useData } from '../store';
import { sessionHeadline, sessionSummary } from '../sessions';
import type { Session } from '../types';
import { SessionEditor } from './session-editor';
import { loadDraft } from '../draft';
import { blankSession } from '../sessions';

export interface LogProps {
  draft?: Session;
  onDraftUsed: () => void;
  onOpenImport: () => void;
}

const PAGE = 40;

export function Log({ draft, onDraftUsed, onOpenImport }: LogProps) {
  const sessions = useData(allSessions);
  const [editing, setEditing] = useState<{ session: Session; isNew: boolean } | null>(() => {
    if (draft) return { session: draft, isNew: true };
    // Bring back a workout that was open when the app reloaded or you switched tabs.
    const open = loadDraft();
    return open ? { session: open.session, isNew: !open.resumed } : null;
  });
  const [shown, setShown] = useState(PAGE);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (draft) onDraftUsed();
  }, [draft]);

  if (editing) {
    return <SessionEditor initial={editing.session} isNew={editing.isNew} onClose={() => setEditing(null)} />;
  }

  const q = query.trim().toLowerCase();
  const list = (sessions ?? [])
    .slice()
    .reverse()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.order - a.order))
    .filter((s) => !q || JSON.stringify(s).toLowerCase().includes(q));

  return (
    <section>
      <h1>Log</h1>
      <button class="btn primary" onClick={() => setEditing({ session: blankSession(), isNew: true })}>
        + New session (extra day)
      </button>
      <button class="btn" onClick={onOpenImport}>Import my notes</button>
      <p class="muted small" style={{ marginTop: '10px' }}>
        Program days start from the Today tab so they move the program forward.
      </p>
      <input class="search" type="search" placeholder="Search sessions" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
      {list.length === 0 && <p class="muted">No sessions yet.</p>}
      <ul class="session-list">
        {list.slice(0, shown).map((s, i, arr) => (
          <Fragment key={s.id}>
          {(i === 0 || arr[i - 1].date.slice(0, 7) !== s.date.slice(0, 7)) && (
            <li key={`m-${s.date.slice(0, 7)}`} class="month-head">{monthName(s.date)}</li>
          )}
          <li key={s.id}>
            <button class="session-row" onClick={() => setEditing({ session: s, isNew: false })}>
              <div class="session-top">
                <span class="session-date">{formatDate(s.date)}</span>
                <span class="session-title">{sessionHeadline(s)}</span>
                {s.rating !== undefined && <span class="rating">{s.rating}/5</span>}
              </div>
              <div class="session-sum muted">{sessionSummary(s) || s.notes || '—'}</div>
              {(s.importFlags?.length || s.injuries?.length) ? (
                <div class="session-flags">
                  {s.injuries?.map((i) => <span key={i} class="tag injury">{i}</span>)}
                  {s.importFlags?.map((f) => <span key={f} class="tag warn">{f}</span>)}
                </div>
              ) : null}
            </button>
          </li>
          </Fragment>
        ))}
      </ul>
      {list.length > shown && (
        <button class="btn" onClick={() => setShown(shown + PAGE)}>Show more</button>
      )}
    </section>
  );
}

export function formatDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' });
}

function monthName(iso: string) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString([], { month: 'long', year: 'numeric' });
}
