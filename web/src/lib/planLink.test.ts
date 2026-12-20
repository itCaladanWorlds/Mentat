import { describe, expect, it } from 'vitest';
import { planPageUrl } from './planLink.ts';

describe('planPageUrl', () => {
  it('links a short plan path to the Irulan page', () => {
    expect(planPageUrl({ fields: { brief: 'tasks/alpha/A21' } })).toBe(
      'https://itcaladanworlds.github.io/Irulan/#/p/tasks/alpha/A21',
    );
  });
  it('drops a trailing .md and surrounding slashes', () => {
    expect(planPageUrl({ fields: { brief: '/docs/x.md' } })).toBe('https://itcaladanworlds.github.io/Irulan/#/p/docs/x');
  });
  it('gives nothing for a missing, odd or escaping value', () => {
    expect(planPageUrl({ fields: {} })).toBeNull();
    expect(planPageUrl({ fields: { brief: 42 } })).toBeNull();
    expect(planPageUrl({ fields: { brief: '../secret' } })).toBeNull();
    expect(planPageUrl({ fields: { brief: 'a b<script>' } })).toBeNull();
  });
});
