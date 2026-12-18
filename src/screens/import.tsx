export function Import({ onClose }: { onClose: () => void }) {
  return (
    <section>
      <h1>Import</h1>
      <p class="muted">Coming in step 4.</p>
      <button class="btn" onClick={onClose}>Back</button>
    </section>
  );
}
