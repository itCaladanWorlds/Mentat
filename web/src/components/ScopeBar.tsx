/* The scope bar: choose the stream (build or company work) and whose work to see. Applies to Today, Work,
   Board and Roadmap, and is remembered in this browser. */
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useWorkspace } from '../lib/data.ts';
import { useScope, type StreamScope } from '../lib/scope.ts';
import { useMe } from '../lib/session.tsx';
import { Search } from './Search.tsx';
import { AppMark } from './bits.tsx';
import { AskButton } from './AskMentat.tsx';

const selectClass = 'h-9 rounded-md border border-line bg-surface px-2.5 text-sm text-ink';
const STREAMS: { id: StreamScope; label: string }[] = [
  { id: 'all', label: 'All work' },
  { id: 'build', label: 'Build' },
  { id: 'company', label: 'Company' },
];

export function ScopeBar() {
  const { data: ws } = useWorkspace();
  const { stream, person, set } = useScope();
  const me = useMe();
  const scoped = stream !== 'all' || person !== 'all';
  const folded = useFoldOnScroll();
  return (
    <div className="flex min-h-[53px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-[color-mix(in_srgb,var(--bg)_84%,transparent)] px-4 py-2 text-sm text-muted md:px-6">
      {/* Search first, where Irulan has it. On a phone the mark and Ask sit on the same row. */}
      <div className="flex w-full items-center gap-2.5 md:contents">
        <Link to="/" aria-label="Mentat, Today" className="md:hidden">
          <AppMark />
        </Link>
        <Search />
        <span className="md:hidden">
          <AskButton compact />
        </span>
      </div>
      {/* The filters. On a phone they fold away once the page is scrolled, so only the search row stays, as in Irulan. */}
      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-2 md:contents ${folded ? 'max-md:hidden' : ''}`}
      >
        {/* The same segmented control as the control room's "Viewing as". */}
        <div
          role="group"
          aria-label="Stream"
          className="inline-flex gap-0.5 rounded-md border border-line bg-tint p-0.5"
        >
          {STREAMS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={stream === s.id}
              onClick={() => set({ stream: s.id })}
              className={`h-[30px] rounded-[8px] px-3 text-sm whitespace-nowrap transition-colors duration-150 ${
                stream === s.id
                  ? 'bg-surface font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/.12),0_0_0_1px_var(--line)]'
                  : 'font-medium text-ink2 hover:text-ink'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2">
          Whose
          {/* "Mine" is the signed-in person, so their own name is left out of the list below. */}
          <select
            value={person === me.id ? 'me' : person}
            onChange={(e) => set({ person: e.target.value })}
            className={selectClass}
          >
            <option value="all">Everyone</option>
            <option value="me">Mine</option>
            <option value="agents">Agents</option>
            {(ws?.members ?? [])
              .filter((m) => m.active && m.id !== me.id)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </label>
        {scoped && (
          <button
            onClick={() => set({ stream: 'all', person: 'all' })}
            className="underline-offset-2 hover:text-ink hover:underline"
          >
            Show everything
          </button>
        )}
      </div>
    </div>
  );
}

/* True on a phone once the page below has scrolled down; false again back at the top. The gap between the two
   thresholds is wider than the filter row, so showing or hiding it cannot flip the state back and forth. */
function useFoldOnScroll() {
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    const phone = window.matchMedia('(max-width: 767px)');
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!phone.matches || !t || typeof t.scrollTop !== 'number' || t.scrollHeight - t.clientHeight < 120)
        return;
      if (t.scrollTop > 80) setFolded(true);
      else if (t.scrollTop < 4) setFolded(false);
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, []);
  return folded;
}
