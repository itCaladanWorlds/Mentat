/* A task that comes from the plan links back to it. `fields.brief` holds the plan page's path (for example
   tasks/alpha/A21) and opens that page in Irulan, whose viewer finds the full file from the short path.
   Roadmap items (O17, P24, ...) have no page of their own, so `fields.plan_id` opens an Irulan search for the id. */
import type { ItemRow } from '@mentat/shared';

export const IRULAN_URL = 'https://itcaladanworlds.github.io/Irulan/';

export interface PlanLink {
  url: string;
  label: string;
}

export const planLinkOf = (i: Pick<ItemRow, 'fields'>): PlanLink | null => {
  const b = i.fields?.brief;
  if (typeof b === 'string') {
    const path = b
      .trim()
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.md$/, '');
    if (/^[\w./-]+$/.test(path) && !path.includes('..')) {
      return {
        url: IRULAN_URL + '#/p/' + path.split('/').map(encodeURIComponent).join('/'),
        label: 'Plan page in Irulan',
      };
    }
  }
  const id = i.fields?.plan_id;
  if (typeof id === 'string' && /^[A-Z]\d{1,3}$/.test(id)) {
    return { url: IRULAN_URL + '#/search?q=' + encodeURIComponent(id), label: `Find ${id} in Irulan` };
  }
  return null;
};
