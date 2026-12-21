import { describe, expect, it } from 'vitest';
import { chainOrder } from './Roadmap.tsx';

const it_ = (id: string, rank: string) => ({ id, rank });
describe('chainOrder', () => {
  it('puts a task right under the work it waits for', () => {
    const items = [it_('a', '1'), it_('b', '2'), it_('c', '3'), it_('d', '4')];
    expect(chainOrder(items, [{ from_id: 'a', to_id: 'd' }]).map((i) => i.id)).toEqual(['a', 'd', 'b', 'c']);
  });
  it('waits until every predecessor is placed', () => {
    const items = [it_('a', '1'), it_('b', '2'), it_('c', '3')];
    const deps = [
      { from_id: 'a', to_id: 'c' },
      { from_id: 'b', to_id: 'c' },
    ];
    expect(chainOrder(items, deps).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });
  it('keeps everything even with a circle', () => {
    const items = [it_('a', '1'), it_('b', '2')];
    const deps = [
      { from_id: 'a', to_id: 'b' },
      { from_id: 'b', to_id: 'a' },
    ];
    expect(chainOrder(items, deps)).toHaveLength(2);
  });
});
