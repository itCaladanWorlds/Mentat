/* Machines: what each workspace is doing now (free, working or waiting), read from the items themselves.
   A task that holds a workspace carries `fields.workspace`; BUILD sets it when it takes one and clears it when it lets go.
   The same view is in Irulan (Home and #/machines). */
import type { ItemRow } from '@mentat/shared';
import { useOpenItem } from '../lib/store.ts';
import { Chip } from './controls.tsx';

const WORKSPACES = [
  { key: 'agent-hub', name: 'Builder 1', where: 'Mac mini' },
  { key: 'agent-hub-2', name: 'Builder 2', where: 'Mac mini' },
  { key: 'agent-hub-3', name: 'Look lane', where: 'Mac mini' },
  { key: 'laptop', name: 'Laptop', where: 'Windows and Linux runs' },
] as const;

export function machineRows(items: readonly ItemRow[]) {
  const on = new Map<string, ItemRow[]>();
  for (const i of items) {
    const w = i.fields?.workspace;
    if (typeof w !== 'string' || i.archived_at || i.status === 'done' || i.status === 'dropped') continue;
    on.set(w, [...(on.get(w) ?? []), i]);
  }
  return WORKSPACES.map((w) => {
    const ts = on.get(w.key) ?? [];
    const item = ts.find((t) => t.status === 'doing') ?? ts[0] ?? null;
    const state = !item
      ? 'free'
      : item.status === 'doing'
        ? 'working'
        : item.status === 'waiting'
          ? 'waiting'
          : 'holding';
    return { ...w, item, state } as const;
  });
}

export function Machines({ items }: { items: readonly ItemRow[] }) {
  const open = useOpenItem((s) => s.open);
  const rows = machineRows(items);
  return (
    <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
      {rows.map((r) => (
        <li
          key={r.key}
          className="grid grid-cols-[minmax(110px,180px)_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3"
        >
          <span className="flex flex-col">
            <span className="text-sm font-semibold">{r.name}</span>
            <span className="text-xs text-muted">
              {r.key} · {r.where}
            </span>
          </span>
          {r.item ? (
            <button
              type="button"
              className="min-w-0 truncate text-left text-sm hover:underline"
              onClick={() => open(r.item!.id)}
            >
              {r.item.title}
            </button>
          ) : (
            <span className="text-sm text-muted">Nothing in it</span>
          )}
          <Chip tone={r.state === 'working' ? 'good' : r.state === 'waiting' ? 'warn' : 'plain'}>
            {r.state === 'free'
              ? 'Free'
              : r.state === 'working'
                ? 'Working'
                : r.state === 'waiting'
                  ? 'Waiting'
                  : 'Holding'}
          </Chip>
        </li>
      ))}
    </ul>
  );
}
