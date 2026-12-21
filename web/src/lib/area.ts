/* What kind of work an item is: `fields.area`, set from the plan (the same tags Irulan shows).
   The shared base is physics, unreal, ai and server; content sits on top; tools is the workshop. */
import type { ItemRow } from '@mentat/shared';

export const AREAS = [
  { key: 'physics', name: 'Physics', colour: 'var(--s1)' },
  { key: 'unreal', name: 'Unreal', colour: 'var(--s2)' },
  { key: 'ai', name: 'AI', colour: 'var(--s5)' },
  { key: 'server', name: 'Server', colour: 'var(--s4)' },
  { key: 'content', name: 'Content', colour: 'var(--s3)' },
  { key: 'tools', name: 'Tools', colour: 'var(--s0)' },
] as const;

export type Area = (typeof AREAS)[number];

export function areaOf(item: Pick<ItemRow, 'fields'>): Area | undefined {
  const a = item.fields?.area;
  return typeof a === 'string' ? AREAS.find((x) => x.key === a) : undefined;
}

/** The plan's short id (A21, LOOK-2), when the item mirrors a plan task. */
export function planIdOf(item: Pick<ItemRow, 'fields'>): string | undefined {
  const p = item.fields?.plan_id;
  return typeof p === 'string' && p ? p : undefined;
}
