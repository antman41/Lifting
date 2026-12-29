import { useEffect, useState } from 'preact/hooks';
import { toTime } from '../analysis';
import { LineChart, PEOPLE } from '../charts';
import { compareGains, listNames, type SharedSession, type Snapshot } from '../friend';
import { cancelInvite, createInvite, enterCode, type FriendData, type Invite, linkState, mySnapshot, sync, unlink } from '../link';
import { shareText } from '../notes-text';
import { todayISO, useData } from '../store';
import { type Lift, LIFT_NAMES, LIFTS, WEEK_NAMES } from '../types';
import { formatDate } from './log';

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}%`;

export function Friend() {
  const state = useData(linkState);
  const mine = useData(mySnapshot);
  const [offline, setOffline] = useState(false);

  const [adding, setAdding] = useState(false);

  const waiting = !!state?.invite;
  const count = state?.friends.length ?? 0;
  useEffect(() => {
    const run = () => sync().then(() => setOffline(false), () => setOffline(true));
    run();
    // While a code is out, look for the friend every few seconds.
    if (!waiting) return;
    const t = setInterval(run, 8000);
    return () => clearInterval(t);
  }, [waiting]);
  // Back to the comparison once the new person is in.
  useEffect(() => setAdding(false), [count]);

  if (!state || !mine) return <section><h1>Friends</h1></section>;
  const { friends, invite, name, ended } = state;
  const connect = invite ? <Waiting invite={invite} offline={offline} /> : <Connect name={name} ended={ended} inGroup={count > 0} />;
  if (!count) return <section><h1>Friends</h1>{connect}</section>;
  if (adding) {
    return (
      <section>
        <h1>Add a person</h1>
        {connect}
        <button class="btn" onClick={() => setAdding(false)}>Back</button>
      </section>
    );
  }
  return (
    <section>
      <h1>You vs {listNames(friends.map((f) => f.name))}</h1>
      <Compare friends={friends} mine={mine} offline={offline} />
      {count < 3 && <button class="btn primary" onClick={() => { setAdding(true); scrollTo(0, 0); }}>{invite ? 'Show the code I sent' : 'Add another person'}</button>}
      <Leave friends={friends} />
    </section>
  );
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return { busy, error, run };
}

function Connect({ name: saved, ended, inGroup }: { name: string; ended: boolean; inGroup: boolean }) {
  const [name, setName] = useState(saved);
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  return (
    <>
      {ended && <p class="muted">Your last link was ended, and the shared numbers were deleted.</p>}
      <div class="card">
        <p>{inGroup ? 'Send a code to one more person. Everyone linked will see each other.' : 'Link with friends who use this app to compare your bench and strict press.'}</p>
        <p class="muted small">You'll all see each other's maxes, test results and recent sets, and share the strict day exercise list. Bodyweight, injuries and notes stay on your phone.</p>
        <label class="field"><span>Your name</span>
          <input maxLength={20} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
      </div>
      <h2>Send an invite</h2>
      <div class="card">
        <button class="btn primary" style={{ marginTop: 0 }} disabled={busy || !name.trim()} onClick={() => run(() => createInvite(name))}>Get a code</button>
      </div>
      {!inGroup && <>
      <h2>Have a code?</h2>
      <div class="card">
        <input class="code-input" aria-label="Friend's code" placeholder="ABCD-2345" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck={false}
          value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
        <button class="btn" disabled={busy || !name.trim() || !code.trim()} onClick={() => run(() => enterCode(code, name))}>Link</button>
      </div>
      </>}
      {error && <p class="error">{error}</p>}
    </>
  );
}

function Waiting({ invite, offline }: { invite: Invite; offline: boolean }) {
  const { busy, error, run } = useAction();
  const [copied, setCopied] = useState(false);
  const code = `${invite.code.slice(0, 4)}-${invite.code.slice(4)}`;
  const share = async () => {
    const url = location.origin + location.pathname;
    const how = await shareText(
      `Compare lifts with me. Open ${url} in Safari, tap Share, then Add to Home Screen. Open it from there, go to the Friend tab and enter ${code}`, 'Lifting code',
    );
    setCopied(how === 'copied');
  };
  return (
    <div class="card">
      <p>Your friend enters this in their Friend tab:</p>
      <p class="link-code">{code}</p>
      <p class="muted small">Works once, until {new Date(invite.expiresAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</p>
      <p class="muted small">{offline ? "No connection right now. I'll check again when you're back online." : 'Waiting for your friend. This page updates by itself.'}</p>
      <button class="btn primary" onClick={() => share().catch(() => undefined)}>{copied ? 'Copied' : 'Send the code'}</button>
      <button class="btn" disabled={busy} onClick={() => run(cancelInvite)}>Cancel this code</button>
      {error && <p class="error">{error}</p>}
    </div>
  );
}

interface Person { name: string; color: string; data: Snapshot }

function Compare({ friends, mine, offline }: { friends: FriendData[]; mine: Snapshot; offline: boolean }) {
  const [lift, setLift] = useState<Lift>('bench');
  const [hidden, setHidden] = useState<string[]>([]);
  // Colours follow the person, so hiding someone doesn't repaint the rest.
  const everyone: (Person & { id: string })[] = [
    { id: 'me', name: 'You', color: PEOPLE[0], data: mine },
    ...friends.flatMap((f, i) => (f.snapshot ? [{ id: f.id, name: f.name, color: PEOPLE[(i + 1) % PEOPLE.length], data: f.snapshot }] : [])),
  ];
  const people = everyone.filter((p) => !hidden.includes(p.id));
  const quiet = friends.filter((f) => !f.snapshot).map((f) => f.name);

  return (
    <>
      <p class="muted small">
        {friends.filter((f) => f.updatedAt).map((f) => `${f.name}: ${new Date(f.updatedAt!).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`).join(' · ')}
        {offline ? ' · offline' : ''}
      </p>
      {quiet.length > 0 && <div class="card quiet"><p>You're linked with {listNames(quiet)}. Their numbers show up the next time they open the app.</p></div>}
      {everyone.length > 1 && (
        <>
          <div class="seg">
            {LIFTS.map((l) => <button key={l} class={l === lift ? 'on' : ''} onClick={() => setLift(l)}>{LIFT_NAMES[l]}</button>)}
          </div>
          {everyone.length > 2 && (
            <div class="chips" aria-label="Who to compare">
              {everyone.slice(1).map((p) => (
                <button key={p.id} class={hidden.includes(p.id) ? 'chip' : 'chip on'} aria-pressed={!hidden.includes(p.id)}
                  onClick={() => setHidden(hidden.includes(p.id) ? hidden.filter((h) => h !== p.id) : [...hidden, p.id])}>{p.name}</button>
              ))}
            </div>
          )}
          <h2>Max</h2>
          <div class="card">
            <div class="stat-row people">
              {people.map(({ name, data }, i) => (
                <div class="stat" key={i}>
                  <b>{data.lifts[lift].max}</b>
                  <span>{name} · {data.lifts[lift].week === 4 ? 'Deload' : `${data.lifts[lift].wave} ${WEEK_NAMES[data.lifts[lift].week]}`}</span>
                </div>
              ))}
            </div>
          </div>
          <Gains lift={lift} people={people} canHide={everyone.length > 2} />
          <Tests lift={lift} people={people} />
          <h2>Recent sets</h2>
          {people.map((p, i) => <Recent key={i} who={p.name} list={p.data.recent.filter((r) => r.lift === lift)} />)}
        </>
      )}
    </>
  );
}

function Leave({ friends }: { friends: FriendData[] }) {
  const { busy, error, run } = useAction();
  const names = listNames(friends.map((f) => f.name));
  const text = friends.length > 1
    ? `Unlink from ${names}? This deletes the numbers you shared. They stay linked with each other.`
    : `Unlink from ${names}? This deletes the numbers you both shared.`;
  return (
    <>
      <button class="btn danger" disabled={busy} onClick={() => confirm(`${text} Your own log stays on your phone.`) && run(unlink)}>Unlink</button>
      {error && <p class="error">{error}</p>}
    </>
  );
}

function Gains({ lift, people, canHide }: { lift: Lift; people: Person[]; canHide: boolean }) {
  const g = compareGains(people.map((p) => p.data.lifts[lift].history), todayISO());
  if (!g || people.length < 2) return null;
  const moved = g.lines.some((l) => l.points.some((p) => p.pct));
  return (
    <>
      <h2>Strength gained since {formatDate(g.start)}</h2>
      <div class="card">
        <div class="stat-row people">
          {g.lines.map((l, i) => <div class="stat" key={i}><b>{signed(l.pct)}</b><span>{people[i].name}</span></div>)}
        </div>
        <p class="small" style={{ margin: '10px 0' }}>
          {moved ? verdict(people.map((p, i) => ({ name: p.name, pct: g.lines[i].pct }))) : 'Gains count from the first day everyone shown has a max. The next test moves this.'}
        </p>
        {moved && (
          <LineChart unit="%" endLabels series={people.map((p, i) => ({
            name: p.name, color: p.color,
            points: g.lines[i].points.map((x) => ({ x: toTime(x.date), y: x.pct, label: `${signed(x.pct)} (${x.max} lb)` })),
          }))} />
        )}
        {canHide && people.length > 2 && <p class="muted small">Tap a name at the top to hide someone. With fewer people, gains can count from an earlier date.</p>}
      </div>
    </>
  );
}

function verdict(list: { name: string; pct: number }[]): string {
  const [first, second] = [...list].sort((a, b) => b.pct - a.pct);
  const by = Math.round((first.pct - second.pct) * 10) / 10;
  if (by === 0) {
    const tied = list.filter((p) => p.pct === first.pct).map((p) => p.name);
    return tied.length === list.length ? "You're all even." : `${listNames(tied)} are tied for the lead.`;
  }
  return `${first.name === 'You' ? "You're" : `${first.name} is`} ahead by ${by} point${by === 1 ? '' : 's'}${list.length > 2 ? `, with ${second.name === 'You' ? 'you' : second.name} next` : ''}.`;
}

function Tests({ lift, people }: { lift: Lift; people: Person[] }) {
  const rows = people.flatMap((p) => p.data.lifts[lift].tests.map((t) => ({ ...t, who: p.name }))).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!rows.length) return null;
  return (
    <>
      <h2>Test days</h2>
      <div class="card">
        <table class="data">
          <thead><tr><th>Date</th><th>Who</th><th>Set</th><th>Vs target</th></tr></thead>
          <tbody>
            {rows.map((t, i) => (
              <tr key={i}><td>{formatDate(t.date)}</td><td>{t.who}</td><td>{t.weight ?? '?'} × {t.reps}</td><td>{t.reps - t.target > 0 ? '+' : ''}{t.reps - t.target}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Recent({ who, list }: { who: string; list: SharedSession[] }) {
  return (
    <div class="card recent">
      <h3>{who}</h3>
      {list.length === 0 && <p class="muted small">Nothing logged yet.</p>}
      {list.slice().reverse().map((s, i) => (
        <div class="insight" key={i}>
          <strong>{formatDate(s.date)}{s.week ? ` · ${s.week === 4 ? 'Deload' : `${s.wave ?? ''} ${WEEK_NAMES[s.week]}`}` : ''}</strong>
          <span class="small">{s.sets.map((x) => `${x.weight ?? '?'}×${x.reps ?? '?'}${x.plus ? '+' : ''}`).join(', ')}</span>
        </div>
      ))}
    </div>
  );
}
