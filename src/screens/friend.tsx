import { useEffect, useState } from 'preact/hooks';
import { toTime } from '../analysis';
import { LineChart, SERIES } from '../charts';
import { compareGains, type SharedSession, type Snapshot } from '../friend';
import { createInvite, enterCode, type FriendData, type Invite, linkState, mySnapshot, sync, unlink } from '../link';
import { shareText } from '../notes-text';
import { todayISO, useData } from '../store';
import { type Lift, LIFT_NAMES, LIFTS, WEEK_NAMES } from '../types';
import { formatDate } from './log';

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}%`;

export function Friend() {
  const state = useData(linkState);
  const mine = useData(mySnapshot);
  const [offline, setOffline] = useState(false);

  const waiting = !!state?.invite && !state.friend;
  useEffect(() => {
    const run = () => sync().then(() => setOffline(false), () => setOffline(true));
    run();
    // While a code is out, look for the friend every few seconds.
    if (!waiting) return;
    const t = setInterval(run, 8000);
    return () => clearInterval(t);
  }, [waiting]);

  if (!state || !mine) return <section><h1>Friend</h1></section>;
  return (
    <section>
      <h1>{state.friend ? `You vs ${state.friend.name}` : 'Friend'}</h1>
      {state.friend ? <Compare friend={state.friend} mine={mine} offline={offline} />
        : state.invite ? <Waiting invite={state.invite} offline={offline} />
        : <Connect name={state.name} ended={state.ended} />}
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

function Connect({ name: saved, ended }: { name: string; ended: boolean }) {
  const [name, setName] = useState(saved);
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  return (
    <>
      {ended && <p class="muted">Your last link was ended, and the shared numbers were deleted.</p>}
      <div class="card">
        <p>Link with a friend who uses this app to compare your bench and strict press.</p>
        <p class="muted small">You'll each see maxes, test results and recent sets. Bodyweight, injuries and notes stay on your phone.</p>
        <label class="field"><span>Your name</span>
          <input maxLength={20} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
      </div>
      <h2>Start a link</h2>
      <div class="card">
        <button class="btn primary" style={{ marginTop: 0 }} disabled={busy || !name.trim()} onClick={() => run(() => createInvite(name))}>Get a code</button>
      </div>
      <h2>Have a code?</h2>
      <div class="card">
        <input class="code-input" aria-label="Friend's code" placeholder="ABCD-2345" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck={false}
          value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
        <button class="btn" disabled={busy || !name.trim() || !code.trim()} onClick={() => run(() => enterCode(code, name))}>Link</button>
      </div>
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
      <button class="btn" disabled={busy} onClick={() => run(unlink)}>Cancel</button>
      {error && <p class="error">{error}</p>}
    </div>
  );
}

function Compare({ friend, mine, offline }: { friend: FriendData; mine: Snapshot; offline: boolean }) {
  const [lift, setLift] = useState<Lift>('bench');
  const { busy, error, run } = useAction();
  const theirs = friend.snapshot;
  const end = () => confirm(`Unlink from ${friend.name}? This deletes the numbers you both shared. Your own log stays on your phone.`) && run(unlink);

  return (
    <>
      <p class="muted small">
        {friend.updatedAt ? `${friend.name}'s numbers from ${new Date(friend.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
        {offline ? ' · offline' : ''}
      </p>
      {!theirs ? (
        <div class="card"><p>You're linked. {friend.name}'s numbers show up the next time they open the app.</p></div>
      ) : (
        <>
          <div class="seg">
            {LIFTS.map((l) => <button key={l} class={l === lift ? 'on' : ''} onClick={() => setLift(l)}>{LIFT_NAMES[l]}</button>)}
          </div>
          <h2>Max</h2>
          <div class="card">
            <div class="stat-row">
              {([['You', mine], [friend.name, theirs]] as const).map(([who, s], i) => (
                <div class="stat" key={i}>
                  <b>{s.lifts[lift].max}</b>
                  <span>{who} · {s.lifts[lift].week === 4 ? 'Deload' : `${s.lifts[lift].wave} ${WEEK_NAMES[s.lifts[lift].week]}`}</span>
                </div>
              ))}
            </div>
          </div>
          <Gains lift={lift} name={friend.name} mine={mine} theirs={theirs} />
          <Tests lift={lift} name={friend.name} mine={mine} theirs={theirs} />
          <h2>Recent sets</h2>
          <Recent who="You" list={mine.recent.filter((r) => r.lift === lift)} />
          <Recent who={friend.name} list={theirs.recent.filter((r) => r.lift === lift)} />
        </>
      )}
      <button class="btn danger" disabled={busy} onClick={end}>Unlink</button>
      {error && <p class="error">{error}</p>}
    </>
  );
}

interface PairProps { lift: Lift; name: string; mine: Snapshot; theirs: Snapshot }

function Gains({ lift, name, mine, theirs }: PairProps) {
  const g = compareGains(mine.lifts[lift].history, theirs.lifts[lift].history, todayISO());
  if (!g) return null;
  const ahead = Math.round((g.a.pct - g.b.pct) * 10) / 10;
  const moved = g.a.points.some((p) => p.pct) || g.b.points.some((p) => p.pct);
  return (
    <>
      <h2>Strength gained since {formatDate(g.start)}</h2>
      <div class="card">
        <div class="stat-row">
          <div class="stat"><b>{signed(g.a.pct)}</b><span>You</span></div>
          <div class="stat"><b>{signed(g.b.pct)}</b><span>{name}</span></div>
        </div>
        <p class="small" style={{ margin: '10px 0' }}>
          {!moved ? 'Gains count from the first day you both have a max. Your next test moves this.'
            : ahead === 0 ? "You're dead even."
            : ahead > 0 ? `You're ahead by ${ahead} points.` : `${name} is ahead by ${-ahead} points.`}
        </p>
        {moved && (
          <LineChart unit="%" series={[
            { name: 'You', color: SERIES[0], points: g.a.points.map((p) => ({ x: toTime(p.date), y: p.pct, label: `${signed(p.pct)} (${p.max} lb)` })) },
            { name, color: SERIES[1], points: g.b.points.map((p) => ({ x: toTime(p.date), y: p.pct, label: `${signed(p.pct)} (${p.max} lb)` })) },
          ]} />
        )}
      </div>
    </>
  );
}

function Tests({ lift, name, mine, theirs }: PairProps) {
  const rows = [
    ...mine.lifts[lift].tests.map((t) => ({ ...t, who: 'You' })),
    ...theirs.lifts[lift].tests.map((t) => ({ ...t, who: name })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));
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
