import { useMemo, useState } from 'preact/hooks';
import { db } from '../db';
import { flagDates, type ParsedSession, parseLog, reparse } from '../import/parse';
import { sessionHeadline, setText } from '../sessions';
import { notifyChange } from '../store';
import { formatDate } from './log';

type Filter = 'all' | 'review' | 'dates';

export function Import({ onClose }: { onClose: () => void }) {
  const [text, setText_] = useState('');
  const [items, setItems] = useState<ParsedSession[] | null>(null);
  const [included, setIncluded] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<Filter>('all');
  const [replace, setReplace] = useState(true);
  const [done, setDone] = useState<string>('');
  const [open, setOpen] = useState<number | null>(null);

  const parse = () => {
    const parsed = parseLog(text);
    setItems(parsed);
    setIncluded(new Set(parsed.map((_, i) => i)));
    setFilter(parsed.some((p) => p.review.length) ? 'review' : 'all');
  };

  const loadFile = async (e: Event) => {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    const body = await f.text();
    setText_((t) => (t ? `${t}\n\n` : '') + body);
  };

  const [pasteErr, setPasteErr] = useState('');
  const pasteClipboard = async () => {
    setPasteErr('');
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) return setPasteErr('Your clipboard is empty. Copy your notes first.');
      setText_((t) => (t.trim() ? `${t}\n\n` : '') + clip);
    } catch {
      setPasteErr('iPhone blocked reading the clipboard. Tap and hold in the box below, then tap Paste.');
    }
  };

  const stats = useMemo(() => {
    if (!items) return null;
    return {
      sessions: items.length,
      review: items.filter((p) => p.review.length).length,
      reviewLines: items.reduce((n, p) => n + p.review.length, 0),
      dates: items.filter((p) => p.session.importFlags?.length).length,
      excluded: items.reduce((n, p) => n + p.excluded.length, 0),
      injuries: items.filter((p) => p.session.injuries?.length).length,
      bodyweight: items.filter((p) => p.bodyweight).length,
    };
  }, [items]);

  const update = (i: number, p: ParsedSession) => {
    const next = items!.slice();
    next[i] = p;
    flagDates(next);
    setItems(next);
  };

  const save = async () => {
    if (!items) return;
    const chosen = items.filter((_, i) => included.has(i));
    const now = new Date().toISOString();
    await db.transaction('rw', db.sessions, db.bodyweight, async () => {
      if (replace) {
        await db.sessions.where('id').startsWith('import-').delete();
        await db.bodyweight.filter((b) => b.id.startsWith('import-')).delete();
      }
      await db.sessions.bulkPut(chosen.map((p) => ({ ...p.session, createdAt: now })));
      const bw = chosen.filter((p) => p.bodyweight).map((p) => ({ id: `import-${p.session.date}`, date: p.session.date, lb: p.bodyweight! }));
      if (bw.length) await db.bodyweight.bulkPut(bw);
    });
    notifyChange();
    setDone(`Saved ${chosen.length} sessions.`);
  };

  if (done) {
    return (
      <section>
        <h1>Import</h1>
        <div class="card"><p class="ok">{done}</p><p class="muted">They're in the Log tab, and the Progress tab uses them.</p></div>
        <button class="btn primary" onClick={onClose}>Done</button>
      </section>
    );
  }

  if (!items) {
    return (
      <section>
        <div class="editor-bar">
          <button class="link" onClick={onClose}>Cancel</button>
          <strong>Import notes</strong>
          <span />
        </div>
        <p class="muted small">
          Paste your notes, starting with the "Lifting 2025" or "Lifting 2026" line so dates get the right year. You can paste
          both files one after the other.
        </p>
        <button class="btn primary" onClick={pasteClipboard}>Paste copied notes</button>
        {pasteErr && <p class="error">{pasteErr}</p>}
        {text.trim() && <p class="ok">{text.split('\n').length} lines ready.</p>}
        <textarea class="paste" value={text} placeholder={'Lifting 2026\n1/6/26 Back and Bi\'s\n...'} onInput={(e) => setText_((e.target as HTMLTextAreaElement).value)} />
        <label class="btn file-btn">
          Or choose a .txt file
          <input type="file" accept=".txt,text/plain" hidden onChange={loadFile} />
        </label>
        <button class="btn primary" disabled={!text.trim()} onClick={parse}>Read my notes</button>
        {text.trim() && <button class="btn" onClick={() => setText_('')}>Clear</button>}
        <p class="muted small">Nothing is saved until you review the preview and tap Save.</p>
      </section>
    );
  }

  const shown = items
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => filter === 'all' || (filter === 'review' ? p.review.length : p.session.importFlags?.length));

  return (
    <section>
      <div class="editor-bar">
        <button class="link" onClick={() => setItems(null)}>Back</button>
        <strong>Preview</strong>
        <button class="link strong" onClick={save}>Save</button>
      </div>
      {stats && (
        <div class="card">
          <p>
            <strong>{stats.sessions}</strong> sessions read. <strong>{included.size}</strong> will be saved.
          </p>
          <p class="muted small">
            {stats.reviewLines} lines to review in {stats.review} sessions · {stats.dates} date warnings · {stats.excluded} lines
            from other people skipped · {stats.injuries} sessions with injury notes · {stats.bodyweight} bodyweights found
          </p>
          <label class="check"><input type="checkbox" checked={replace} onChange={() => setReplace(!replace)} /> Replace sessions from an earlier import</label>
        </div>
      )}
      <div class="seg">
        <button class={filter === 'review' ? 'on' : ''} onClick={() => setFilter('review')}>Review ({stats?.review})</button>
        <button class={filter === 'dates' ? 'on' : ''} onClick={() => setFilter('dates')}>Dates ({stats?.dates})</button>
        <button class={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>All</button>
      </div>
      {shown.length === 0 && <p class="muted">Nothing here.</p>}
      {shown.map(({ p, i }) => (
        <PreviewCard
          key={p.session.id}
          p={p}
          included={included.has(i)}
          expanded={open === i}
          onToggleOpen={() => setOpen(open === i ? null : i)}
          onInclude={() => {
            const n = new Set(included);
            n.has(i) ? n.delete(i) : n.add(i);
            setIncluded(n);
          }}
          onChange={(np) => update(i, np)}
        />
      ))}
      <button class="btn primary" onClick={save}>Save {included.size} sessions</button>
    </section>
  );
}

