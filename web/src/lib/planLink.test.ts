import { describe, expect, it } from 'vitest';
import { planLinkOf } from './planLink.ts';

const base = 'https://itcaladanworlds.github.io/Irulan/';

describe('planLinkOf', () => {
  it('links a short plan path to the Irulan page', () => {
    expect(planLinkOf({ fields: { brief: 'tasks/alpha/A21' } })).toEqual({
      url: base + '#/p/tasks/alpha/A21',
      label: 'Plan page in Irulan',
    });
  });
  it('drops a trailing .md and surrounding slashes', () => {
    expect(planLinkOf({ fields: { brief: '/docs/x.md' } })?.url).toBe(base + '#/p/docs/x');
  });
  it('prefers the page over a search when both exist', () => {
    expect(planLinkOf({ fields: { brief: 'tasks/alpha/A21', plan_id: 'A21' } })?.label).toBe(
      'Plan page in Irulan',
    );
  });
  it('falls back to a search for a roadmap id', () => {
    expect(planLinkOf({ fields: { plan_id: 'P24' } })).toEqual({
      url: base + '#/search?q=P24',
      label: 'Find P24 in Irulan',
    });
  });
  it('gives nothing for a missing, odd or escaping value', () => {
    expect(planLinkOf({ fields: {} })).toBeNull();
    expect(planLinkOf({ fields: { brief: 42 } })).toBeNull();
    expect(planLinkOf({ fields: { brief: '../secret' } })).toBeNull();
    expect(planLinkOf({ fields: { brief: 'a b<script>' } })).toBeNull();
    expect(planLinkOf({ fields: { plan_id: 'NEXT' } })).toBeNull();
  });
});
