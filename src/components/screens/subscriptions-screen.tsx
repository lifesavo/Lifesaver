"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, CalendarPlus, Check, Pencil, Plus, RotateCcw, Scissors, Trash2, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money } from "@/lib/money";

const STORE_KEY = "lifesaver.subscriptions.v1";

type Cycle = "weekly" | "monthly" | "yearly";

type Sub = {
  id: string;
  name: string;
  emoji: string;
  price: number;
  cycle: Cycle;
  /** A billing date (YYYY-MM-DD). Later renewals are worked out from it. For trials, the day the first charge hits. */
  anchor: string;
  trial: boolean;
  thinking: boolean;
  note: string;
  created: string;
};

type Canceled = { id: string; name: string; emoji: string; price: number; cycle: Cycle; on: string };

const CYCLES: { id: Cycle; label: string; short: string }[] = [
  { id: "weekly", label: "Weekly", short: "wk" },
  { id: "monthly", label: "Monthly", short: "mo" },
  { id: "yearly", label: "Yearly", short: "yr" },
];

/** Name and icon ideas only. Prices are never filled in because they change and differ by plan. */
const IDEAS: { name: string; emoji: string; cycle: Cycle }[] = [
  { name: "Netflix", emoji: "🎬", cycle: "monthly" },
  { name: "Spotify", emoji: "🎧", cycle: "monthly" },
  { name: "Disney+", emoji: "🏰", cycle: "monthly" },
  { name: "Hulu", emoji: "📺", cycle: "monthly" },
  { name: "Max", emoji: "📺", cycle: "monthly" },
  { name: "YouTube Premium", emoji: "▶️", cycle: "monthly" },
  { name: "Amazon Prime", emoji: "📦", cycle: "yearly" },
  { name: "iCloud+", emoji: "☁️", cycle: "monthly" },
  { name: "Gym", emoji: "💪", cycle: "monthly" },
  { name: "Game pass", emoji: "🎮", cycle: "monthly" },
  { name: "Phone app", emoji: "📱", cycle: "monthly" },
  { name: "Meal kit", emoji: "🥗", cycle: "weekly" },
];

const EMOJIS = ["💳", "🎬", "📺", "🎧", "🎵", "▶️", "🏰", "📦", "☁️", "💪", "🎮", "📱", "🥗", "☕", "📰", "📚", "🧠", "🚗", "🐶", "🛡️"];

const REMIND_CHOICES = [1, 3, 7] as const;

function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function dateKey(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function validKey(key: unknown): key is string {
  return typeof key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(parseKey(key).getTime());
}

function shiftDay(key: string, days: number) {
  const d = parseKey(key);
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

/** Same day of month n months later, clamped to the month's last day (Jan 31 -> Feb 28). */
function addMonths(key: string, n: number) {
  const d = parseKey(key);
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return dateKey(new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last)));
}

function daysBetween(from: string, to: string) {
  const a = parseKey(from);
  const b = parseKey(to);
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
}

/** The next billing date on or after today, rolled forward from the saved date. */
function nextRenewal(s: Pick<Sub, "anchor" | "cycle">, today: string) {
  if (s.anchor >= today) return s.anchor;
  if (s.cycle === "weekly") {
    const k = Math.ceil(daysBetween(s.anchor, today) / 7);
    return shiftDay(s.anchor, k * 7);
  }
  const step = s.cycle === "monthly" ? 1 : 12;
  let n = step;
  // Rough jump close to today, then step forward.
  const months = (parseKey(today).getFullYear() - parseKey(s.anchor).getFullYear()) * 12 + parseKey(today).getMonth() - parseKey(s.anchor).getMonth();
  if (months > step) n = Math.floor((months - 1) / step) * step;
  let next = addMonths(s.anchor, n);
  for (let i = 0; next < today && i < 400; i++) {
    n += step;
    next = addMonths(s.anchor, n);
  }
  return next;
}

function perMonth(price: number, cycle: Cycle) {
  if (cycle === "weekly") return (price * 52) / 12;
  if (cycle === "yearly") return price / 12;
  return price;
}

function perYear(price: number, cycle: Cycle) {
  if (cycle === "weekly") return price * 52;
  if (cycle === "monthly") return price * 12;
  return price;
}