function PreviewCard({
  p, included, expanded, onToggleOpen, onInclude, onChange,
}: {
  p: ParsedSession;
  included: boolean;
  expanded: boolean;
  onToggleOpen: () => void;
  onInclude: () => void;
  onChange: (p: ParsedSession) => void;
}) {
  const [raw, setRaw] = useState(p.raw.join('\n'));
  const [err, setErr] = useState('');
  const s = p.session;
  return (
    <div class={`card preview ${included ? '' : 'excluded'}`}>
      <div class="preview-head" onClick={onToggleOpen}>
        <span class="session-date">{formatDate(s.date)}</span>
        <span class="session-title">{sessionHeadline(s)} {s.tags.map((t) => <span key={t} class="tag">{t}</span>)}</span>
        <span class="muted">{expanded ? '▾' : '▸'}</span>
      </div>
      {(s.importFlags?.length || p.review.length || s.injuries?.length) ? (
        <div class="session-flags">
          {s.importFlags?.map((f) => <span key={f} class="tag warn">{f}</span>)}
          {p.review.map((r, k) => <span key={k} class="tag warn">⚠ {r.reason}: “{r.line}”</span>)}
          {s.injuries?.map((x) => <span key={x} class="tag injury">{x}</span>)}
        </div>
      ) : null}
      {expanded && (
        <div class="preview-body">
          <ul class="preview-ex">
            {s.exercises.filter((e) => e.kind !== 'warmup').map((e, k) => (
              <li key={k} class={e.skipped ? 'skipped' : ''}>
                <strong>{e.name}</strong>{e.kind === 'main' ? ' (main)' : ''}{e.skipped ? ' — skipped' : ''}: {e.sets.map(setText).join(', ') || (e.cardio ? `${e.cardio.miles} mi` : '—')}
                {e.note ? <span class="muted"> · {e.note}</span> : null}
              </li>
            ))}
            {s.rating !== undefined && <li>Rating {s.rating}/5 {s.ratingNote ? `· ${s.ratingNote}` : ''}</li>}
            {p.excluded.length > 0 && <li class="muted">Skipped (other people): {p.excluded.join(' · ')}</li>}
            {p.bodyweight && <li>Bodyweight {p.bodyweight} lb</li>}
          </ul>
          <label class="field">
            <span>Fix the text, then re-read (first line must be the date)</span>
            <textarea class="raw" value={raw} onInput={(e) => setRaw((e.target as HTMLTextAreaElement).value)} />
          </label>
          <div class="row">
            <button class="btn small-btn" onClick={() => {
              try {
                setErr('');
                onChange(reparse(p, raw, new Date().toISOString()));
              } catch (e) {
                setErr((e as Error).message);
              }
            }}>Re-read</button>
            <button class={included ? 'btn small-btn danger' : 'btn small-btn'} onClick={onInclude}>{included ? "Don't import" : 'Include'}</button>
          </div>
          {err && <p class="error">{err}</p>}
        </div>
      )}
    </div>
  );
}

