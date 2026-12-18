import { useState } from 'preact/hooks';
import { getEquipment, saveEquipment, useData } from '../store';

export function EquipmentSettings() {
  const eq = useData(getEquipment);
  const [newItem, setNewItem] = useState('');
  const [plates, setPlates] = useState<string | null>(null);
  if (!eq) return null;

  const add = () => {
    const name = newItem.trim();
    if (!name) return;
    saveEquipment({ ...eq, items: [...eq.items, { id: `custom-${Date.now()}`, name, have: true, custom: true }] });
    setNewItem('');
  };

  return (
    <>
      <h2>Equipment</h2>
      <details class="card fold">
        <summary>{eq.items.filter((i) => i.have).length} items you have</summary>
        <p class="muted small">Suggestions only use what's checked.</p>
        {eq.items.map((it, k) => (
          <div class="eq-row" key={it.id}>
            <label class="check">
              <input
                type="checkbox"
                checked={it.have}
                onChange={() => {
                  const items = eq.items.slice();
                  items[k] = { ...it, have: !it.have };
                  saveEquipment({ ...eq, items });
                }}
              />
              {it.name}
            </label>
            {it.custom && (
              <button class="mini danger" onClick={() => saveEquipment({ ...eq, items: eq.items.filter((x) => x.id !== it.id) })}>Remove</button>
            )}
          </div>
        ))}
        <div class="row" style={{ marginTop: '8px' }}>
          <input placeholder="Add equipment" value={newItem} onInput={(e) => setNewItem((e.target as HTMLInputElement).value)} />
          <button class="btn small-btn" style={{ marginTop: 0, flex: '0 0 80px' }} onClick={add}>Add</button>
        </div>
        <label class="field">
          <span>Heaviest dumbbell (lb)</span>
          <input type="number" inputMode="decimal" value={eq.dumbbellMax} onChange={(e) => saveEquipment({ ...eq, dumbbellMax: Number((e.target as HTMLInputElement).value) || 55 })} />
        </label>
        <label class="field">
          <span>Plates you own (lb, comma separated)</span>
          <input
            value={plates ?? eq.plates.join(', ')}
            onInput={(e) => setPlates((e.target as HTMLInputElement).value)}
            onBlur={() => {
              if (plates === null) return;
              const list = plates.split(/[,\s]+/).map(Number).filter((n) => n > 0);
              if (list.length) saveEquipment({ ...eq, plates: list.sort((a, b) => b - a) });
              setPlates(null);
            }}
          />
        </label>
      </details>
    </>
  );
}
