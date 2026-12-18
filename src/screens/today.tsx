import { useEffect, useState } from 'preact/hooks';
import { db } from '../db';
import { backupIsDue } from '../backup';

export function Today({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    backupIsDue(db).then(setDue);
  }, []);

  return (
    <section>
      <h1>Today</h1>
      {due && (
        <button class="banner" onClick={onOpenSettings}>
          It's been a while since your last backup. Tap to export.
        </button>
      )}
      <div class="card">
        <p class="muted">Your prescribed bench and strict press sets will show here in step 2.</p>
      </div>
    </section>
  );
}
