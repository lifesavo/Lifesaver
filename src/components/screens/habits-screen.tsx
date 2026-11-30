"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, Check, ChevronDown, ChevronUp, Flame, Pencil, Plus, Trash2, Trophy, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const STORE_KEY = "lifesaver.habits.v1";

type Habit = {
  id: string;
  name: string;
  emoji: string;
  /** Days per week the person is aiming for. 7 means every day. */
  perWeek: number;
  /** Local date keys (YYYY-MM-DD) the habit was done. */
  done: string[];
  created: string;
  reminder?: string; // HH:MM
};

/** Starter ideas only. Tapping one fills the form; nothing is tracked until the person adds it. */
const IDEAS: { name: string; emoji: string; perWeek: number }[] = [
  { name: "Drink 8 glasses of water", emoji: "💧", perWeek: 7 },
  { name: "Walk 20 minutes", emoji: "🚶", perWeek: 5 },
  { name: "Read 10 pages", emoji: "📚", perWeek: 7 },
  { name: "Stretch", emoji: "🧘", perWeek: 7 },
  { name: "No-spend day", emoji: "💸", perWeek: 3 },
  { name: "Cook at home", emoji: "🍳", perWeek: 4 },
  { name: "In bed by 11", emoji: "😴", perWeek: 7 },
  { name: "Floss", emoji: "🦷", perWeek: 7 },
  { name: "Work out", emoji: "💪", perWeek: 3 },
  { name: "Call family", emoji: "📞", perWeek: 1 },
];

const EMOJIS = ["✅", "💧", "🚶", "🏃", "💪", "🧘", "📚", "🍎", "🥗", "🍳", "😴", "🦷", "💊", "💸", "📞", "🧹", "🌱", "✍️", "🎸", "🚭"];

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
  return new Date(y, m - 1, d);
}

