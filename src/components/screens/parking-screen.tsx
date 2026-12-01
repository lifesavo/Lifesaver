"use client";

import { useEffect, useState } from "react";
import { Bell, Car, Clock, Copy, LocateFixed, MapPin, Navigation, Trash2, Undo2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const STORE_KEY = "lifesaver.parking.v1";

type Spot = {
  id: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
  note: string;
  savedAt: string; // ISO
  meterEnds?: string; // ISO
};

type Saved = { current: Spot | null; history: Spot[] };

const QUICK_NOTES = ["Level 1", "Level 2", "Level 3", "Row A", "Near entrance", "Street parking", "Garage", "Lot by the doors"];
const METER_CHOICES = [15, 30, 60, 90, 120, 180];

function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function mapsLink(s: Spot) {
  if (s.lat == null || s.lng == null) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${s.lat.toFixed(6)},${s.lng.toFixed(6)}&travelmode=walking`;
}

function appleLink(s: Spot) {
  if (s.lat == null || s.lng == null) return null;
  return `https://maps.apple.com/?daddr=${s.lat.toFixed(6)},${s.lng.toFixed(6)}&dirflg=w`;
}

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function prettyDistance(m: number) {
  const feet = m * 3.28084;
  if (feet < 1000) return `${Math.round(feet / 10) * 10} ft`;
  return `${(m / 1609.344).toFixed(m < 16093 ? 1 : 0)} mi`;
}

function walkMinutes(m: number) {
  return Math.max(1, Math.round(m / 80)); // about 3 mph
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function whenLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  const day = same ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return `${day}, ${timeLabel(iso)}`;
}

function sinceLabel(iso: string, now: number) {
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} hr ${mins % 60} min ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

function countdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function icsStamp(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function icsEscape(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function downloadMeterAlert(spot: Spot, warnMinutes: number) {
  if (!spot.meterEnds) return;
  const ends = new Date(spot.meterEnds);
  const link = mapsLink(spot);
  const desc = [spot.note ? `Parked: ${spot.note}` : "", link ? `Walk back: ${link}` : "", "From LifeSaver Parking."].filter(Boolean).join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//LifeSaver//Parking//EN",
    "BEGIN:VEVENT",
    `UID:${newId()}@lifesaver`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(new Date(ends.getTime() - 5 * 60000))}`,
    `DTEND:${icsStamp(ends)}`,
    `SUMMARY:${icsEscape("Parking meter runs out at " + timeLabel(spot.meterEnds))}`,
    `DESCRIPTION:${icsEscape(desc)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape("Parking meter runs out soon")}`,
    `TRIGGER:-PT${Math.max(0, warnMinutes - 5)}M`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "parking-meter-alert.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ParkingScreen() {
  const [loaded, setLoaded] = useState(false);
  const [data, setData] = useState<Saved>({ current: null, history: [] });
  const [note, setNote] = useState("");
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [customMins, setCustomMins] = useState("");
  const [warn, setWarn] = useState(10);
  const [copied, setCopied] = useState(false);
  const [undo, setUndo] = useState<Spot | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as Partial<Saved>;
        const ok = (x: unknown): x is Spot => !!x && typeof (x as Spot).id === "string" && typeof (x as Spot).savedAt === "string";
        setData({
          current: ok(s.current) ? { ...s.current, note: String(s.current.note ?? "") } : null,
          history: Array.isArray(s.history) ? s.history.filter(ok).map((h) => ({ ...h, note: String(h.note ?? "") })).slice(0, 10) : [],
        });
      }
    } catch {
      // Ignore unreadable saved data and start fresh.
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch {
      // Storage full or blocked; keep working in memory.
    }
  }, [data, loaded]);

  const current = data.current;
  const meterLeft = current?.meterEnds ? new Date(current.meterEnds).getTime() - now : null;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Buzz once when the meter hits zero, if the page is open.
  useEffect(() => {
    if (meterLeft != null && meterLeft <= 0 && meterLeft > -1500 && typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.([300, 150, 300]);
    }
  }, [meterLeft]);

  function locate(onDone: (pos: GeolocationPosition) => void) {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("This browser can't share your location. You can still save a note about where you parked.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onDone(pos);
      },
      () => {
        setLocating(false);
        setError("Couldn't get your location. Allow location for this site, or just save a note like \"Level 3, row C\".");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  function saveSpot(withLocation: boolean) {
    const make = (pos?: GeolocationPosition): Spot => ({
      id: newId(),
      lat: pos?.coords.latitude,
      lng: pos?.coords.longitude,
      accuracy: pos ? Math.round(pos.coords.accuracy) : undefined,
      note: note.trim().slice(0, 120),
      savedAt: new Date().toISOString(),
    });
    const commit = (spot: Spot) => {
      setData((d) => ({ current: spot, history: d.current ? [d.current, ...d.history].slice(0, 10) : d.history }));
      setNote("");
      setHere(null);
      setUndo(null);
    };
    if (withLocation) locate((pos) => commit(make(pos)));
    else commit(make());
  }

  function updateCurrent(patch: Partial<Spot>) {
    setData((d) => (d.current ? { ...d, current: { ...d.current, ...patch } } : d));
  }

  function setMeter(mins: number) {
    if (!current || !(mins > 0)) return;
    updateCurrent({ meterEnds: new Date(Date.now() + mins * 60000).toISOString() });
  }

  function addTime(mins: number) {
    if (!current) return;
    const from = current.meterEnds && new Date(current.meterEnds).getTime() > Date.now() ? new Date(current.meterEnds).getTime() : Date.now();
    updateCurrent({ meterEnds: new Date(from + mins * 60000).toISOString() });
  }

  function leftSpot() {
    if (!current) return;
    setUndo(current);
    setData((d) => ({ current: null, history: d.current ? [d.current, ...d.history].slice(0, 10) : d.history }));
  }

  function undoLeft() {
    if (!undo) return;
    setData((d) => ({ current: undo, history: d.history.filter((h) => h.id !== undo.id) }));
    setUndo(null);
  }

  async function share(spot: Spot) {
    const link = mapsLink(spot);
    const text = [`My car is parked here${spot.note ? ` (${spot.note})` : ""}.`, link].filter(Boolean).join(" ");
    try {
      if (navigator.share) {
        await navigator.share({ title: "Where I parked", text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Share sheet closed; nothing to do.
    }
  }

  const dist = current && here && current.lat != null && current.lng != null ? distanceMeters(here, { lat: current.lat, lng: current.lng }) : null;

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold tracking-wide text-primary uppercase">New · Free</p>
        <h1 className="font-serif text-3xl tracking-tight">Parking</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          One tap saves where you parked. Add the level or spot, set a meter timer, and get walking directions straight back to your car.
        </p>
      </header>

      {undo ? (
        <div className="flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2 text-sm" role="status">
          <span className="flex-1 truncate">Cleared your spot. It&apos;s in Recent spots below.</span>
          <button type="button" className="inline-flex items-center gap-1 font-semibold underline" onClick={undoLeft}>
            <Undo2 className="size-3.5" aria-hidden="true" /> Undo
          </button>
        </div>
      ) : null}

      {error ? <p className="rounded-2xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}

      {loaded && current ? (
        <section className="space-y-3 rounded-3xl bg-cyan px-4 py-4 text-ink">
          <div className="flex items-start gap-3">
            <Car className="size-9 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-serif text-2xl leading-tight">Your car is parked</p>
              <p className="text-sm">
                Saved {whenLabel(current.savedAt)} · {sinceLabel(current.savedAt, now)}
              </p>
              {current.lat == null ? <p className="text-sm font-semibold">No map pin, just your note.</p> : null}
              {current.accuracy != null && current.accuracy > 60 ? (
                <p className="text-xs">Location was rough (about {prettyDistance(current.accuracy)}). Your note will help.</p>
              ) : null}
            </div>
          </div>

          <Input
            value={current.note}
            maxLength={120}
            onChange={(e) => updateCurrent({ note: e.target.value })}
            placeholder="Level, row, spot number, nearby store…"
            aria-label="Parking note"
            className="h-11 rounded-2xl border-ink/20 bg-white/70 text-base"
          />

          <div className="grid grid-cols-2 gap-2">
            {mapsLink(current) ? (
              <a href={mapsLink(current)!} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-ink text-sm font-semibold text-white">
                <Navigation className="size-4" aria-hidden="true" /> Walk me back
              </a>
            ) : (
              <span className="flex h-11 items-center justify-center rounded-2xl bg-ink/20 text-sm font-semibold">No pin saved</span>
            )}
            <button
              type="button"
              disabled={current.lat == null || locating}
              onClick={() => locate((pos) => setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude }))}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-white/70 text-sm font-semibold disabled:opacity-50"
            >
              <LocateFixed className="size-4" aria-hidden="true" /> {locating ? "Finding you…" : "How far?"}
            </button>
          </div>
          {dist != null ? (
            <p className="text-sm font-semibold">
              About {prettyDistance(dist)} away, roughly a {walkMinutes(dist)} min walk.
            </p>
          ) : null}
          {appleLink(current) ? (
            <p className="text-xs">
              On iPhone?{" "}
              <a href={appleLink(current)!} target="_blank" rel="noreferrer" className="font-semibold underline">
                Open in Apple Maps
              </a>
            </p>
          ) : null}

          <div className="rounded-2xl bg-white/60 px-3 py-3">
            <p className="flex items-center gap-1.5 text-sm font-bold">
              <Clock className="size-4" aria-hidden="true" /> Meter timer
            </p>
            {meterLeft != null ? (
              <div className="mt-1">
                <p className={cn("font-serif text-4xl tabular-nums", meterLeft <= 0 ? "text-destructive" : meterLeft < 10 * 60000 ? "text-pop" : "")}>
                  {meterLeft <= 0 ? "Time's up" : countdown(meterLeft)}
                </p>
                <p className="text-xs">Runs out at {timeLabel(current.meterEnds!)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[15, 30, 60].map((m) => (
                    <button key={m} type="button" onClick={() => addTime(m)} className="h-8 rounded-full bg-ink/10 px-3 text-sm font-semibold">
                      +{m} min
                    </button>
                  ))}
                  <button type="button" onClick={() => updateCurrent({ meterEnds: undefined })} className="h-8 rounded-full px-3 text-sm font-semibold underline">
                    Clear
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/10 pt-3">
                  <label className="flex items-center gap-1.5 text-sm font-semibold">
                    <Bell className="size-4" aria-hidden="true" /> Alert me
                    <select value={warn} onChange={(e) => setWarn(Number(e.target.value))} className="h-8 rounded-xl border bg-background px-1 text-sm">
                      {[5, 10, 15, 30].map((m) => (
                        <option key={m} value={m}>
                          {m} min before
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="button" size="sm" variant="secondary" className="rounded-xl" onClick={() => downloadMeterAlert(current, warn)} disabled={meterLeft <= 0}>
                    Add to calendar
                  </Button>
                </div>
                <p className="mt-1 text-xs">Adds a one-time alert to your phone&apos;s calendar so you get warned even with LifeSaver closed.</p>
              </div>
            ) : (
              <div className="mt-2">
                <div className="grid grid-cols-3 gap-2">
                  {METER_CHOICES.map((m) => (
                    <button key={m} type="button" onClick={() => setMeter(m)} className="h-10 rounded-xl bg-ink/10 text-sm font-semibold">
                      {m < 60 ? `${m} min` : `${m / 60} hr`}
                    </button>
                  ))}
                </div>
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = Math.round(Number(customMins));
                    if (n > 0 && n <= 24 * 60) {
                      setMeter(n);
                      setCustomMins("");
                    }
                  }}
                >
                  <Input
                    inputMode="numeric"
                    placeholder="Other (minutes)"
                    value={customMins}
                    onChange={(e) => setCustomMins(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                    className="h-10 rounded-xl border-ink/20 bg-white/70"
                    aria-label="Meter minutes"
                  />
                  <Button type="submit" variant="secondary" className="h-10 rounded-xl" disabled={!customMins}>
                    Start
                  </Button>
                </form>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="rounded-xl" onClick={() => share(current)}>
              <Copy className="size-4" aria-hidden="true" /> {copied ? "Copied" : "Share spot"}
            </Button>
            <Button type="button" variant="secondary" className="rounded-xl" onClick={() => saveSpot(true)} disabled={locating}>
              <MapPin className="size-4" aria-hidden="true" /> Re-pin here
            </Button>
            <Button type="button" className="ml-auto rounded-xl bg-ink text-white" onClick={leftSpot}>
              I got my car
            </Button>
          </div>
        </section>
      ) : null}

      {loaded && !current ? (
        <section className="space-y-3 rounded-3xl border bg-card px-4 py-4 shadow-sm">
          <h2 className="font-serif text-2xl leading-tight">Just parked?</h2>
          <Input
            value={note}
            maxLength={120}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional: level, row, spot, nearby store…"
            aria-label="Parking note"
            className="h-11 rounded-2xl text-base"
          />
          <div className="flex flex-wrap gap-2">
            {QUICK_NOTES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setNote((n) => (n.includes(q) ? n : (n ? n + ", " : "") + q).slice(0, 120))}
                className="h-8 rounded-full bg-secondary px-3 text-sm font-semibold"
              >
                {q}
              </button>
            ))}
          </div>
          <Button type="button" className="h-12 w-full rounded-2xl text-base" onClick={() => saveSpot(true)} disabled={locating}>
            <MapPin className="size-5" aria-hidden="true" /> {locating ? "Getting your location…" : "Save my parking spot"}
          </Button>
          <button type="button" onClick={() => saveSpot(false)} disabled={!note.trim()} className="w-full text-center text-sm font-semibold underline disabled:opacity-40">
            Save the note only (no location)
          </button>
        </section>
      ) : null}

      {loaded && data.history.length > 0 ? (
        <section>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Recent spots</h2>
            <button type="button" className="text-xs font-semibold text-muted-foreground underline" onClick={() => setData((d) => ({ ...d, history: [] }))}>
              Clear all
            </button>
          </div>
          <ul className="mt-2 space-y-2">
            {data.history.map((h) => (
              <li key={h.id} className="flex items-center gap-3 rounded-2xl border bg-card px-3 py-2">
                <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{h.note || (h.lat != null ? "Pinned spot" : "Note")}</p>
                  <p className="text-xs text-muted-foreground">{whenLabel(h.savedAt)}</p>
                </div>
                {mapsLink(h) ? (
                  <a href={mapsLink(h)!} target="_blank" rel="noreferrer" className="text-sm font-semibold text-primary underline">
                    Map
                  </a>
                ) : null}
                <button
                  type="button"
                  aria-label="Delete this spot"
                  className="rounded-full p-1 text-muted-foreground"
                  onClick={() => setData((d) => ({ ...d, history: d.history.filter((x) => x.id !== h.id) }))}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="rounded-2xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
        Tip: save your spot before you walk away, and add the level in garages since GPS can&apos;t tell floors apart. Your spots are saved only on
        this phone, in this browser. LifeSaver never sees or shares your location, and the meter timer doesn&apos;t pay for parking.
      </p>
    </div>
  );
}
