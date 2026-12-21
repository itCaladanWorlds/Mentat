import { describe, expect, it } from 'vitest';
import { machineRows } from './Machines.tsx';

const item = (id: string, status: string, fields: Record<string, unknown> = {}) =>
  ({ id, title: id, status, fields, archived_at: null }) as never;

describe('machineRows', () => {
  it('shows free, working and waiting per workspace', () => {
    const rows = machineRows([
      item('A33', 'doing', { workspace: 'agent-hub' }),
      item('A27', 'waiting', { workspace: 'agent-hub-2' }),
      item('A18', 'done', { workspace: 'agent-hub-3' }),
      item('A19', 'todo'),
    ]);
    expect(rows.map((r) => [r.key, r.state, r.item?.id ?? null])).toEqual([
      ['agent-hub', 'working', 'A33'],
      ['agent-hub-2', 'waiting', 'A27'],
      ['agent-hub-3', 'free', null],
      ['laptop', 'free', null],
    ]);
  });
  it('prefers the task being built when a workspace holds two', () => {
    const rows = machineRows([
      item('A1', 'waiting', { workspace: 'agent-hub' }),
      item('A2', 'doing', { workspace: 'agent-hub' }),
    ]);
    expect(rows[0]?.item?.id).toBe('A2');
  });
});
