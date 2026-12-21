/* Roadmap: every objective and its work on a timeline. Dates come from the scheduler.
   Drag an objective's flag to move its target, or drag a task to start it later: while you drag, the schedule is
   recomputed and the old positions stay as faint ghosts, with a panel saying what moved and what went late.
   Nothing is saved until you confirm. */
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { buildInput, type ItemRow, type Output } from '@mentat/shared';
import { diff as diffOf, schedule } from '@mentat/engine';
import { todayISO, useSchedule, useWorkspace, type Workspace } from '../lib/data.ts';
import { useScoped } from '../lib/scope.ts';
import { useActions, useOpenItem } from '../lib/store.ts';
import { isClosed, objectiveOf, streamColour } from '../lib/tree.ts';
import { Chip } from '../components/controls.tsx';
import { KindMark, Person, shortDay } from '../components/bits.tsx';
import { AskButton } from '../components/AskMentat.tsx';
import { AREAS, areaOf, planIdOf } from '../lib/area.ts';
import { useActuals } from '../lib/actuals.ts';

const MS = 86_400_000;
const num = (d: string) => Math.round(Date.parse(d + 'T00:00:00Z') / MS);
const day = (n: number) => new Date(n * MS).toISOString().slice(0, 10);
/** Pixels per day: the slider's range. Below WEEK_LABELS only months are named; above DAY_LABELS every day is. */
const ZOOM_MIN = 4;
const ZOOM_MAX = 200;
/** At this many pixels per day each day is split into quarters: 06, 12 and 18 hours. */
const HOUR_LABELS = 120;
const WEEK_LABELS = 10;
const DAY_LABELS = 34;
const ROW = 40;

type Drag = { kind: 'target' | 'bar'; id: string; x0: number; from: number; delta: number };
type Pending = { kind: 'target' | 'bar'; id: string; to: string };

interface Row {
  item: ItemRow;
  depth: number;
  objective?: boolean;
  /** A milestone shown as a section (a step, N1, M0): it folds like an objective. */
  section?: boolean;
  /** A heading with no item of its own, such as "Company: everything else". */
  heading?: string;
}

/** Build first, in the plan's horizons (Now, Next, Later), then the company's own objectives. */
function objectiveOrder(o: ItemRow): number {
  const t = o.title.toLowerCase();
  if (o.fields?.stream === 'build' || /^(now|next|later)\b/.test(t))
    return t.startsWith('now') ? 0 : t.startsWith('next') ? 1 : t.startsWith('later') ? 2 : 3;
  return 4;
}

/** Orders tasks so a task sits right under the work it waits for: chains stay together, and the arrows short.
    Tasks with nothing to wait for come in rank order; each is followed by what waits for it, once all its
    waits in this list are placed. */
