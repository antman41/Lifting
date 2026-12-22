import { useEffect, useRef, useState } from 'preact/hooks';
import { db, getKV } from '../db';
import { allToText, shareText } from '../notes-text';
import { allSessions, getNotesSettings, notifyChange, saveNotesSettings, useData } from '../store';
import { runNotesShortcut } from '../notes-text';
import { Setup } from './setup';
import { ProgramSettings } from './program-settings';
import { EquipmentSettings } from './equipment-settings';
import { backupFileName, exportAll, importAll, LAST_EXPORT_KEY, markExported } from '../backup';

type Status = { kind: 'ok' | 'error'; text: string } | null;

async function shareOrDownload(json: string, name: string) {
  const file = new File([json], name, { type: 'application/json' });
  // On iPhone the share sheet is the reliable way out of a Home Screen app ("Save to Files").
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: name });
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function formatDate(iso?: string) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function Settings({ onOpenImport }: { onOpenImport: () => void }) {
  const [status, setStatus] = useState<Status>(null);
  const [lastExport, setLastExport] = useState<string | undefined>();
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [counts, setCounts] = useState({ sessions: 0, bodyweight: 0 });
  const fileInput = useRef<HTMLInputElement>(null);

  const [redo, setRedo] = useState(false);
  const hasBuiltIn = useData(async () => !!(await getKV(db, 'maxes.logged')));

  const refresh = async () => {
    setLastExport(await getKV<string>(db, LAST_EXPORT_KEY));
    setCounts({ sessions: await db.sessions.count(), bodyweight: await db.bodyweight.count() });
    setPersisted((await navigator.storage?.persisted?.()) ?? null);
  };
  useEffect(() => {
    refresh();
  }, []);

  const onExport = async () => {
    setStatus(null);
    try {
      const backup = await exportAll(db);
      await shareOrDownload(JSON.stringify(backup, null, 2), backupFileName());
      await markExported(db);
      setStatus({ kind: 'ok', text: 'Backup exported.' });
      refresh();
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // closed the share sheet
      setStatus({ kind: 'error', text: `Export failed: ${(e as Error).message}` });
    }
  };

  const onCopyToNotes = async () => {
    setStatus(null);
    try {
      const how = await shareText(allToText(await allSessions()), 'Lifting log');
      if (how === 'copied') setStatus({ kind: 'ok', text: 'Copied. Paste it into a note.' });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setStatus({ kind: 'error', text: (e as Error).message });
    }
  };

  const onImportFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setStatus(null);
    try {
      const data = JSON.parse(await file.text());
      const ok = confirm(
        'Importing replaces ALL data in the app with this backup. Export first if you want to keep what is here. Continue?',
      );
      if (!ok) return;
      const { counts } = await importAll(db, data);
      notifyChange();
      setStatus({ kind: 'ok', text: `Restored ${counts.sessions} sessions and ${counts.bodyweight} weigh-ins.` });
      refresh();
    } catch (err) {
      const msg = err instanceof SyntaxError ? 'That file is not valid JSON.' : (err as Error).message;
      setStatus({ kind: 'error', text: msg });
    }
  };

  if (redo) return <Setup onClose={() => { setRedo(false); scrollTo(0, 0); }} />;
  return (
    <section>
      <h1>Settings</h1>

      <ProgramSettings />
      {hasBuiltIn && (
        <>
          <h2>Not your numbers?</h2>
          <div class="card">
            <p class="muted small">Early copies of this app came with someone else's maxes. If these aren't yours, enter your own. Your workouts stay.</p>
            <button class="btn" onClick={() => { setRedo(true); scrollTo(0, 0); }}>Use my own maxes</button>
          </div>
        </>
      )}
      <EquipmentSettings />

      <h2>Your old notes</h2>
      <div class="card">
        <p class="muted small">Paste your Lifting 2025 / 2026 notes to bring your history in.</p>
        <button class="btn primary" onClick={onOpenImport}>Import my notes (paste text)</button>
      </div>

      <NotesAppSettings />

      <h2>Backup</h2>
      <div class="card">
        <p>
          Your data lives only on this phone. Export a backup every couple of weeks and save it to Files or iCloud
          Drive.
        </p>
        <p class="muted">Last backup: {formatDate(lastExport)}</p>
        <button class="btn primary" onClick={onExport}>
          Export all data (backup file)
        </button>
        <button class="btn" onClick={onCopyToNotes}>
          Copy all workouts to Notes
        </button>
        <button class="btn" onClick={() => fileInput.current?.click()}>
          Restore from a backup file
        </button>
        <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={onImportFile} />
        {status && <p class={status.kind === 'ok' ? 'ok' : 'error'}>{status.text}</p>}
      </div>

      <h2>Storage</h2>
      <div class="card">
        <p>
          {counts.sessions} sessions, {counts.bodyweight} weigh-ins
        </p>
        <p class="muted">
          {persisted === true && 'iOS has agreed to keep this data.'}
          {persisted === false && 'iOS may clear this data if the phone runs low on space. Keep backups.'}
          {persisted === null && 'Storage status unknown on this browser.'}
        </p>
      </div>

      <p class="muted center">Lifting Tracker v{__APP_VERSION__}</p>
    </section>
  );
}

function NotesAppSettings() {
  const n = useData(getNotesSettings);
  if (!n) return null;
  return (
    <>
      <h2>Notes app</h2>
      <div class="card">
        <label class="check">
          <input type="checkbox" checked={n.autoSend} onChange={() => saveNotesSettings({ ...n, autoSend: !n.autoSend })} />
          Add each saved session to my "Lifting [year]" note
        </label>
        <p class="muted small" style={{ marginTop: '8px' }}>
          Needs the "{n.shortcutName}" Shortcut set up once in the Shortcuts app. After you tap Save, iPhone opens the Shortcut,
          which adds the session to the bottom of "Lifting 2026" (or 2027, and so on) and creates that note if it doesn't exist yet.
        </p>
        <label class="field">
          <span>Shortcut name</span>
          <input value={n.shortcutName} onChange={(e) => saveNotesSettings({ ...n, shortcutName: (e.target as HTMLInputElement).value.trim() || 'Lifting Log' })} />
        </label>
        <button class="btn small-btn" onClick={() => runNotesShortcut(n, `Test from the Lifting app ${new Date().toLocaleString()}`)}>
          Test: send a line to Notes
        </button>
      </div>
    </>
  );
}
