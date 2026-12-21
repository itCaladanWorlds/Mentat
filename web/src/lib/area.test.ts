import { describe, expect, it } from 'vitest';
import { areaOf, planIdOf } from './area.ts';

describe('areaOf', () => {
  it('reads fields.area and ignores unknown values', () => {
    expect(areaOf({ fields: { area: 'physics' } })?.name).toBe('Physics');
    expect(areaOf({ fields: { area: 'nonsense' } })).toBeUndefined();
    expect(areaOf({ fields: {} })).toBeUndefined();
  });
  it('reads the plan id', () => {
    expect(planIdOf({ fields: { plan_id: 'A21' } })).toBe('A21');
    expect(planIdOf({ fields: {} })).toBeUndefined();
  });
});