function shiftDay(key: string, days: number) {
  const d = parseKey(key);
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

/** Monday of the week containing the date. */
function weekStart(key: string) {
  const d = parseKey(key);
  const offset = (d.getDay() + 6) % 7;
  return shiftDay(key, -offset);
}

function dayLetter(key: string) {
  return parseKey(key).toLocaleDateString(undefined, { weekday: "narrow" });
}

function dayLabel(key: string) {
  return parseKey(key).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

function clock(time: string) {
  const [h, m] = time.split(":").map(Number);
  return new Date(2000, 0, 1, h || 0, m || 0).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function icsEscape(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function goalText(perWeek: number) {
  if (perWeek >= 7) return "Every day";
  return `${perWeek}× a week`;
}

type Stats = {
  streak: number;
  best: number;
  unit: "day" | "week";
  thisWeek: number;
  doneToday: boolean;
  last30: number;
  total: number;
};

function countInWeek(set: Set<string>, start: string) {
  let n = 0;
  for (let i = 0; i < 7; i++) if (set.has(shiftDay(start, i))) n++;
  return n;
}

function statsFor(h: Habit, today: string): Stats {
  const set = new Set(h.done);
  const doneToday = set.has(today);
  const thisWeekStart = weekStart(today);
  const thisWeek = countInWeek(set, thisWeekStart);
  let last30 = 0;
  for (let i = 0; i < 30; i++) if (set.has(shiftDay(today, -i))) last30++;
  const sorted = [...set].filter((k) => k <= today).sort();

  if (h.perWeek >= 7) {
    // Daily: today counts if done; a not-yet-done today doesn't break the streak.
    let streak = 0;
    let cursor = doneToday ? today : shiftDay(today, -1);
    while (set.has(cursor)) {
      streak++;
      cursor = shiftDay(cursor, -1);
    }
    let best = 0;
    let run = 0;
    let prev = "";
    for (const k of sorted) {
      run = prev && shiftDay(prev, 1) === k ? run + 1 : 1;
      best = Math.max(best, run);
      prev = k;
    }
    return { streak, best: Math.max(best, streak), unit: "day", thisWeek, doneToday, last30, total: sorted.length };
  }

  // A few times a week: count weeks in a row that hit the goal. This week counts once it's hit.
  const met = (start: string) => countInWeek(set, start) >= h.perWeek;
  let streak = 0;
  let cursor = met(thisWeekStart) ? thisWeekStart : shiftDay(thisWeekStart, -7);
  while (met(cursor)) {
    streak++;
    cursor = shiftDay(cursor, -7);
  }
  let best = 0;
  if (sorted.length) {
    let run = 0;
    for (let w = weekStart(sorted[0]); w <= thisWeekStart; w = shiftDay(w, 7)) {
      run = met(w) ? run + 1 : 0;
      best = Math.max(best, run);
    }
  }
  return { streak, best: Math.max(best, streak), unit: "week", thisWeek, doneToday, last30, total: sorted.length };
}

function downloadReminder(h: Habit, time: string) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const start = dateKey(new Date()).replace(/-/g, "");
  const title = `${h.emoji} ${h.name}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//LifeSaver//Habits//EN",
    "BEGIN:VEVENT",
    `UID:${newId()}@lifesaver`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${start}T${time.replace(":", "")}00`,
    "DURATION:PT10M",
    "RRULE:FREQ=DAILY",
    `SUMMARY:${icsEscape(title)}`,
    `DESCRIPTION:${icsEscape(`${goalText(h.perWeek)}. Check it off in LifeSaver Habits.`)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(title)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${h.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "habit"}-reminder.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

type Draft = { id: string | null; name: string; emoji: string; perWeek: number };
const EMPTY_DRAFT: Draft = { id: null, name: "", emoji: "✅", perWeek: 7 };

export function HabitsScreen() {
  const [loaded, setLoaded] = useState(false);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [today, setToday] = useState(() => dateKey(new Date()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [lastDeleted, setLastDeleted] = useState<{ habit: Habit; index: number } | null>(null);
  const [reminderTime, setReminderTime] = useState("08:00");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as { habits?: Habit[] };
        if (Array.isArray(s.habits)) {
          setHabits(
            s.habits
              .filter((h) => h && typeof h.name === "string" && typeof h.id === "string")
              .map((h) => ({
                ...h,
                emoji: typeof h.emoji === "string" ? h.emoji : "✅",
                perWeek: Math.min(7, Math.max(1, Number(h.perWeek) || 7)),
                done: Array.isArray(h.done) ? h.done.filter((k) => typeof k === "string") : [],
              })),
          );
        }
      }
    } catch {
      // Ignore unreadable saved data and start fresh.
    }
    setLoaded(true);
    // Roll "today" over if the app stays open past midnight.
    const t = setInterval(() => setToday(dateKey(new Date())), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ habits }));
    } catch {
      // Storage full or blocked; keep working in memory.
    }
  }, [habits, loaded]);

  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6)), [today]);
  const stats = useMemo(() => new Map(habits.map((h) => [h.id, statsFor(h, today)])), [habits, today]);

  // "Due today" = daily habits, plus weekly ones that haven't hit this week's goal yet (or were done today).
  const dueToday = habits.filter((h) => {
    const s = stats.get(h.id)!;
    return h.perWeek >= 7 || s.doneToday || s.thisWeek < h.perWeek;
  });
  const doneCount = dueToday.filter((h) => stats.get(h.id)!.doneToday).length;
  const allDone = dueToday.length > 0 && doneCount === dueToday.length;

  function toggle(id: string, key: string) {
    if (key > today) return;
    setHabits((list) =>
      list.map((h) => (h.id === id ? { ...h, done: h.done.includes(key) ? h.done.filter((k) => k !== key) : [...h.done, key].slice(-2000) } : h)),
    );
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const name = draft.name.trim().slice(0, 50);
    if (!name) return;
    if (draft.id) {
      setHabits((list) => list.map((h) => (h.id === draft.id ? { ...h, name, emoji: draft.emoji, perWeek: draft.perWeek } : h)));
    } else {
      setHabits((list) => [...list, { id: newId(), name, emoji: draft.emoji, perWeek: draft.perWeek, done: [], created: today }].slice(0, 40));
    }
    setDraft(null);
  }

  function remove(id: string) {
    const index = habits.findIndex((h) => h.id === id);
    if (index < 0) return;
    setLastDeleted({ habit: habits[index], index });
    setHabits((list) => list.filter((h) => h.id !== id));
    setOpen(null);
  }

  function move(id: string, dir: -1 | 1) {
    setHabits((list) => {
      const i = list.findIndex((h) => h.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  const form = draft ? (
    <form onSubmit={save} className="space-y-3 rounded-3xl border bg-card px-4 py-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-2xl leading-tight">{draft.id ? "Edit habit" : "New habit"}</h2>
        <button type="button" onClick={() => setDraft(null)} className="rounded-full p-1" aria-label="Close">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      {!draft.id ? (
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Ideas to start with (tap to fill in)</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {IDEAS.map((idea) => (
              <button
                key={idea.name}
                type="button"
                onClick={() => setDraft({ ...draft, name: idea.name, emoji: idea.emoji, perWeek: idea.perWeek })}
                className={cn("h-8 rounded-full px-3 text-sm font-semibold", draft.name === idea.name ? "bg-primary text-primary-foreground" : "bg-secondary")}
              >
                {idea.emoji} {idea.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <Input
        placeholder="What do you want to do?"
        value={draft.name}
        maxLength={50}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        className="h-11 rounded-2xl text-base"
        aria-label="Habit name"
        autoFocus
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
      <div>
        <p className="text-xs font-semibold">How often</p>
        <div className="mt-1 grid grid-cols-7 gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setDraft({ ...draft, perWeek: n })}
              className={cn("h-10 rounded-xl text-sm font-bold", draft.perWeek === n ? "bg-primary text-primary-foreground" : "bg-secondary")}
              aria-pressed={draft.perWeek === n}
            >
              {n === 7 ? "Daily" : `${n}×`}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {draft.perWeek >= 7 ? "Every day. Your streak counts days in a row." : `${draft.perWeek} days a week, any days you like. Your streak counts weeks in a row that hit the goal.`}
        </p>
      </div>
      <Button type="submit" className="h-11 w-full rounded-2xl text-base" disabled={!draft.name.trim()}>
        {draft.id ? "Save" : "Add habit"}
      </Button>
    </form>
  ) : null;

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold tracking-wide text-primary uppercase">New · Free</p>
        <h1 className="font-serif text-3xl tracking-tight">Habits</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Water, steps, reading, no-spend days. Tap once a day to check it off, keep your streak alive, and see how the week is going.
        </p>
      </header>

      {lastDeleted ? (
        <div className="flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2 text-sm" role="status">
          <span className="flex-1 truncate">Deleted {lastDeleted.habit.name}.</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 font-semibold underline"
            onClick={() => {
              const { habit, index } = lastDeleted;
              setHabits((list) => {
                if (list.some((h) => h.id === habit.id)) return list;
                const next = [...list];
                next.splice(Math.min(index, next.length), 0, habit);
                return next;
              });
              setLastDeleted(null);
            }}
          >
            <Undo2 className="size-3.5" aria-hidden="true" /> Undo
          </button>
        </div>
      ) : null}

      {loaded ? (
        <section className={cn("flex items-center gap-3 rounded-3xl px-4 py-4 text-ink", allDone ? "bg-lime" : "bg-gold")}>
          <Flame className="size-9 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-serif text-2xl leading-tight">
              {habits.length === 0 ? "No habits yet" : allDone ? "All done today!" : `${doneCount} of ${dueToday.length} done today`}
            </p>
            <p className="text-sm">
              {habits.length === 0
                ? "Pick one small thing you want to do more often. Start with one or two."
                : allDone
                  ? "Nice work. Come back tomorrow to keep the streaks going."
                  : "Tap a circle to check it off."}
            </p>
            {dueToday.length > 0 ? (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/15" aria-hidden="true">
                <div className="h-full rounded-full bg-ink transition-all" style={{ width: `${(doneCount / dueToday.length) * 100}%` }} />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {form}

      {loaded && !draft ? (
        <Button type="button" className="h-11 w-full rounded-2xl text-base" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
          <Plus className="size-5" aria-hidden="true" /> Add a habit
        </Button>
      ) : null}

      <ul className="space-y-3">
        {habits.map((h, idx) => {
          const s = stats.get(h.id)!;
          const isOpen = open === h.id;
          const weekGoalMet = h.perWeek < 7 && s.thisWeek >= h.perWeek;
          return (
            <li key={h.id} className="rounded-3xl border bg-card px-4 py-3 shadow-sm">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => toggle(h.id, today)}
                  className={cn(
                    "flex size-12 shrink-0 items-center justify-center rounded-full border-2 text-2xl transition-colors",
                    s.doneToday ? "border-primary bg-primary text-primary-foreground" : "border-ink/25 bg-background",
                  )}
                  aria-pressed={s.doneToday}
                  aria-label={s.doneToday ? `Undo ${h.name} for today` : `Mark ${h.name} done today`}
                >
                  {s.doneToday ? <Check className="size-7" aria-hidden="true" /> : <span aria-hidden="true">{h.emoji}</span>}
                </button>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(isOpen ? null : h.id)} aria-expanded={isOpen}>
                  <span className="block truncate font-semibold">{h.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {goalText(h.perWeek)}
                    {h.perWeek < 7 ? ` · ${Math.min(s.thisWeek, 7)}/${h.perWeek} this week${weekGoalMet ? " ✓" : ""}` : ""}
                  </span>
                </button>
                <div className="shrink-0 text-right">
                  <span className={cn("inline-flex items-center gap-1 font-bold", s.streak > 0 ? "text-pop" : "text-muted-foreground")}>
                    <Flame className="size-4" aria-hidden="true" />
                    {s.streak}
                  </span>
                  <span className="block text-[10px] text-muted-foreground">{s.unit === "day" ? "day" : "wk"} streak</span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-7 gap-1.5">
                {week.map((k) => {
                  const on = h.done.includes(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => toggle(h.id, k)}
                      className="flex flex-col items-center gap-0.5"
                      aria-label={`${dayLabel(k)}: ${on ? "done" : "not done"}`}
                      aria-pressed={on}
                    >
                      <span className={cn("text-[10px] font-semibold", k === today ? "text-primary" : "text-muted-foreground")}>{dayLetter(k)}</span>
                      <span
                        className={cn(
                          "flex size-7 items-center justify-center rounded-full border",
                          on ? "border-primary bg-primary text-primary-foreground" : "border-ink/15",
                          k === today && !on ? "border-primary border-2" : "",
                        )}
                      >
                        {on ? <Check className="size-4" aria-hidden="true" /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              {isOpen ? <HabitDetail habit={h} stats={s} today={today} onToggle={(k) => toggle(h.id, k)} /> : null}

              {isOpen ? (
                <div className="mt-3 space-y-2 border-t pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-sm font-semibold">
                      <Bell className="size-4" aria-hidden="true" /> Daily reminder at
                      <input
                        type="time"
                        value={h.reminder ?? reminderTime}
                        onChange={(e) => {
                          const v = e.target.value;
                          setReminderTime(v);
                          setHabits((list) => list.map((x) => (x.id === h.id ? { ...x, reminder: v } : x)));
                        }}
                        className="h-9 rounded-xl border bg-background px-2 text-sm"
                      />
                    </label>
                    <Button type="button" size="sm" variant="secondary" className="rounded-xl" onClick={() => downloadReminder(h, h.reminder ?? reminderTime)}>
                      Add to calendar
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Adds a repeating {clock(h.reminder ?? reminderTime)} alert to your phone&apos;s calendar app. Delete the event there to stop it.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={() => setDraft({ id: h.id, name: h.name, emoji: h.emoji, perWeek: h.perWeek })}>
                      <Pencil className="size-3.5" aria-hidden="true" /> Edit
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={idx === 0} onClick={() => move(h.id, -1)} aria-label="Move up">
                      <ChevronUp className="size-4" aria-hidden="true" />
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={idx === habits.length - 1} onClick={() => move(h.id, 1)} aria-label="Move down">
                      <ChevronDown className="size-4" aria-hidden="true" />
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="ml-auto rounded-xl text-destructive" onClick={() => remove(h.id)}>
                      <Trash2 className="size-3.5" aria-hidden="true" /> Delete
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {habits.length > 0 ? (
        <p className="text-center text-xs text-muted-foreground">Tap a habit&apos;s name for its calendar, best streak, reminder, and edit options.</p>
      ) : null}

      <p className="rounded-2xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
        Forgot to check one off? Tap any of the last 7 days, or open the habit to fix older days. Habits are saved only on this phone, in this
        browser. No account, no ads, nothing shared.
      </p>
    </div>
  );
}

function HabitDetail({ habit, stats, today, onToggle }: { habit: Habit; stats: Stats; today: string; onToggle: (key: string) => void }) {
  // 5 full weeks, Monday first, ending with the current week.
  const start = shiftDay(weekStart(today), -28);
  const days = Array.from({ length: 35 }, (_, i) => shiftDay(start, i));
  const set = new Set(habit.done);
  const headers = days.slice(0, 7).map(dayLetter);
  const goal30 = habit.perWeek >= 7 ? 30 : Math.round((habit.perWeek / 7) * 30);
  const pct = goal30 ? Math.min(100, Math.round((stats.last30 / goal30) * 100)) : 0;

  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-secondary px-2 py-2">
          <p className="inline-flex items-center gap-1 text-lg font-bold">
            <Flame className="size-4 text-pop" aria-hidden="true" />
            {stats.streak}
          </p>
          <p className="text-[11px] text-muted-foreground">Current ({stats.unit === "day" ? "days" : "weeks"})</p>
        </div>
        <div className="rounded-2xl bg-secondary px-2 py-2">
          <p className="inline-flex items-center gap-1 text-lg font-bold">
            <Trophy className="size-4 text-gold" aria-hidden="true" />
            {stats.best}
          </p>
          <p className="text-[11px] text-muted-foreground">Best ({stats.unit === "day" ? "days" : "weeks"})</p>
        </div>
        <div className="rounded-2xl bg-secondary px-2 py-2">
          <p className="text-lg font-bold">{pct}%</p>
          <p className="text-[11px] text-muted-foreground">Of goal, 30 days</p>
        </div>
      </div>
      <div>
        <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-muted-foreground">
          {headers.map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1.5">
          {days.map((k) => {
            const on = set.has(k);
            const future = k > today;
            return (
              <button
                key={k}
                type="button"
                disabled={future}
                onClick={() => onToggle(k)}
                className={cn(
                  "flex aspect-square items-center justify-center rounded-lg text-xs font-semibold",
                  on ? "bg-primary text-primary-foreground" : "bg-secondary",
                  k === today ? "ring-2 ring-primary" : "",
                  future ? "opacity-30" : "",
                )}
                aria-label={`${dayLabel(k)}: ${on ? "done" : "not done"}`}
                aria-pressed={on}
              >
                {parseKey(k).getDate()}
              </button>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {stats.total} check-in{stats.total === 1 ? "" : "s"} since you started on {parseKey(habit.created || today).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}.
      </p>
    </div>
  );
}
