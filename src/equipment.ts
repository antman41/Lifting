export interface EquipmentItem {
  id: string;
  name: string;
  have: boolean;
  /** Custom items Anthony adds himself. */
  custom?: boolean;
}

export interface EquipmentSettings {
  items: EquipmentItem[];
  /** Heaviest dumbbell, lb. */
  dumbbellMax: number;
  /** Plate sizes owned, lb, used for the plates-per-side helper. */
  plates: number[];
}

export const DEFAULT_EQUIPMENT: EquipmentSettings = {
  items: [
    { id: 'barbell', name: 'Barbell + plates', have: true },
    { id: 'flat-bench', name: 'Flat bench', have: true },
    { id: 'incline-bench', name: 'Incline bench', have: true },
    { id: 'ez-bar', name: 'EZ curl bar', have: true },
    { id: 'super-ez-bar', name: '"Super EZ" curl bar', have: true },
    { id: 'hex-bar', name: 'Hex bar', have: true },
    { id: 'dumbbells', name: 'Dumbbells', have: true },
    { id: 'pullup-bar', name: 'Pull-up bar', have: true },
    { id: 'dip-belt', name: 'Dip belt + plates', have: true },
    { id: 'bands', name: 'Resistance bands (green, blue, red, black, orange, yellow, purple)', have: true },
    { id: 'ab-wheel', name: 'Ab wheel', have: true },
    { id: 'rings', name: 'Rings', have: true },
    { id: 'belt-squat', name: 'Belt squat', have: false },
    { id: 'row-machine', name: 'Row machine', have: false },
    { id: 'cables', name: 'Cables', have: false },
  ],
  dumbbellMax: 55,
  plates: [45, 35, 25, 10, 5, 2.5],
};

export function haveSet(e: EquipmentSettings): Set<string> {
  return new Set(e.items.filter((i) => i.have).map((i) => i.id));
}