function shortDate(key: string) {
  return parseKey(key).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function inDays(n: number) {
  if (n <= 0) return "today";
  if (n === 1) return "tomorrow";
  return `in ${n} days`;
}

function icsEscape(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsEvent(s: Sub, renewal: string, daysBefore: number, isTrial: boolean, stamp: string) {
  const remindOn = shiftDay(renewal, -daysBefore);
  const title = isTrial ? `${s.emoji} ${s.name} free trial ends ${shortDate(renewal)}` : `${s.emoji} ${s.name} renews ${shortDate(renewal)}`;
  const desc = isTrial
    ? `First charge of ${money(s.price)} on ${shortDate(renewal)} unless you cancel before then. Cancel where you signed up (app store or the service's account settings).`
    : `${money(s.price)} ${CYCLES.find((c) => c.id === s.cycle)?.label.toLowerCase()} charge. Still using it? Cancel before the renewal date if not.`;
  // Repeat for regular subscriptions; month-end dates repeat badly in calendars, so those stay one-time.
  const repeat = !isTrial && (s.cycle === "weekly" || parseKey(s.anchor).getDate() <= 28);
  const rule = s.cycle === "weekly" ? "WEEKLY" : s.cycle === "monthly" ? "MONTHLY" : "YEARLY";
  return [
    "BEGIN:VEVENT",
    `UID:${newId()}@lifesaver`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${remindOn.replace(/-/g, "")}T090000`,
    "DURATION:PT15M",
    ...(repeat ? [`RRULE:FREQ=${rule}`] : []),
    `SUMMARY:${icsEscape(title)}`,
    `DESCRIPTION:${icsEscape(desc)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(title)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
  ];
}

function downloadIcs(events: string[][], filename: string) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LifeSaver//Subscriptions//EN", ...events.flat(), "END:VCALENDAR"];
  const url = URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function fileSlug(name: string) {
  return name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "subscription";
}

type Draft = { id: string | null; name: string; emoji: string; price: string; cycle: Cycle; anchor: string; trial: boolean; note: string };

type Filter = "all" | "soon" | "thinking";

export function SubscriptionsScreen() {
  const [loaded, setLoaded] = useState(false);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [canceled, setCanceled] = useState<Canceled[]>([]);
  const [today, setToday] = useState(() => dateKey(new Date()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [remindDays, setRemindDays] = useState<number>(3);
  const [undo, setUndo] = useState<{ sub: Sub; index: number; kind: "deleted" | "canceled" } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as { subs?: Sub[]; canceled?: Canceled[]; remindDays?: number };
        if (Array.isArray(s.subs)) {
          setSubs(
            s.subs
              .filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && validKey(x.anchor))
              .map((x) => ({
                ...x,
                emoji: typeof x.emoji === "string" ? x.emoji : "💳",
                price: Math.max(0, Number(x.price) || 0),
                cycle: x.cycle === "weekly" || x.cycle === "yearly" ? x.cycle : "monthly",
                trial: !!x.trial,
                thinking: !!x.thinking,
                note: typeof x.note === "string" ? x.note : "",
              })),
          );
        }
        if (Array.isArray(s.canceled)) setCanceled(s.canceled.filter((c) => c && typeof c.name === "string").slice(0, 50));
        if (REMIND_CHOICES.includes(s.remindDays as 1 | 3 | 7)) setRemindDays(s.remindDays as number);
      }
    } catch {
      // Ignore unreadable saved data and start fresh.
    }
    setLoaded(true);
    const t = setInterval(() => setToday(dateKey(new Date())), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ subs, canceled, remindDays }));
    } catch {
      // Storage full or blocked; keep working in memory.
    }
  }, [subs, canceled, remindDays, loaded]);

  const rows = useMemo(
    () =>
      subs
        .map((s) => {
          const trialActive = s.trial && s.anchor >= today;
          const next = nextRenewal(s, today);
          const days = daysBetween(today, next);
          return { s, next, days, trialActive, soon: days <= 7 };
        })
        .sort((a, b) => a.next.localeCompare(b.next) || a.s.name.localeCompare(b.s.name)),
    [subs, today],
  );

  const monthly = subs.reduce((t, s) => t + perMonth(s.price, s.cycle), 0);
  const yearly = subs.reduce((t, s) => t + perYear(s.price, s.cycle), 0);
  const thinkingYear = subs.filter((s) => s.thinking).reduce((t, s) => t + perYear(s.price, s.cycle), 0);
  const thinkingCount = subs.filter((s) => s.thinking).length;
  const savedYear = canceled.reduce((t, c) => t + perYear(c.price, c.cycle), 0);
  const soonRows = rows.filter((r) => r.soon);
  const trialsEnding = rows.filter((r) => r.trialActive && r.days <= 7);
  const next30 = rows.filter((r) => r.days <= 30).reduce((t, r) => t + r.s.price, 0);

  const shown = rows.filter((r) => (filter === "soon" ? r.soon : filter === "thinking" ? r.s.thinking : true));

  function startAdd() {
    setDraft({ id: null, name: "", emoji: "💳", price: "", cycle: "monthly", anchor: today, trial: false, note: "" });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const name = draft.name.trim().slice(0, 40);
    const price = Math.round(Math.max(0, Number(draft.price.replace(/[$,\s]/g, "")) || 0) * 100) / 100;
    if (!name || !validKey(draft.anchor)) return;
    const fields = { name, emoji: draft.emoji, price, cycle: draft.cycle, anchor: draft.anchor, trial: draft.trial, note: draft.note.trim().slice(0, 140) };
    if (draft.id) {
      setSubs((list) => list.map((s) => (s.id === draft.id ? { ...s, ...fields } : s)));
    } else {
      setSubs((list) => [...list, { id: newId(), thinking: false, created: today, ...fields }].slice(0, 80));
    }
    setDraft(null);
  }

  function removeSub(id: string, kind: "deleted" | "canceled") {
    const index = subs.findIndex((s) => s.id === id);
    if (index < 0) return;
    const sub = subs[index];
    setUndo({ sub, index, kind });
    setSubs((list) => list.filter((s) => s.id !== id));
    if (kind === "canceled") {
      setCanceled((list) => [{ id: sub.id, name: sub.name, emoji: sub.emoji, price: sub.price, cycle: sub.cycle, on: today }, ...list].slice(0, 50));
    }
    setOpen(null);
  }

  function undoLast() {
    if (!undo) return;
    const { sub, index, kind } = undo;
    setSubs((list) => {
      if (list.some((s) => s.id === sub.id)) return list;
      const next = [...list];
      next.splice(Math.min(index, next.length), 0, sub);
      return next;
    });
    if (kind === "canceled") setCanceled((list) => list.filter((c) => c.id !== sub.id));
    setUndo(null);
  }

  function restoreCanceled(c: Canceled) {
    setCanceled((list) => list.filter((x) => x.id !== c.id));
    setSubs((list) => [...list, { id: newId(), name: c.name, emoji: c.emoji, price: c.price, cycle: c.cycle, anchor: today, trial: false, thinking: false, note: "", created: today }]);
  }

  function addAllToCalendar() {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const events = rows.map((r) => icsEvent(r.s, r.next, Math.min(remindDays, Math.max(0, r.days)), r.trialActive, stamp));
    if (events.length) downloadIcs(events, "subscription-reminders.ics");
  }

  const form = draft ? (
    <form onSubmit={save} className="space-y-3 rounded-3xl border bg-card px-4 py-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-2xl leading-tight">{draft.id ? "Edit subscription" : "New subscription"}</h2>
        <button type="button" onClick={() => setDraft(null)} className="rounded-full p-1" aria-label="Close">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      {!draft.id ? (
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Common ones (tap to fill the name, then type what you pay)</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {IDEAS.map((idea) => (
              <button
                key={idea.name}
                type="button"
                onClick={() => setDraft({ ...draft, name: idea.name, emoji: idea.emoji, cycle: idea.cycle })}
                className={cn("h-8 rounded-full px-3 text-sm font-semibold", draft.name === idea.name ? "bg-primary text-primary-foreground" : "bg-secondary")}
              >
                {idea.emoji} {idea.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <Input
        placeholder="Name (Netflix, gym, cloud storage...)"
        value={draft.name}
        maxLength={40}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        className="h-11 rounded-2xl text-base"
        aria-label="Subscription name"
        autoFocus
      />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold">
          {draft.trial ? "Price after the trial" : "Price"}
          <div className="relative mt-1">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground">$</span>
            <Input
              inputMode="decimal"
              placeholder="0.00"
              value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: e.target.value.replace(/[^0-9.,$]/g, "").slice(0, 9) })}
              className="h-11 rounded-2xl pl-7 text-base"
            />
          </div>
        </label>
        <label className="text-xs font-semibold">
          {draft.trial ? "Trial ends / first charge" : "Next charge date"}
          <Input
            type="date"
            value={draft.anchor}
            onChange={(e) => setDraft({ ...draft, anchor: e.target.value })}
            className="mt-1 h-11 rounded-2xl text-base"
            required
          />
        </label>
      </div>
      <div>
        <p className="text-xs font-semibold">Billed</p>
        <div className="mt-1 grid grid-cols-3 gap-1.5">
          {CYCLES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setDraft({ ...draft, cycle: c.id })}
              className={cn("h-10 rounded-xl text-sm font-bold", draft.cycle === c.id ? "bg-primary text-primary-foreground" : "bg-secondary")}
              aria-pressed={draft.cycle === c.id}
            >
              {c.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Any past or upcoming charge date works. LifeSaver rolls it forward to the next renewal for you.
        </p>
      </div>
      <label className="flex items-center gap-3 rounded-2xl border px-3 py-3 text-sm">
        <input type="checkbox" checked={draft.trial} onChange={(e) => setDraft({ ...draft, trial: e.target.checked })} className="size-4 accent-[var(--primary)]" />
        <span>
          <span className="block font-semibold">This is a free trial</span>
          <span className="block text-xs text-muted-foreground">We&apos;ll flag it as the end date gets close so you can cancel before the first charge.</span>
        </span>
      </label>
      <Input
        placeholder="Note (optional): which card, family plan, login email..."
        value={draft.note}
        maxLength={140}
        onChange={(e) => setDraft({ ...draft, note: e.target.value })}
        className="h-11 rounded-2xl text-base"
        aria-label="Note"
      />
      <div>
        <p className="text-xs font-semibold">Icon</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setDraft({ ...draft, emoji: em })}
              className={cn("flex size-9 items-center justify-center rounded-xl text-lg", draft.emoji === em ? "bg-primary/20 ring-2 ring-primary" : "bg-secondary")}
              aria-label={`Icon ${em}`}
              aria-pressed={draft.emoji === em}
            >
              {em}
            </button>
          ))}
        </div>
      </div>
      <Button type="submit" className="h-11 w-full rounded-2xl text-base" disabled={!draft.name.trim() || !validKey(draft.anchor)}>
        {draft.id ? "Save" : "Add subscription"}
      </Button>
    </form>
  ) : null;

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold tracking-wide text-primary uppercase">New · Free</p>
        <h1 className="font-serif text-3xl tracking-tight">Subscriptions</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every streaming, app and gym charge in one list. See what they cost a month and a year, catch renewals and free trials before they hit, and spot the ones to cut.
        </p>
      </header>

      {undo ? (
        <div className="flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2 text-sm" role="status">
          <span className="flex-1 truncate">
            {undo.kind === "canceled" ? `Moved ${undo.sub.name} to canceled.` : `Deleted ${undo.sub.name}.`}
          </span>
          <button type="button" className="inline-flex items-center gap-1 font-semibold underline" onClick={undoLast}>
            <Undo2 className="size-3.5" aria-hidden="true" /> Undo
          </button>
        </div>
      ) : null}

      {loaded ? (
        <section className="rounded-3xl bg-gold px-4 py-4 text-ink">
          {subs.length === 0 ? (
            <>
              <p className="font-serif text-2xl leading-tight">No subscriptions yet</p>
              <p className="text-sm">Add the ones you know about. Check your app store subscriptions and last month&apos;s card statement to find the rest.</p>
            </>
          ) : (
            <>
              <p className="text-xs font-bold tracking-wide uppercase">You pay about</p>
              <p className="font-serif text-4xl leading-none tabular-nums">
                {money(monthly)}
                <span className="text-lg">/mo</span>
              </p>
              <p className="mt-1 text-sm">
                {money(yearly)} a year across {subs.length} subscription{subs.length === 1 ? "" : "s"} · {money(next30)} due in the next 30 days
              </p>
            </>
          )}
        </section>
      ) : null}

      {trialsEnding.length > 0 ? (
        <section className="rounded-3xl bg-pop px-4 py-3 text-white" role="status">
          <p className="text-xs font-bold tracking-wide uppercase">Free trial ending</p>
          <ul className="mt-1 space-y-1 text-sm">
            {trialsEnding.map((r) => (
              <li key={r.s.id}>
                {r.s.emoji} <span className="font-semibold">{r.s.name}</span> starts charging {money(r.s.price)} {inDays(r.days)} ({shortDate(r.next)})
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-white/85">Not sure you want it? Cancel now. Most trials keep working until the end date anyway.</p>
        </section>
      ) : null}

      {thinkingCount > 0 || savedYear > 0 ? (
        <section className="grid grid-cols-2 gap-2 text-ink">
          <div className="rounded-3xl bg-lime px-3 py-3">
            <p className="text-[11px] font-bold tracking-wide uppercase">Thinking of canceling</p>
            <p className="font-serif text-2xl leading-tight tabular-nums">{money(thinkingYear)}<span className="text-sm">/yr</span></p>
            <p className="text-xs">you&apos;d save on {thinkingCount} sub{thinkingCount === 1 ? "" : "s"}</p>
          </div>
          <div className="rounded-3xl bg-mint px-3 py-3">
            <p className="text-[11px] font-bold tracking-wide uppercase">Already canceled</p>
            <p className="font-serif text-2xl leading-tight tabular-nums">{money(savedYear)}<span className="text-sm">/yr</span></p>
            <p className="text-xs">saved on {canceled.length} sub{canceled.length === 1 ? "" : "s"}</p>
          </div>
        </section>
      ) : null}

      {form}

      {loaded && !draft ? (
        <Button type="button" className="h-11 w-full rounded-2xl text-base" onClick={startAdd}>
          <Plus className="size-5" aria-hidden="true" /> Add a subscription
        </Button>
      ) : null}

      {subs.length > 0 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
          {(
            [
              ["all", `All ${subs.length}`],
              ["soon", `Renews in 7 days · ${soonRows.length}`],
              ["thinking", `Thinking of canceling · ${thinkingCount}`],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={cn("h-8 rounded-full px-3 text-sm font-semibold", filter === id ? "bg-primary text-primary-foreground" : "bg-secondary")}
              aria-pressed={filter === id}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <ul className="space-y-3">
        {shown.map(({ s, next, days, trialActive, soon }) => {
          const isOpen = open === s.id;
          return (
            <li key={s.id} className={cn("rounded-3xl border bg-card px-4 py-3 shadow-sm", s.thinking && "border-dashed border-pop/50")}>
              <button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>
                <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-secondary text-2xl" aria-hidden="true">
                  {s.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {trialActive ? "Trial ends" : "Renews"} {shortDate(next)} · {inDays(days)}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {trialActive ? (
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase", days <= 3 ? "bg-pop text-white" : "bg-gold text-ink")}>Free trial</span>
                    ) : null}
                    {soon && !trialActive ? <span className="rounded-full bg-cyan px-2 py-0.5 text-[10px] font-bold text-ink uppercase">Renews soon</span> : null}
                    {s.thinking ? <span className="rounded-full bg-lime px-2 py-0.5 text-[10px] font-bold text-ink uppercase">Thinking of canceling</span> : null}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-serif text-xl leading-none tabular-nums">{money(s.price)}</span>
                  <span className="block text-[11px] text-muted-foreground">/{CYCLES.find((c) => c.id === s.cycle)?.short}</span>
                  {s.cycle !== "yearly" ? (
                    <span className="block text-[11px] text-muted-foreground">{money(perYear(s.price, s.cycle))}/yr</span>
                  ) : (
                    <span className="block text-[11px] text-muted-foreground">{money(perMonth(s.price, s.cycle))}/mo</span>
                  )}
                </span>
              </button>

              {isOpen ? (
                <div className="mt-3 space-y-3 border-t pt-3">
                  {s.note ? <p className="text-sm text-muted-foreground">{s.note}</p> : null}

                  <button
                    type="button"
                    onClick={() => setSubs((list) => list.map((x) => (x.id === s.id ? { ...x, thinking: !x.thinking } : x)))}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm",
                      s.thinking ? "bg-lime text-ink" : "bg-secondary",
                    )}
                    aria-pressed={s.thinking}
                  >
                    <Scissors className="size-5 shrink-0" aria-hidden="true" />
                    <span>
                      <span className="block font-semibold">{s.thinking ? "Thinking of canceling" : "Mark as thinking of canceling"}</span>
                      <span className="block text-xs">
                        Canceling saves {money(perYear(s.price, s.cycle))} a year ({money(perMonth(s.price, s.cycle))} a month).
                      </span>
                    </span>
                  </button>

                  <div className="space-y-2">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      <Bell className="size-4" aria-hidden="true" /> Remind me
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {REMIND_CHOICES.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRemindDays(n)}
                          className={cn("h-8 rounded-full px-3 text-sm font-semibold", remindDays === n ? "bg-primary text-primary-foreground" : "bg-secondary")}
                          aria-pressed={remindDays === n}
                        >
                          {n === 1 ? "1 day" : `${n} days`} before
                        </button>
                      ))}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="rounded-xl"
                      onClick={() => {
                        const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
                        downloadIcs([icsEvent(s, next, Math.min(remindDays, Math.max(0, days)), trialActive, stamp)], `${fileSlug(s.name)}-reminder.ics`);
                      }}
                    >
                      <CalendarPlus className="size-3.5" aria-hidden="true" /> Add to calendar
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      {trialActive
                        ? "Adds a one-time 9 AM alert before the trial turns into a paid charge."
                        : "Adds a 9 AM alert before each renewal to your phone's calendar app. Delete the event there to stop it."}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
                    <p className="font-semibold text-foreground">How to cancel</p>
                    Cancel where you signed up. Billed by Apple: Settings, tap your name, then Subscriptions. Billed by Google Play: open Play Store, tap your
                    profile, then Payments &amp; subscriptions. Otherwise sign in on the company&apos;s own website or app and look under Account or Billing. Gyms
                    often need a form or visit, so check your contract.
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={() => removeSub(s.id, "canceled")}>
                      <Check className="size-3.5" aria-hidden="true" /> I canceled it
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-xl"
                      onClick={() =>
                        setDraft({ id: s.id, name: s.name, emoji: s.emoji, price: s.price ? String(s.price) : "", cycle: s.cycle, anchor: s.anchor, trial: s.trial, note: s.note })
                      }
                    >
                      <Pencil className="size-3.5" aria-hidden="true" /> Edit
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="ml-auto rounded-xl text-destructive" onClick={() => removeSub(s.id, "deleted")}>
                      <Trash2 className="size-3.5" aria-hidden="true" /> Delete
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {subs.length > 0 && shown.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">
          {filter === "soon" ? "Nothing renews in the next 7 days." : "Nothing marked yet. Open a subscription and tap Mark as thinking of canceling."}
        </p>
      ) : null}

      {subs.length > 0 ? (
        <>
          <p className="text-center text-xs text-muted-foreground">Tap a subscription for reminders, cancel tips, and edit options.</p>
          <Button type="button" variant="outline" className="h-11 w-full rounded-2xl" onClick={addAllToCalendar}>
            <CalendarPlus className="size-4" aria-hidden="true" /> Add all renewals to calendar ({remindDays === 1 ? "1 day" : `${remindDays} days`} before)
          </Button>
        </>
      ) : null}

      {canceled.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold">Canceled</h2>
          <ul className="space-y-2">
            {canceled.map((c) => (
              <li key={c.id} className="flex items-center gap-3 rounded-2xl bg-secondary px-3 py-2 text-sm">
                <span aria-hidden="true">{c.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold line-through decoration-ink/40">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    Saving {money(perYear(c.price, c.cycle))}/yr · since {parseKey(validKey(c.on) ? c.on : today).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                </span>
                <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold underline" onClick={() => restoreCanceled(c)}>
                  <RotateCcw className="size-3.5" aria-hidden="true" /> Signed up again
                </button>
                <button
                  type="button"
                  className="rounded-full p-1"
                  onClick={() => setCanceled((list) => list.filter((x) => x.id !== c.id))}
                  aria-label={`Remove ${c.name} from canceled`}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="rounded-2xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
        You type in what you pay; LifeSaver doesn&apos;t connect to your bank or any company, and nothing is canceled for you. Totals are estimates (weekly
        counts as 52 a year). Saved only on this phone, in this browser. No account, no ads, nothing shared.
      </p>
    </div>
  );
}
