/* A task that comes from the plan keeps the plan page's path in `fields.brief` (for example tasks/alpha/A21).
   This turns it into the address of that page in Irulan. The viewer finds the full file from the short path. */
import type { ItemRow } from '@mentat/shared';

export const IRULAN_URL = 'https://itcaladanworlds.github.io/Irulan/';

export const planPageUrl = (i: Pick<ItemRow, 'fields'>): string | null => {
  const b = i.fields?.brief;
  if (typeof b !== 'string') return null;
  const path = b.trim().replace(/^\/+|\/+$/g, '').replace(/\.md$/, '');
  if (!/^[\w./-]+$/.test(path) || path.includes('..')) return null;
  return IRULAN_URL + '#/p/' + path.split('/').map(encodeURIComponent).join('/');
};