export function chainOrder<T extends Pick<ItemRow, 'id' | 'rank'>>(
  items: readonly T[],
  deps: readonly { from_id: string; to_id: string }[],
): T[] {
  const ids = new Set(items.map((i) => i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const before = new Map<string, string[]>();
  const after = new Map<string, string[]>();
  for (const d of deps) {
    if (!ids.has(d.from_id) || !ids.has(d.to_id)) continue;
    before.set(d.to_id, [...(before.get(d.to_id) ?? []), d.from_id]);
    after.set(d.from_id, [...(after.get(d.from_id) ?? []), d.to_id]);
  }
  const byRank = (a: string, b: string) => byId.get(a)!.rank.localeCompare(byId.get(b)!.rank);
  const placed = new Set<string>();
  const out: T[] = [];
  const place = (id: string) => {
    if (placed.has(id)) return;
    placed.add(id);
    out.push(byId.get(id)!);
    for (const next of [...(after.get(id) ?? [])].sort(byRank))
      if ((before.get(next) ?? []).every((p) => placed.has(p))) place(next);
  };
  const order = [...ids].sort(byRank);
  for (const id of order) if (!(before.get(id) ?? []).length) place(id);
  for (const id of order) place(id); // anything left (a circle) keeps its rank order
  return out;
}

function rowsOf(ws: Workspace, collapsed: Set<string>, showDone: boolean): Row[] {
  const hasKids = new Set(ws.items.map((i) => i.parent_id).filter(Boolean));
  const byId = new Map(ws.items.map((i) => [i.id, i]));
  const visible = (i: ItemRow) => showDone || !isClosed(i);
  const objectives = ws.items
    .filter((i) => i.kind === 'objective' && visible(i))
    .sort(
      (a, b) =>
        objectiveOrder(a) - objectiveOrder(b) ||
        (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') ||
        a.rank.localeCompare(b.rank),
    );
  const leaves = ws.items.filter((i) => i.kind !== 'objective' && !hasKids.has(i.id) && visible(i));
  // The nearest milestone above a task that sits directly under an objective: its section.
  const sectionOf = (i: ItemRow): ItemRow | undefined => {
    let p = i.parent_id ? byId.get(i.parent_id) : undefined;
    while (p && p.kind !== 'objective') {
      if (p.kind === 'milestone' && p.parent_id && byId.get(p.parent_id)?.kind === 'objective') return p;
      p = p.parent_id ? byId.get(p.parent_id) : undefined;
    }
    return undefined;
  };
  const out: Row[] = [];
  for (const o of objectives) {
    out.push({ item: o, depth: 0, objective: true });
    if (collapsed.has(o.id)) continue;
    const mine = leaves.filter((l) => objectiveOf(ws, l)?.id === o.id);
    const sections = ws.items
      .filter((m) => m.kind === 'milestone' && m.parent_id === o.id && visible(m))
      .sort((a, b) => a.rank.localeCompare(b.rank));
    for (const m of sections) {
      const inside = mine.filter((l) => sectionOf(l)?.id === m.id);
      if (!inside.length && !hasKids.has(m.id)) continue; // a lone milestone with no work is a leaf, shown below
      out.push({ item: m, depth: 1, section: true });
      if (collapsed.has(m.id)) continue;
      for (const l of chainOrder(inside, ws.deps)) out.push({ item: l, depth: 2 });
    }
    for (const l of chainOrder(
      mine.filter((l) => !sectionOf(l)),
      ws.deps,
    ))
      out.push({ item: l, depth: 1 });
  }
  const loose = chainOrder(
    leaves.filter((l) => !objectiveOf(ws, l)),
    ws.deps,
  );
  if (loose.length) {
    const head = { id: '__company', title: 'Company: everything not under an objective yet' } as ItemRow;
    out.push({ item: head, depth: 0, heading: head.title });
    if (!collapsed.has(head.id)) out.push(...loose.map((item) => ({ item, depth: 1 })));
  }
  return out;
}

export function Roadmap() {
  const { data: ws } = useWorkspace();
  const base = useSchedule(ws);
  const [hover, setHover] = useState<string | null>(null);
  // One click picks a task and keeps its arrows on screen; a double click opens it in the side panel.
  const [pinned, setPinned] = useState<string | null>(null);
  const pick = (id: string) => setPinned((p) => (p === id ? null : id));
  const [zoom, setZoom] = useState<number>(() => {
    try {
      const z = Number(localStorage.getItem('mentat-roadmap-zoom'));
      return z >= ZOOM_MIN && z <= ZOOM_MAX ? z : 28;
    } catch {
      return 28;
    }
  });
  const today = num(todayISO());
  // Where today sits on screen, kept in place while the zoom changes.
  const anchor = useRef<number | null>(null);
  const zoomTo = (z: number) => {
    const el = scroller.current;
    if (el) anchor.current = (today - rangeStart.current) * zoom - el.scrollLeft;
    setZoom(z);
    try {
      localStorage.setItem('mentat-roadmap-zoom', String(z));
    } catch {
      /* private window */
    }
  };
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  // Finished work is shown by default: how long past tasks took is part of the picture.
  const [showDone, setShowDoneState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mentat-roadmap-done') !== 'no';
    } catch {
      return true;
    }
  });
  const setShowDone = (v: boolean) => {
    setShowDoneState(v);
    try {
      localStorage.setItem('mentat-roadmap-done', v ? 'yes' : 'no');
    } catch {
      /* private window */
    }
  };
  const scroller = useRef<HTMLDivElement>(null);
  const rangeStart = useRef(0);
  const placed = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const { update } = useActions();
  const open = useOpenItem((s) => s.open);
  // The task open in the side panel keeps its arrows and its row lit until the panel closes.
  const openId = useOpenItem((s) => s.id);
  const { data: actuals } = useActuals();
  // The time now, in days, for the open end of a bar being built; read once per mount.
  const [nowDays] = useState(() => Date.now() / MS);
  const px = zoom;

  // The change being previewed: during a drag, or after release until confirmed.
  const change: Pending | null = drag
    ? { kind: drag.kind, id: drag.id, to: day(drag.from + drag.delta) }
    : pending;
  const draft = useMemo<Output | undefined>(() => {
    if (!ws || !change) return undefined;
    const items = ws.items.map((i) =>
      i.id !== change.id
        ? i
        : change.kind === 'target'
          ? { ...i, due_on: change.to }
          : { ...i, not_before: change.to },
    );
    return schedule(buildInput({ ...ws, items }, todayISO()));
  }, [ws, change?.id, change?.to, change?.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = draft ?? base;
  const delta = useMemo(() => (base && draft ? diffOf(base, draft) : null), [base, draft]);

  const view = useScoped(ws);
  const rows = useMemo(() => (view ? rowsOf(view, collapsed, showDone) : []), [view, collapsed, showDone]);
  const range = useMemo(() => {
    if (!shown || !ws) return { start: today - 7, end: today + 90 };
    let s = today - 7;
    let e = today + 60;
    for (const r of rows) {
      const x = shown.items[r.item.id];
      if (x) {
        s = Math.min(s, num(x.start));
        e = Math.max(e, num(x.end));
      }
      if (r.item.due_on) e = Math.max(e, num(r.item.due_on));
    }
    return { start: Math.max(s, today - 180) - 3, end: Math.min(e, today + 400) + 21 };
  }, [shown, ws, rows, today]);
  // First view: today about a third of the way in, so the past shows on the left. After that, a zoom keeps the
  // day in the middle where it was.
  useLayoutEffect(() => {
    const el = scroller.current;
    rangeStart.current = range.start;
    if (!el) return;
    const label = (el.firstElementChild?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
    const view = el.clientWidth - label;
    if (anchor.current !== null) {
      el.scrollLeft = Math.max(0, (today - range.start) * zoom - anchor.current);
      anchor.current = null;
    } else if (!placed.current && rows.length) {
      el.scrollLeft = Math.max(0, (today - range.start) * zoom - view / 3);
      placed.current = true;
    }
    rangeStart.current = range.start;
  }, [zoom, range.start, today, rows.length]);
  const width = (range.end - range.start + 1) * px;
  const xOf = (d: string | number) => ((typeof d === 'string' ? num(d) : d) - range.start) * px;
  /** Where a task's bar runs, in pixels: from the change log to the minute when it has started, else the schedule's whole days. */
  const spanOf = (id: string): { left: number; right: number; precise: boolean } | undefined => {
    const sc = shown?.items[id];
    if (!sc) return undefined;
    const item = byId.get(id);
    const act = actuals?.get(id);
    if (act && item && item.kind === 'task') {
      const end = act.end ?? Math.max(num(sc.end) + 1, nowDays);
      return { left: (act.start - range.start) * px, right: (end - range.start) * px, precise: true };
    }
    return { left: xOf(sc.start), right: xOf(sc.end) + px, precise: false };
  };
  const tookText = (days: number) => {
    const h = Math.round(days * 24);
    return h < 24 ? `${Math.max(1, h)} h` : `${Math.floor(h / 24)} d ${h % 24 ? `${h % 24} h` : ''}`.trim();
  };

  if (!ws || !base || !shown) return <div className="skeleton m-6 h-64" aria-label="Loading" />;

  const startDrag = (kind: Drag['kind'], item: ItemRow, from: number) => (e: RPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setPending(null);
    setDrag({ kind, id: item.id, x0: e.clientX, from, delta: 0 });
  };
  const moveDrag = (e: RPointerEvent) => {
    if (!drag) return;
    const d = Math.round((e.clientX - drag.x0) / px);
    if (d !== drag.delta) setDrag({ ...drag, delta: d });
  };
  const endDrag = (item: ItemRow) => () => {
    if (!drag) return;
    if (drag.delta === 0) {
      setDrag(null);
      open(item.id);
      return;
    }
    setPending({ kind: drag.kind, id: drag.id, to: day(drag.from + drag.delta) });
    setDrag(null);
  };
  async function confirm() {
    if (!pending) return;
    const p = pending;
    setPending(null);
    if (p.kind === 'target')
      await update(p.id, { due_on: p.to, due_kind: 'soft' }, { label: `Target moved to ${shortDay(p.to)}` });
    else await update(p.id, { not_before: p.to }, { label: `Starts no earlier than ${shortDay(p.to)}` });
  }

  // Month labels and week lines.
  const months: { x: number; label: string }[] = [];
  const weeks: number[] = [];
  const days: number[] = [];
  for (let n = range.start; n <= range.end; n++) {
    const d = new Date(n * MS);
    if (d.getUTCDate() === 1 || n === range.start)
      months.push({
        x: xOf(n),
        label: d.toLocaleString('en-GB', {
          month: 'short',
          year: d.getUTCMonth() === 0 || n === range.start ? 'numeric' : undefined,
          timeZone: 'UTC',
        }),
      });
    if (d.getUTCDay() === 1) weeks.push(xOf(n));
    days.push(xOf(n));
  }
  const changedItem = change ? ws.items.find((i) => i.id === change.id) : undefined;
  // What each open item still waits for: the unfinished items it depends on.
  const byId = new Map(ws.items.map((i) => [i.id, i]));
  const blockers = new Map<string, ItemRow[]>();
  for (const d of ws.deps) {
    const from = byId.get(d.from_id);
    if (!from || isClosed(from)) continue;
    blockers.set(d.to_id, [...(blockers.get(d.to_id) ?? []), from]);
  }
  const rowIndex = new Map(rows.map((r, i) => [r.item.id, i]));
  const focusId = pinned ?? openId;
  const focusItem = focusId ? byId.get(focusId) : undefined;
  const focusBefore = focusId
    ? ws.deps
        .filter((d) => d.to_id === focusId)
        .map((d) => byId.get(d.from_id))
        .filter((i): i is ItemRow => !!i)
    : [];
  const focusAfter = focusId
    ? ws.deps
        .filter((d) => d.from_id === focusId)
        .map((d) => byId.get(d.to_id))
        .filter((i): i is ItemRow => !!i)
    : [];
  const label = (i: ItemRow) => {
    const id = planIdOf(i);
    return id ? `${id} ${i.title.replace(new RegExp('^(T-)?' + id + '\\s+'), '')}` : i.title;
  };
  // Scrolls the chart to a task's row and bar, and picks it.
  const goTo = (id: string) => {
    const el = scroller.current;
    const idx = rowIndex.get(id);
    if (el && idx !== undefined) {
      const sp = spanOf(id);
      el.scrollTo({
        top: Math.max(0, idx * ROW - 120),
        left: sp ? Math.max(0, sp.left - 120) : el.scrollLeft,
        behavior: 'smooth',
      });
    }
    setPinned(id);
  };
  function LinkChip({ item }: { item: ItemRow }) {
    const done = isClosed(item);
    return (
      <button
        onClick={() => goTo(item.id)}
        title={
          rowIndex.has(item.id)
            ? 'Go to it'
            : 'Not on the chart now (folded, finished and hidden, or another stream)'
        }
        className={`inline-flex h-6 max-w-72 items-center gap-1.5 truncate rounded-md border border-line bg-surface px-2 text-xs ${done ? 'text-muted line-through' : 'text-ink'} hover:border-accent`}
      >
        <span
          aria-hidden
          className="size-1.5 shrink-0 rounded-full"
          style={{ background: areaOf(item)?.colour ?? 'var(--s0)' }}
        />
        <span className="truncate">{label(item)}</span>
      </button>
    );
  }

  return (
    <section aria-labelledby="roadmap-title" className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 md:px-6">
        <h1 id="roadmap-title" className="text-lg font-semibold">
          Roadmap
        </h1>
        <p className="hidden text-sm text-muted lg:block">
          Point at a task, or click it, to see what it waits for and what waits for it; double-click opens it.
          Drag a flag to move a target, or a bar to start later; nothing changes until you confirm.
        </p>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-sm text-muted">
            <input
              type="checkbox"
              checked={showDone}
              onChange={(e) => setShowDone(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Done
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            <span aria-hidden>−</span>
            <input
              type="range"
              aria-label="Zoom"
              min={ZOOM_MIN}
              max={ZOOM_MAX}
              step={1}
              value={zoom}
              onChange={(e) => zoomTo(Number(e.target.value))}
              className="w-36 accent-[var(--accent)]"
            />
            <span aria-hidden>+</span>
            <span className="w-14 text-xs">
              {px >= HOUR_LABELS
                ? '6 hours'
                : px >= DAY_LABELS
                  ? 'Days'
                  : px >= WEEK_LABELS
                    ? 'Weeks'
                    : 'Months'}
            </span>
          </label>
          <span className="hidden md:block">
            <AskButton compact />
          </span>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line px-4 py-2 text-xs text-ink2 md:px-6">
        {AREAS.map((a) => (
          <span key={a.key} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-4 rounded-sm" style={{ background: a.colour }} />
            {a.name}
          </span>
        ))}
        <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusMark item={{ status: 'doing' } as ItemRow} />{' '}
          <StatusMark item={{ status: 'waiting' } as ItemRow} />
          <StatusMark item={{ status: 'todo' } as ItemRow} blockedBy={[{} as ItemRow]} />
          <StatusMark item={{ status: 'done' } as ItemRow} />
        </span>
      </div>

      {/* The picked task's links, by name, so a chain that runs off screen can still be followed: click one to go to it. */}
      {focusItem && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line bg-[color-mix(in_srgb,var(--accent)_7%,var(--surface))] px-4 py-2 text-sm md:px-6">
          <span className="font-semibold">{label(focusItem)}</span>
          <span className="text-muted">waits for</span>
          {focusBefore.length ? (
            focusBefore.map((i) => <LinkChip key={i.id} item={i} />)
          ) : (
            <span className="text-muted">nothing</span>
          )}
          <span className="ml-2 text-muted">·</span>
          <span className="text-muted">needed by</span>
          {focusAfter.length ? (
            focusAfter.map((i) => <LinkChip key={i.id} item={i} />)
          ) : (
            <span className="text-muted">nothing</span>
          )}
          <span className="ml-auto flex gap-2">
            <button
              onClick={() => open(focusItem.id)}
              className="h-7 rounded-md px-2.5 text-sm text-accent hover:bg-tint"
            >
              Open
            </button>
            {pinned && (
              <button
                onClick={() => setPinned(null)}
                className="h-7 rounded-md px-2.5 text-sm text-muted hover:bg-tint"
              >
                Clear
              </button>
            )}
          </span>
        </div>
      )}

      {/* What the change does, live while dragging and until confirmed. */}
      {change && delta && changedItem && (
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-raised px-4 py-2.5 text-sm md:px-6"
          aria-live="polite"
        >
          <span className="font-medium">
            {change.kind === 'target' ? 'Target' : 'Start'} of “{changedItem.title}” → {shortDay(change.to)}
          </span>
          {delta.objectives.map((o) => (
            <span key={o.id} className="flex items-center gap-1.5">
              <KindMark kind="objective" />
              {ws.items.find((i) => i.id === o.id)?.title}:
              <span className="text-muted">
                {o.marginBefore >= 0 ? `${o.marginBefore}d spare` : `${-o.marginBefore}d late`} →{' '}
                {o.marginAfter >= 0 ? `${o.marginAfter}d spare` : `${-o.marginAfter}d late`}
              </span>
              {o.stateAfter === 'late' && o.stateBefore !== 'late' && <Chip tone="bad">Becomes late</Chip>}
              {o.stateBefore === 'late' && o.stateAfter !== 'late' && <Chip tone="good">Back on track</Chip>}
            </span>
          ))}
          <span className="text-muted">
            {delta.moved.length} item{delta.moved.length === 1 ? '' : 's'} move
            {delta.newlyLate.length > 0 && `, ${delta.newlyLate.length} go late`}
          </span>
          {pending && (
            <span className="ml-auto flex gap-2">
              <button
                onClick={() => void confirm()}
                className="h-8 rounded-md bg-accent px-3 text-sm font-medium text-accent-ink"
              >
                Keep this
              </button>
              <button
                onClick={() => setPending(null)}
                className="h-8 rounded-md px-3 text-sm text-muted hover:bg-tint"
              >
                Put it back
              </button>
            </span>
          )}
        </div>
      )}

      <div ref={scroller} className="min-h-0 flex-1 overflow-auto" onPointerMove={moveDrag}>
        <div className="relative flex" style={{ minWidth: width + 380 }}>
          {/* Row labels */}
          <div className="sticky left-0 z-20 w-[220px] shrink-0 border-r border-line bg-surface md:w-[380px]">
            <div className="sticky top-0 z-10 h-12 border-b border-line bg-surface" />
            {rows.map((r) => (
              <div
                key={r.item.id}
                onPointerEnter={() => setHover(r.item.id)}
                onPointerLeave={() => setHover(null)}
                className={`flex items-center gap-1.5 border-b border-line px-2 text-sm ${r.objective || r.heading ? 'bg-raised font-semibold' : r.section ? 'bg-[color-mix(in_srgb,var(--raised)_45%,transparent)] font-semibold' : ''} ${hover === r.item.id || openId === r.item.id || pinned === r.item.id ? 'bg-tint' : ''}`}
                style={{ height: ROW, paddingLeft: 8 + r.depth * 14 }}
              >
                {(r.objective || r.section || r.heading) && (
                  <button
                    onClick={() =>
                      setCollapsed((c) => {
                        const n = new Set(c);
                        if (n.has(r.item.id)) n.delete(r.item.id);
                        else n.add(r.item.id);
                        return n;
                      })
                    }
                    aria-label={
                      collapsed.has(r.item.id) ? `Expand ${r.item.title}` : `Collapse ${r.item.title}`
                    }
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-tint"
                  >
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 10 10"
                      aria-hidden
                      className={collapsed.has(r.item.id) ? '' : 'rotate-90'}
                    >
                      <path
                        d="m3.5 2 3 3-3 3"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                )}
                {r.objective && (
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: streamColour(ws, r.item) }}
                  />
                )}
                {!r.objective && !r.section && !r.heading && (
                  <span
                    aria-hidden
                    className="h-5 w-1 shrink-0 rounded-full"
                    style={{ background: areaOf(r.item)?.colour ?? streamColour(ws, r.item) }}
                    title={areaOf(r.item)?.name}
                  />
                )}
                <button
                  onClick={() => !r.heading && (r.objective || r.section ? open(r.item.id) : pick(r.item.id))}
                  onDoubleClick={() => !r.heading && open(r.item.id)}
                  className={`flex min-w-0 flex-1 items-center gap-1.5 text-left ${r.heading ? '' : 'hover:underline'} ${isClosed(r.item) ? 'text-muted line-through' : ''}`}
                  title={r.item.title}
                >
                  {planIdOf(r.item) && !r.objective && !r.section && (
                    <span className="shrink-0 font-mono text-[11px] font-semibold text-muted">
                      {planIdOf(r.item)}
                    </span>
                  )}
                  <span className="truncate">
                    {planIdOf(r.item)
                      ? r.item.title.replace(new RegExp('^(T-)?' + planIdOf(r.item) + '\\s+'), '')
                      : r.item.title}
                  </span>
                </button>
                {!r.objective && !r.section && !r.heading && (
                  <StatusMark item={r.item} blockedBy={blockers.get(r.item.id)} />
                )}
                {!r.objective && !r.section && !r.heading && (
                  <Person member={ws.members.find((m) => m.id === r.item.assignee_id)} />
                )}
              </div>
            ))}
          </div>

          {/* Timeline */}
          <div className="relative" style={{ width }}>
            <div className="sticky top-0 z-10 h-12 border-b border-line bg-surface">
              {months.map((m) => (
                <span
                  key={m.x}
                  className="absolute top-1.5 border-l border-line-strong pl-1.5 text-[13px] font-semibold text-ink"
                  style={{ left: m.x }}
                >
                  {m.label}
                </span>
              ))}
              {px >= DAY_LABELS &&
                px < HOUR_LABELS &&
                days.map((x) => (
                  <span
                    key={x}
                    className="absolute bottom-1 text-center text-[11px] text-ink2"
                    style={{ left: x, width: px }}
                  >
                    {new Date((range.start + x / px) * MS).getUTCDate()}
                  </span>
                ))}
              {px >= HOUR_LABELS &&
                days.map((x) => (
                  <span key={x} className="absolute bottom-1 flex text-[11px]" style={{ left: x, width: px }}>
                    <span className="w-1/4 pl-1 font-medium text-ink">
                      {new Date((range.start + x / px) * MS).toLocaleString('en-GB', {
                        weekday: 'short',
                        day: 'numeric',
                        timeZone: 'UTC',
                      })}
                    </span>
                    {['06', '12', '18'].map((hh) => (
                      <span key={hh} className="w-1/4 border-l border-line pl-1 text-muted">
                        {hh}
                      </span>
                    ))}
                  </span>
                ))}
              {px >= WEEK_LABELS &&
                px < DAY_LABELS &&
                weeks.map((x) => (
                  <span key={x} className="absolute bottom-1 pl-1 text-[11px] text-ink2" style={{ left: x }}>
                    {new Date((range.start + x / px) * MS).getUTCDate()}{' '}
                    {new Date((range.start + x / px) * MS).toLocaleString('en-GB', {
                      month: 'short',
                      timeZone: 'UTC',
                    })}
                  </span>
                ))}
            </div>
            <div className="pointer-events-none absolute inset-x-0 top-12 bottom-0">
              {px >= DAY_LABELS &&
                days.map((x) => (
                  <div
                    key={'d' + x}
                    className="absolute inset-y-0 border-l border-[color-mix(in_srgb,var(--line)_50%,transparent)]"
                    style={{ left: x }}
                  />
                ))}
              {px >= HOUR_LABELS &&
                days.flatMap((x) =>
                  [1, 2, 3].map((q) => (
                    <div
                      key={'h' + x + q}
                      className="absolute inset-y-0 border-l border-dashed border-[color-mix(in_srgb,var(--line)_45%,transparent)]"
                      style={{ left: x + (q * px) / 4 }}
                    />
                  )),
                )}
              {weeks.map((x) => (
                <div key={x} className="absolute inset-y-0 border-l border-line" style={{ left: x }} />
              ))}
              <div
                className="absolute inset-y-0 w-0.5 bg-accent"
                style={{ left: xOf(today) }}
                title="Today"
              />
            </div>

            {/* Dependencies: an arrow from the end of each task to the start of the task that waits for it.
                Shown only for the row under the pointer, so the chart stays readable. */}
            <svg
              className="pointer-events-none absolute top-12 left-0 z-[5] overflow-visible"
              width={width}
              height={rows.length * ROW}
              aria-hidden
            >
              <defs>
                <marker
                  id="rm-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path
                    d="M1.5 1.5 8 5 1.5 8.5"
                    fill="none"
                    stroke="context-stroke"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </marker>
              </defs>
              {ws.deps.map((d) => {
                const fi = rowIndex.get(d.from_id);
                const ti = rowIndex.get(d.to_id);
                const fs = shown.items[d.from_id];
                const ts = shown.items[d.to_id];
                if (fi === undefined || ti === undefined || !fs || !ts) return null;
                const from = byId.get(d.from_id);
                const open_ = from && !isClosed(from);
                const x1 = spanOf(d.from_id)?.right ?? xOf(fs.end) + px;
                const x2 = spanOf(d.to_id)?.left ?? xOf(ts.start);
                const y1 = fi * ROW + ROW / 2;
                const y2 = ti * ROW + ROW / 2;
                // A soft S-curve from the end of one bar to the start of the next; a loop back when the next starts earlier.
                const dx = Math.max(24, Math.abs(x2 - x1) / 2);
                const path =
                  x2 - x1 >= 12
                    ? `M${x1} ${y1} C${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 2} ${y2}`
                    : `M${x1} ${y1} C${x1 + 28} ${y1}, ${x1 + 28} ${(y1 + y2) / 2}, ${(x1 + x2) / 2} ${(y1 + y2) / 2} S${x2 - 28} ${y2}, ${x2 - 2} ${y2}`;
                const lit = [hover, pinned, openId].some((h) => h && (h === d.from_id || h === d.to_id));
                if (!lit) return null;
                const colour = open_ ? 'var(--accent)' : 'var(--muted)';
                return (
                  <g key={d.from_id + d.to_id} opacity={0.9}>
                    <path
                      d={path}
                      fill="none"
                      stroke={colour}
                      strokeWidth={1.5}
                      strokeLinecap="round"
                      markerEnd="url(#rm-arrow)"
                    />
                    <circle cx={x1} cy={y1} r={2.5} fill={colour} />
                  </g>
                );
              })}
            </svg>

            {rows.map((r) => {
              const s = shown.items[r.item.id];
              const sp = spanOf(r.item.id);
              const barW = sp ? sp.right - sp.left : 0;
              const b = base.items[r.item.id];
              if (!s) return <div key={r.item.id} className="border-b border-line" style={{ height: ROW }} />;
              const moved = change && b && (b.start !== s.start || b.end !== s.end);
              const closed = isClosed(r.item);
              const late = !closed && s.state === 'late';
              const colour = areaOf(r.item)?.colour ?? streamColour(ws, r.item);
              const h = r.objective ? shown.objectives[r.item.id] : undefined;
              const target = r.objective
                ? change?.kind === 'target' && change.id === r.item.id
                  ? change.to
                  : r.item.due_on
                : null;
              return (
                <div
                  key={r.item.id}
                  onPointerEnter={() => setHover(r.item.id)}
                  onPointerLeave={() => setHover(null)}
                  className={`relative border-b border-line ${r.objective ? 'bg-[color-mix(in_srgb,var(--raised)_60%,transparent)]' : ''} ${hover === r.item.id || openId === r.item.id || pinned === r.item.id ? 'bg-[color-mix(in_srgb,var(--tint)_60%,transparent)]' : ''}`}
                  style={{ height: ROW }}
                >
                  {/* ghost of the current plan while previewing */}
                  {moved && b && (
                    <div
                      className="absolute top-2.5 h-4 rounded-full border border-dashed border-line-strong"
                      style={{
                        left: xOf(b.start),
                        width: Math.max(px, (num(b.end) - num(b.start) + 1) * px),
                      }}
                      aria-hidden
                    />
                  )}
                  {r.objective ? (
                    <>
                      <div
                        className="absolute top-[15px] h-1.5 rounded-full"
                        style={{
                          left: xOf(s.start),
                          width: Math.max(px, (num(s.end) - num(s.start) + 1) * px),
                          background: late ? 'var(--bad)' : 'var(--line-strong)',
                        }}
                        title={`Work runs ${shortDay(s.start)} to ${shortDay(s.end)}`}
                      />
                      {h && target && (
                        <span
                          className={`absolute top-[9px] text-xs whitespace-nowrap ${late ? 'text-bad' : 'text-muted'}`}
                          style={{ left: Math.max(xOf(s.end), xOf(target)) + 14 }}
                        >
                          {h.marginDays < 0 ? `${-h.marginDays}d late` : `${h.marginDays}d spare`}
                        </span>
                      )}
                      {/* the target flag: drag it */}
                      {target && (
                        <>
                          {change?.kind === 'target' && change.id === r.item.id && r.item.due_on && (
                            <div
                              className="absolute inset-y-1 w-0.5 bg-line-strong opacity-60"
                              style={{ left: xOf(r.item.due_on) }}
                              aria-hidden
                            />
                          )}
                          <button
                            onPointerDown={startDrag('target', r.item, num(r.item.due_on ?? todayISO()))}
                            onPointerUp={endDrag(r.item)}
                            onKeyDown={(e) => {
                              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                              e.preventDefault();
                              const cur =
                                pending?.id === r.item.id
                                  ? num(pending.to)
                                  : num(r.item.due_on ?? todayISO());
                              setPending({
                                kind: 'target',
                                id: r.item.id,
                                to: day(cur + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 7 : 1)),
                              });
                            }}
                            aria-label={`Target for ${r.item.title}: ${shortDay(target)}. Drag, or use arrow keys, to move it.`}
                            className="absolute inset-y-0.5 z-10 flex w-4 -translate-x-1/2 cursor-ew-resize touch-none justify-center"
                            style={{ left: xOf(target) }}
                          >
                            <span
                              className="h-full w-0.5"
                              style={{ background: late ? 'var(--bad)' : 'var(--accent)' }}
                            />
                            <span
                              className="absolute top-0.5 left-1/2 h-2.5 w-3 rounded-r-sm"
                              style={{ background: late ? 'var(--bad)' : 'var(--accent)' }}
                            />
                          </button>
                        </>
                      )}
                    </>
                  ) : r.item.kind === 'milestone' ? (
                    <button
                      onClick={() => open(r.item.id)}
                      className="absolute top-2 size-4 -translate-x-1/2 rotate-45 rounded-[3px] border-2"
                      style={{
                        left: xOf(s.end) + px / 2,
                        borderColor: late ? 'var(--bad)' : 'var(--ink2)',
                        background: closed ? 'var(--ink2)' : 'var(--surface)',
                      }}
                      aria-label={`${r.item.title}, ${shortDay(s.end)}`}
                    />
                  ) : (
                    <>
                      <div
                        role="button"
                        tabIndex={0}
                        onPointerDown={closed ? undefined : startDrag('bar', r.item, num(s.start))}
                        onPointerUp={endDrag(r.item)}
                        onClick={() => pick(r.item.id)}
                        onDoubleClick={() => open(r.item.id)}
                        onKeyDown={(e) => e.key === 'Enter' && open(r.item.id)}
                        title={`${r.item.title}: ${shortDay(s.start)} – ${shortDay(s.end)}${
                          closed && sp?.precise
                            ? `, took ${tookText((sp.right - sp.left) / px)}`
                            : closed
                              ? `, took ${num(s.end) - num(s.start) + 1} day${num(s.end) === num(s.start) ? '' : 's'}`
                              : ''
                        }${late ? ' (late)' : ''}`}
                        className={`absolute top-2.5 flex h-5 touch-none items-center overflow-hidden rounded-md px-2 text-[11px] font-medium whitespace-nowrap select-none ${closed ? 'cursor-pointer opacity-70' : 'cursor-grab active:cursor-grabbing'} ${late ? 'ring-2 ring-[var(--bad)]' : r.item.status === 'waiting' ? 'ring-2 ring-[var(--warn)]' : ''}`}
                        style={{
                          left: sp ? sp.left : xOf(s.start),
                          width: Math.max(
                            sp?.precise ? 6 : px * 0.9,
                            (sp ? sp.right - sp.left : (num(s.end) - num(s.start) + 1) * px) - 2,
                          ),
                          background: `color-mix(in srgb, ${colour} ${r.item.status === 'doing' ? 70 : 45}%, var(--surface))`,
                          color: 'var(--ink)',
                          boxShadow: `inset 3px 0 0 ${colour}`,
                        }}
                      >
                        {barW > 90 ? r.item.title : ''}
                      </div>
                      {barW <= 90 && (
                        <span
                          className={`pointer-events-none absolute top-2.5 max-w-64 truncate text-[11px] ${closed ? 'text-muted line-through' : 'text-ink2'}`}
                          style={{ left: (sp ? sp.right : xOf(s.end) + px) + 4 }}
                        >
                          {r.item.title}
                        </span>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/** A small, coloured word for where a task stands: being built, waiting on you, waiting for other work, or done. */
function StatusMark({ item, blockedBy }: { item: Pick<ItemRow, 'status'>; blockedBy?: ItemRow[] }) {
  const st = item.status;
  const [label, cls, title] =
    st === 'doing'
      ? ['Building', 'bg-accent-soft text-accent', 'Being built now']
      : st === 'waiting'
        ? ['Needs you', 'bg-[color-mix(in_srgb,var(--warn)_22%,transparent)] text-ink', 'Waiting on you']
        : st === 'done'
          ? ['Done', 'bg-[color-mix(in_srgb,var(--good)_16%,transparent)] text-good', 'Finished']
          : blockedBy?.length
            ? [
                'Blocked',
                'bg-[color-mix(in_srgb,var(--bad)_12%,transparent)] text-bad',
                'Waits for ' + blockedBy.map((b) => (b.fields ? (planIdOf(b) ?? b.title) : '')).join(', '),
              ]
            : st === 'dropped'
              ? ['', '', '']
              : ['Ready', 'bg-tint text-ink2', 'Nothing it waits for is open'];
  if (!label) return null;
  return (
    <span
      title={title}
      className={`inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-[11px] font-medium ${cls}`}
    >
      {label}
    </span>
  );
}
