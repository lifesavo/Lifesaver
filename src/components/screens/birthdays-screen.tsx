"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Copy, Gift, Pencil, Plus, Search, Share2, Trash2, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const STORE_KEY = "lifesaver.birthdays.v1";

type Kind = "birthday" | "anniversary" | "other";

type Day = {
  id: string;
  name: string;
  kind: Kind;
  month: number; // 1-12
  day: number; // 1-31
  year: number | null;
  gift: string;
};

const KINDS: { id: Kind; label: string; emoji: string }[] = [
  { id: "birthday", label: "Birthday", emoji: "🎂" },
  { id: "anniversary", label: "Anniversary", emoji: "💍" },
  { id: "other", label: "Other date", emoji: "⭐" },
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const REMIND_CHOICES = [0, 1, 3, 7] as const;

function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function isLeap(y: number) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(month: number, year: number) {
  return new Date(year, month, 0).getDate();
}

/** The date this falls on in a given year. Feb 29 lands on Feb 28 in non-leap years. */
function onYear(d: Pick<Day, "month" | "day">, year: number) {
  const day = d.month === 2 && d.day === 29 && !isLeap(year) ? 28 : Math.min(d.day, daysInMonth(d.month, year));
  return new Date(year, d.month - 1, day);
}

function nextDate(d: Day, today: Date) {
  const thisYear = onYear(d, today.getFullYear());
  return thisYear >= today ? thisYear : onYear(d, today.getFullYear() + 1);
}

function daysUntil(from: Date, to: Date) {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

function whenText(days: number) {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return "in " + days + " days";
}

function ordinal(n: number) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd", "th", "th", "th", "th", "th", "th"][n % 10];
  return n + s;
}

function milestone(d: Day, next: Date) {
  if (!d.year || d.year > next.getFullYear()) return null;
  const n = next.getFullYear() - d.year;
  if (n <= 0) return null;
  if (d.kind === "birthday") return "Turns " + n;
  if (d.kind === "anniversary") return ordinal(n) + " anniversary";
  return n + (n === 1 ? " year" : " years");
}

function icsEscape(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsEvent(d: Day, next: Date, remind: number, stamp: string) {
  const kind = KINDS.find((k) => k.id === d.kind) ?? KINDS[0];
  const title = d.kind === "other" ? kind.emoji + " " + d.name : kind.emoji + " " + d.name + "'s " + kind.label.toLowerCase();
  const desc = (d.gift ? "Gift ideas: " + d.gift + ". " : "") + "From LifeSaver Birthdays.";
  const start = next.getFullYear() + pad(next.getMonth() + 1) + pad(next.getDate());
  const endDay = new Date(next.getFullYear(), next.getMonth(), next.getDate() + 1);
  const end = endDay.getFullYear() + pad(endDay.getMonth() + 1) + pad(endDay.getDate());
  const rule = d.month === 2 && d.day === 29 ? "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1" : "RRULE:FREQ=YEARLY";
  // All-day event; alarm at 9 AM on the day, or 9 AM the chosen number of days before.
  const trigger = remind === 0 ? "TRIGGER:PT9H" : "TRIGGER:-P" + (remind - 1) + "DT15H";
  return [
    "BEGIN:VEVENT",
    "UID:" + d.id + "@lifesaver-birthdays",
    "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + start,
    "DTEND;VALUE=DATE:" + end,
    rule,
    "TRANSP:TRANSPARENT",
    "SUMMARY:" + icsEscape(title),
    "DESCRIPTION:" + icsEscape(desc),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:" + icsEscape(title),
    trigger,
    "END:VALARM",
    "END:VEVENT",
  ];
}

function downloadIcs(events: string[][], filename: string) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LifeSaver//Birthdays//EN", ...events.flat(), "END:VCALENDAR"];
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
  return name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "date";
}

function greeting(d: Day, next: Date) {
  const first = d.name.split(" ")[0];
  if (d.kind === "birthday") {
    const m = milestone(d, next);
    return "Happy birthday, " + first + "! " + (m ? "Can't believe you're " + m.replace("Turns ", "") + ". " : "") + "Hope your day is amazing. 🎉";
  }
  if (d.kind === "anniversary") return "Happy anniversary, " + first + "! Wishing you many more. 💕";
  return "Thinking of you today, " + first + "! ⭐";
}

type Draft = { id: string | null; name: string; kind: Kind; month: number; day: number; year: string; gift: string };

export function BirthdaysScreen() {
  const [loaded, setLoaded] = useState(false);
  const [days, setDays] = useState<Day[]>([]);
  const [remind, setRemind] = useState<number>(1);
  const [todayKey, setTodayKey] = useState(() => startOfDay(new Date()).getTime());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [undo, setUndo] = useState<{ item: Day; index: number } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as { days?: Day[]; remind?: number };
        if (Array.isArray(s.days)) {
          setDays(
            s.days
              .filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && x.month >= 1 && x.month <= 12 && x.day >= 1 && x.day <= 31)
              .map((x) => ({
                ...x,
                kind: x.kind === "anniversary" || x.kind === "other" ? x.kind : "birthday",
                year: typeof x.year === "number" && x.year > 1900 ? x.year : null,
                gift: typeof x.gift === "string" ? x.gift : "",
              })),
          );
        }
        if (REMIND_CHOICES.includes(s.remind as 0 | 1 | 3 | 7)) setRemind(s.remind as number);
      }
    } catch {
      // Ignore unreadable saved data and start fresh.
    }
    setLoaded(true);
    const t = setInterval(() => setTodayKey(startOfDay(new Date()).getTime()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ days, remind }));
    } catch {
      // Storage full or blocked; keep working in memory.
    }
  }, [days, remind, loaded]);

  const today = useMemo(() => new Date(todayKey), [todayKey]);

  const rows = useMemo(
    () =>
      days
        .map((d) => {
          const next = nextDate(d, today);
          return { d, next, until: daysUntil(today, next) };
        })
        .sort((a, b) => a.until - b.until || a.d.name.localeCompare(b.d.name)),
    [days, today],
  );

  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.d.name.toLowerCase().includes(q) || r.d.gift.toLowerCase().includes(q)) : rows;
  const groups: { title: string; items: typeof rows }[] = [
    { title: "Today", items: shown.filter((r) => r.until === 0) },
    { title: "Next 7 days", items: shown.filter((r) => r.until >= 1 && r.until <= 7) },
    { title: "Next 30 days", items: shown.filter((r) => r.until >= 8 && r.until <= 30) },
    { title: "Later this year and beyond", items: shown.filter((r) => r.until > 30) },
  ].filter((g) => g.items.length > 0);
  const todays = rows.filter((r) => r.until === 0);
  const soonCount = rows.filter((r) => r.until <= 30).length;

  function startAdd() {
    setDraft({ id: null, name: "", kind: "birthday", month: today.getMonth() + 1, day: today.getDate(), year: "", gift: "" });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const name = draft.name.trim().slice(0, 40);
    if (!name) return;
    const y = Number(draft.year);
    const year = Number.isInteger(y) && y > 1900 && y <= today.getFullYear() ? y : null;
    const maxDay = draft.month === 2 ? 29 : daysInMonth(draft.month, 2024);
    const fields = { name, kind: draft.kind, month: draft.month, day: Math.min(draft.day, maxDay), year, gift: draft.gift.trim().slice(0, 160) };
    if (draft.id) setDays((list) => list.map((d) => (d.id === draft.id ? { ...d, ...fields } : d)));
    else setDays((list) => [...list, { id: newId(), ...fields }].slice(0, 300));
    setDraft(null);
  }

  function remove(id: string) {
    const index = days.findIndex((d) => d.id === id);
    if (index < 0) return;
    setUndo({ item: days[index], index });
    setDays((list) => list.filter((d) => d.id !== id));
    setOpen(null);
  }

  function undoLast() {
    if (!undo) return;
    setDays((list) => {
      if (list.some((d) => d.id === undo.item.id)) return list;
      const next = [...list];
      next.splice(Math.min(undo.index, next.length), 0, undo.item);
      return next;
    });
    setUndo(null);
  }

  function stamp() {
    return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  }

  async function sendWish(d: Day, next: Date) {
    const text = greeting(d, next);
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch {
      // Share sheet closed or unavailable; fall back to copy.
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(d.id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard blocked; nothing else to do.
    }
  }

  const maxDay = draft ? (draft.month === 2 ? 29 : daysInMonth(draft.month, 2024)) : 31;

  const form = draft ? (
    <form onSubmit={save} className="space-y-3 rounded-3xl border bg-card px-4 py-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-2xl leading-tight">{draft.id ? "Edit date" : "New date"}</h2>
        <button type="button" onClick={() => setDraft(null)} className="rounded-full p-1" aria-label="Close">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => setDraft({ ...draft, kind: k.id })}
            className={cn("h-10 rounded-xl text-sm font-bold", draft.kind === k.id ? "bg-primary text-primary-foreground" : "bg-secondary")}
            aria-pressed={draft.kind === k.id}
          >
            {k.emoji} {k.label}
          </button>
        ))}
      </div>
      <Input
        placeholder={draft.kind === "anniversary" ? "Whose? (Mom & Dad, Us...)" : draft.kind === "other" ? "What is it? (Dog's gotcha day...)" : "Name"}
        value={draft.name}
        maxLength={40}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        className="h-11 rounded-2xl text-base"
        aria-label="Name"
        autoFocus
      />
      <div className="grid grid-cols-[1fr_5rem_6rem] gap-2">
        <label className="text-xs font-semibold">
          Month
          <select
            value={draft.month}
            onChange={(e) => setDraft({ ...draft, month: Number(e.target.value) })}
            className="mt-1 h-11 w-full rounded-2xl border bg-background px-3 text-base"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold">
          Day
          <select
            value={Math.min(draft.day, maxDay)}
            onChange={(e) => setDraft({ ...draft, day: Number(e.target.value) })}
            className="mt-1 h-11 w-full rounded-2xl border bg-background px-3 text-base"
          >
            {Array.from({ length: maxDay }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold">
          Year (optional)
          <Input
            inputMode="numeric"
            placeholder="1990"
            value={draft.year}
            onChange={(e) => setDraft({ ...draft, year: e.target.value.replace(/\D/g, "").slice(0, 4) })}
            className="mt-1 h-11 rounded-2xl text-base"
          />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">Add the year to see the age they&apos;re turning or how many years it&apos;s been.</p>
      <Input
        placeholder="Gift ideas (optional): sizes, favorite things..."
        value={draft.gift}
        maxLength={160}
        onChange={(e) => setDraft({ ...draft, gift: e.target.value })}
        className="h-11 rounded-2xl text-base"
        aria-label="Gift ideas"
      />
      <Button type="submit" className="h-11 w-full rounded-2xl text-base" disabled={!draft.name.trim()}>
        {draft.id ? "Save" : "Add date"}
      </Button>
    </form>
  ) : null;

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold tracking-wide text-primary uppercase">New · Free</p>
        <h1 className="font-serif text-3xl tracking-tight">Birthdays</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every birthday and anniversary in one list, counted down so you never miss one. See who&apos;s next, how old they&apos;re turning, keep gift ideas, and send a quick happy-birthday text.
        </p>
      </header>

      {undo ? (
        <div className="flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2 text-sm" role="status">
          <span className="flex-1 truncate">Deleted {undo.item.name}.</span>
          <button type="button" className="inline-flex items-center gap-1 font-semibold underline" onClick={undoLast}>
            <Undo2 className="size-3.5" aria-hidden="true" /> Undo
          </button>
        </div>
      ) : null}

      {loaded ? (
        todays.length > 0 ? (
          <section className="rounded-3xl bg-pop px-4 py-4 text-white" role="status">
            <p className="text-xs font-bold tracking-wide uppercase">Today 🎉</p>
            <ul className="mt-1 space-y-2">
              {todays.map(({ d, next }) => (
                <li key={d.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block font-serif text-2xl leading-tight">
                      {KINDS.find((k) => k.id === d.kind)?.emoji} {d.name}
                    </span>
                    {milestone(d, next) ? <span className="block text-sm">{milestone(d, next)}</span> : null}
                  </span>
                  <button type="button" onClick={() => sendWish(d, next)} className="inline-flex h-9 items-center gap-1 rounded-full bg-white px-3 text-sm font-bold text-ink">
                    {copied === d.id ? <Copy className="size-4" aria-hidden="true" /> : <Share2 className="size-4" aria-hidden="true" />}
                    {copied === d.id ? "Copied" : "Send wishes"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className="rounded-3xl bg-gold px-4 py-4 text-ink">
            {rows.length === 0 ? (
              <>
                <p className="font-serif text-2xl leading-tight">No dates yet</p>
                <p className="text-sm">Start with family and close friends. Add once, and LifeSaver counts down every year.</p>
              </>
            ) : (
              <>
                <p className="text-xs font-bold tracking-wide uppercase">Next up</p>
                <p className="font-serif text-3xl leading-tight">
                  {KINDS.find((k) => k.id === rows[0].d.kind)?.emoji} {rows[0].d.name}
                </p>
                <p className="text-sm">
                  {whenText(rows[0].until)} · {rows[0].next.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                  {milestone(rows[0].d, rows[0].next) ? " · " + milestone(rows[0].d, rows[0].next) : ""}
                </p>
                <p className="mt-1 text-xs">
                  {soonCount} in the next 30 days · {rows.length} saved
                </p>
              </>
            )}
          </section>
        )
      ) : null}

      {form}

      {loaded && !draft ? (
        <Button type="button" className="h-11 w-full rounded-2xl text-base" onClick={startAdd}>
          <Plus className="size-5" aria-hidden="true" /> Add a birthday or date
        </Button>
      ) : null}

      {rows.length > 5 ? (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search names or gift ideas" className="h-11 rounded-2xl pl-9 text-base" aria-label="Search" />
        </div>
      ) : null}

      {groups.map((g) => (
        <section key={g.title} className="space-y-2">
          <h2 className="text-sm font-bold">{g.title}</h2>
          <ul className="space-y-2">
            {g.items.map(({ d, next, until }) => {
              const isOpen = open === d.id;
              const kind = KINDS.find((k) => k.id === d.kind) ?? KINDS[0];
              const m = milestone(d, next);
              return (
                <li key={d.id} className="rounded-3xl border bg-card px-4 py-3 shadow-sm">
                  <button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(isOpen ? null : d.id)} aria-expanded={isOpen}>
                    <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-secondary leading-none" aria-hidden="true">
                      <span className="text-[10px] font-bold uppercase">{MONTHS[next.getMonth()].slice(0, 3)}</span>
                      <span className="font-serif text-xl">{next.getDate()}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {kind.emoji} {d.name}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {next.toLocaleDateString(undefined, { weekday: "long" })}
                        {m ? " · " + m : ""}
                        {d.gift ? " · 🎁" : ""}
                      </span>
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-1 text-xs font-bold", until === 0 ? "bg-pop text-white" : until <= 7 ? "bg-gold text-ink" : "bg-secondary")}>
                      {whenText(until)}
                    </span>
                  </button>
                  {isOpen ? (
                    <div className="mt-3 space-y-2 border-t pt-3">
                      {d.gift ? (
                        <p className="flex gap-2 rounded-2xl bg-muted px-3 py-2 text-sm">
                          <Gift className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <span>{d.gift}</span>
                        </p>
                      ) : null}
                      <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant="outline" className="h-10 rounded-2xl" onClick={() => sendWish(d, next)}>
                          <Share2 className="size-4" aria-hidden="true" /> {copied === d.id ? "Copied" : "Send wishes"}
                        </Button>
                        <Button type="button" variant="outline" className="h-10 rounded-2xl" onClick={() => downloadIcs([icsEvent(d, next, remind, stamp())], fileSlug(d.name) + ".ics")}>
                          <CalendarPlus className="size-4" aria-hidden="true" /> Every year
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 rounded-2xl"
                          onClick={() => setDraft({ id: d.id, name: d.name, kind: d.kind, month: d.month, day: d.day, year: d.year ? String(d.year) : "", gift: d.gift })}
                        >
                          <Pencil className="size-4" aria-hidden="true" /> Edit
                        </Button>
                        <Button type="button" variant="outline" className="h-10 rounded-2xl" onClick={() => remove(d.id)}>
                          <Trash2 className="size-4" aria-hidden="true" /> Delete
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {q && shown.length === 0 ? <p className="text-center text-sm text-muted-foreground">No matches for &ldquo;{query}&rdquo;.</p> : null}

      {rows.length > 0 ? (
        <section className="space-y-2 rounded-3xl border bg-card px-4 py-3">
          <p className="text-sm font-semibold">Calendar reminder</p>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Remind me">
            {REMIND_CHOICES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRemind(n)}
                className={cn("h-9 rounded-xl text-xs font-bold", remind === n ? "bg-primary text-primary-foreground" : "bg-secondary")}
                aria-pressed={remind === n}
              >
                {n === 0 ? "Same day" : n === 1 ? "1 day before" : n + " days before"}
              </button>
            ))}
          </div>
          <Button type="button" variant="outline" className="h-11 w-full rounded-2xl" onClick={() => downloadIcs(rows.map((r) => icsEvent(r.d, r.next, remind, stamp())), "birthdays.ics")}>
            <CalendarPlus className="size-4" aria-hidden="true" /> Add all {rows.length} to my calendar, every year
          </Button>
          <p className="text-xs text-muted-foreground">Repeats yearly with a 9 AM alert. Re-adding updates the same events instead of doubling them in most calendar apps.</p>
        </section>
      ) : null}

      <p className="rounded-2xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
        You type in the dates; LifeSaver doesn&apos;t read your contacts or social accounts and never messages anyone for you. Feb 29 birthdays show on Feb 28 in non-leap years. Saved only on this phone, in this browser. No account, no ads, nothing shared.
      </p>
    </div>
  );
}
