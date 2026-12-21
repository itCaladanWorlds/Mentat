/* When work really started and finished, to the minute: read from the change log (work.changes), which the
   database writes on every status change. Nobody has to record anything. Demo mode has no log, so it returns none. */
import { useQuery } from '@tanstack/react-query';
import { DEMO, supabase } from './supabase.ts';

export interface Actual {
  /** Days since 1970 with a fraction for the time of day (UTC), like the roadmap's day numbers. */
  start: number;
  end?: number;
}

interface Change {
  item_id: string;
  at: string;
  was: string | null;
  now: string | null;
}

const MS = 86_400_000;

/** First move into "doing" starts it; the last move into done or dropped ends it, unless it was reopened since. */
export function actualsOf(changes: readonly Change[]): Map<string, Actual> {
  const out = new Map<string, Actual>();
  const sorted = [...changes].sort((a, b) => a.at.localeCompare(b.at));
  for (const c of sorted) {
    if (c.now === c.was) continue;
    const t = Date.parse(c.at) / MS;
    const a = out.get(c.item_id);
    if (c.now === 'doing' && !a) out.set(c.item_id, { start: t });
    else if ((c.now === 'done' || c.now === 'dropped') && a) a.end = t;
    else if (a && a.end !== undefined && c.now !== 'done' && c.now !== 'dropped') delete a.end;
  }
  return out;
}

export function useActuals() {
  return useQuery({
    queryKey: ['actuals'],
    enabled: !DEMO && !!supabase,
    staleTime: 60_000,
    queryFn: async () => {
      const rows: Change[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase!
          .from('changes')
          .select('item_id, at, was:before->>status, now:after->>status')
          .eq('table_name', 'items')
          .order('n')
          .range(from, from + 999);
        if (error) throw error;
        rows.push(...(data as unknown as Change[]));
        if (data.length < 1000) break;
      }
      return actualsOf(rows.filter((r) => r.item_id && r.was !== r.now));
    },
  });
}
