import { describe, expect, it } from 'vitest';
import { actualsOf } from './actuals.ts';

const c = (at: string, was: string | null, now: string) => ({ item_id: 'x', at, was, now });
describe('actualsOf', () => {
  it('starts at the first move into doing and ends at done, to the hour', () => {
    const a = actualsOf([
      c('2026-12-21T06:00:00Z', 'todo', 'doing'),
      c('2026-12-21T18:00:00Z', 'doing', 'done'),
    ]).get('x')!;
    expect(a.end! - a.start).toBeCloseTo(0.5);
  });
  it('a reopened task has no end', () => {
    const a = actualsOf([
      c('2026-12-21T06:00:00Z', 'todo', 'doing'),
      c('2026-12-21T08:00:00Z', 'doing', 'done'),
      c('2026-12-21T09:00:00Z', 'done', 'doing'),
    ]).get('x')!;
    expect(a.end).toBeUndefined();
  });
  it('ignores a task never started', () => {
    expect(actualsOf([c('2026-12-21T06:00:00Z', null, 'todo')]).size).toBe(0);
  });
});
