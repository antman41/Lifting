import { describe, expect, it } from 'vitest';
import { bmr, DEFAULT_PROFILE, macroPlan, trend } from './body';

describe('body', () => {
  it('computes Mifflin-St Jeor', () => {
    // 195 lb, 6'0", 25-year-old male: 10*88.45 + 6.25*182.88 - 125 + 5
    expect(Math.round(bmr({ sex: 'male', age: 25, heightIn: 72 }, 195))).toBe(1908);
  });
  it('needs a profile before giving macros', () => {
    expect(macroPlan(DEFAULT_PROFILE, 195)).toBeNull();
  });
  it('builds a lean-gain plan and adjusts from the trend', () => {
    const p = { ...DEFAULT_PROFILE, sex: 'male' as const, age: 25, heightIn: 72 };
    const plan = macroPlan(p, 195)!;
    expect(plan.goalLbPerWeek).toBe(0.68);
    expect(plan.protein).toBe(176);
    expect(plan.fat).toBe(78);
    expect(plan.calories).toBe(3300);
    expect(plan.protein * 4 + plan.fat * 9 + plan.carbs * 4).toBeCloseTo(plan.calories, -1);
    const slow = macroPlan(p, 195, 0.1)!;
    expect(slow.adjustment).toBe(250);
    const fast = macroPlan(p, 195, 1.5)!;
    expect(fast.adjustment).toBe(-250);
  });
  it('tracks the 7-day average and weekly slope', () => {
    const entries = Array.from({ length: 15 }, (_, i) => ({ id: String(i), date: `2026-12-${String(i + 1).padStart(2, '0')}`, lb: 195 + i * 0.1 }));
    const t = trend(entries);
    expect(t.lbPerWeek).toBeCloseTo(0.7, 1);
    expect(t.avg7).toBeCloseTo(196.1, 1);
  });
});
