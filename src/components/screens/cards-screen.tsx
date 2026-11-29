"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Copy, CreditCard, Pencil, Plus, Search, Star, Trash2, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { encode, FORMAT_LABEL, fromDetectorFormat, resolveFormat, type BarcodeFormat } from "@/lib/barcode";

const STORE_KEY = "lifesaver.cards.v1";
const MAX_CARDS = 200;

type CardColor = "pop" | "sun" | "gold" | "lime" | "mint" | "cyan" | "ink";

type StoreCard = {
  id: string;
  store: string;
  number: string;
  format: BarcodeFormat;
  color: CardColor;
  note: string;
  favorite: boolean;
  uses: number;
  lastUsed: number;
  created: number;
};

const COLORS: { id: CardColor; label: string; tile: string }[] = [
  { id: "pop", label: "Pink", tile: "bg-pop text-white" },
  { id: "sun", label: "Orange", tile: "bg-sun text-ink" },
  { id: "gold", label: "Yellow", tile: "bg-gold text-ink" },
  { id: "lime", label: "Green", tile: "bg-lime text-ink" },
  { id: "mint", label: "Mint", tile: "bg-mint text-ink" },
  { id: "cyan", label: "Blue", tile: "bg-cyan text-ink" },
  { id: "ink", label: "Dark", tile: "bg-ink text-white" },
];

const FORMATS: BarcodeFormat[] = ["auto", "code128", "upca", "ean13", "none"];

// Name suggestions only. LifeSaver isn't affiliated with these stores.
const STORE_SUGGESTIONS = [
  "Kroger", "Walmart", "Target Circle", "Hy-Vee", "Price Chopper", "Dillons", "Aldi", "Costco", "Sam's Club", "CVS ExtraCare",
  "Walgreens myWalgreens", "Casey's Rewards", "QuikTrip", "Dollar General", "Family Dollar", "Ulta Beauty", "Sephora", "Petco", "PetSmart",
  "Lowe's", "The Home Depot", "Menards", "Tractor Supply", "Barnes & Noble", "AutoZone", "O'Reilly", "Library card", "Gym",
];

function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function tileClass(c: CardColor) {
  return COLORS.find((x) => x.id === c)?.tile ?? "bg-pop text-white";
}

function cleanNumber(raw: string) {
  return raw.replace(/[\r\n\t]+/g, "").trim().slice(0, 48);
}

function grouped(number: string) {
  return /^\d{8,}$/.test(number) ? number.replace(/(\d{4})(?=\d)/g, "$1 ") : number;
}

function lastFour(number: string) {
  const n = number.replace(/\s+/g, "");
  return n.length > 4 ? `•••• ${n.slice(-4)}` : n;
}

function Barcode({ modules, label }: { modules: string; label: string }) {
  const quiet = 10;
  const width = modules.length + quiet * 2;
  const rects: { x: number; w: number }[] = [];
  for (let i = 0; i < modules.length; ) {
    if (modules[i] === "1") {
      let j = i;
      while (j < modules.length && modules[j] === "1") j++;
      rects.push({ x: i + quiet, w: j - i });
      i = j;
    } else i++;
  }
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} 60`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="h-32 w-full bg-white"
    >
      {rects.map((r) => (
        <rect key={r.x} x={r.x} y={0} width={r.w} height={60} fill="#000" />
      ))}
    </svg>
  );
}

type DetectedBarcode = { rawValue: string; format: string };
type DetectorCtor = new (opts?: { formats?: string[] }) => { detect: (src: ImageBitmapSource) => Promise<DetectedBarcode[]> };

function getDetector(): DetectorCtor | null {
  if (typeof window === "undefined") return null;
  const d = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  return typeof d === "function" ? d : null;
}

type WakeLockSentinelLike = { release: () => Promise<void> };

function ShowCard({ card, onClose, onEdit }: { card: StoreCard; onClose: () => void; onEdit: () => void }) {
  const [status, setStatus] = useState("");
  const fmt = resolveFormat(card.format, card.number);
  const modules = encode(fmt, card.number);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus();
    let lock: WakeLockSentinelLike | null = null;
    let cancelled = false;
    const nav = navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> } };
    nav.wakeLock
      ?.request("screen")
      .then((l) => {
        if (cancelled) l.release().catch(() => {});
        else lock = l;
      })
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      lock?.release().catch(() => {});
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(card.number);
      setStatus("Copied");
    } catch {
      setStatus("Couldn't copy");
    }
    setTimeout(() => setStatus(""), 1500);
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={`${card.store} card`} className="fixed inset-0 z-50 overflow-y-auto bg-white text-ink">
      <div className="mx-auto flex min-h-full max-w-md flex-col px-4 py-5">
        <div className="flex items-center gap-2">
          <p className={cn("flex-1 truncate rounded-full px-3 py-1 font-serif text-2xl", tileClass(card.color))}>{card.store}</p>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close card" className="rounded-full bg-secondary p-2">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-8 flex flex-1 flex-col items-center justify-center gap-4">
          {modules ? (
            <div className="w-full rounded-2xl border bg-white px-2 py-4">
              <Barcode modules={modules} label={`${FORMAT_LABEL[fmt]} barcode for ${card.number}`} />
            </div>
          ) : (
            <p className="rounded-2xl bg-secondary px-4 py-3 text-center text-sm">
              No barcode for this card. Read the number to the cashier or type it on the keypad.
            </p>
          )}
          <p className="text-center font-mono text-3xl font-bold tracking-wider break-all">{grouped(card.number)}</p>
          {card.note ? <p className="text-center text-sm text-muted-foreground">{card.note}</p> : null}
          <p className="text-center text-xs text-muted-foreground">
            Turn your screen brightness up and hold the phone flat under the scanner.
            {modules ? ` ${FORMAT_LABEL[fmt]}.` : ""}
          </p>
        </div>

        <div className="mt-6 flex gap-2">
          <Button type="button" variant="secondary" className="h-11 flex-1 rounded-full" onClick={copy}>
            <Copy className="size-4" aria-hidden="true" /> {status || "Copy number"}
          </Button>
          <Button type="button" variant="secondary" className="h-11 flex-1 rounded-full" onClick={onEdit}>
            <Pencil className="size-4" aria-hidden="true" /> Edit
          </Button>
        </div>
      </div>
    </div>
  );
}

export function CardsScreen() {
  const [cards, setCards] = useState<StoreCard[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [showing, setShowing] = useState<string | null>(null);
  const [lastDeleted, setLastDeleted] = useState<StoreCard | null>(null);
  const [canScan, setCanScan] = useState(false);

  // Editor: null = closed, "" = new card.
  const [editing, setEditing] = useState<string | null>(null);
  const [store, setStore] = useState("");
  const [number, setNumber] = useState("");
  const [format, setFormat] = useState<BarcodeFormat>("auto");
  const [color, setColor] = useState<CardColor>("pop");
  const [note, setNote] = useState("");
  const [scanMsg, setScanMsg] = useState("");
  const editorRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const parsed = raw ? (JSON.parse(raw) as StoreCard[]) : null;
      if (Array.isArray(parsed)) setCards(parsed.filter((c) => c && typeof c.number === "string"));
    } catch {
      // Start fresh if storage is unavailable or corrupted.
    }
    setCanScan(getDetector() !== null);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(cards));
    } catch {
      // Storage full or blocked; still works for this visit.
    }
  }, [cards, loaded]);

  const sorted = useMemo(
    () =>
      [...cards].sort(
        (a, b) => Number(b.favorite) - Number(a.favorite) || b.uses - a.uses || a.store.localeCompare(b.store),
      ),
    [cards],
  );
  const q = query.trim().toLowerCase();
  const shown = q ? sorted.filter((c) => `${c.store} ${c.note} ${c.number}`.toLowerCase().includes(q)) : sorted;
  const showingCard = showing ? cards.find((c) => c.id === showing) ?? null : null;
  const editingCard = editing ? cards.find((c) => c.id === editing) ?? null : null;

  const cleaned = cleanNumber(number);
  const previewFmt = resolveFormat(format, cleaned);
  const previewModules = cleaned ? encode(previewFmt, cleaned) : "";
  const formatProblem =
    cleaned && format !== "auto" && format !== "none" && !previewModules
      ? format === "upca"
        ? "UPC-A needs 12 digits with a correct last digit."
        : format === "ean13"
          ? "EAN-13 needs 13 digits with a correct last digit."
          : "Code 128 takes letters, numbers and common symbols only."
      : "";

  function openEditor(c: StoreCard | null) {
    setShowing(null);
    setEditing(c ? c.id : "");
    setStore(c?.store ?? "");
    setNumber(c?.number ?? "");
    setFormat(c?.format ?? "auto");
    setColor(c?.color ?? COLORS[cards.length % COLORS.length].id);
    setNote(c?.note ?? "");
    setScanMsg("");
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  function closeEditor() {
    setEditing(null);
    setScanMsg("");
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const s = store.trim().slice(0, 40);
    if (!s || !cleaned || formatProblem) return;
    if (editingCard) {
      setCards((list) =>
        list.map((c) => (c.id === editingCard.id ? { ...c, store: s, number: cleaned, format, color, note: note.trim().slice(0, 120) } : c)),
      );
    } else {
      if (cards.length >= MAX_CARDS) return;
      const card: StoreCard = {
        id: newId(),
        store: s,
        number: cleaned,
        format,
        color,
        note: note.trim().slice(0, 120),
        favorite: false,
        uses: 0,
        lastUsed: 0,
        created: Date.now(),
      };
      setCards((list) => [card, ...list]);
    }
    closeEditor();
  }

  function show(c: StoreCard) {
    setCards((list) => list.map((x) => (x.id === c.id ? { ...x, uses: x.uses + 1, lastUsed: Date.now() } : x)));
    setShowing(c.id);
  }

  function toggleFavorite(id: string) {
    setCards((list) => list.map((c) => (c.id === id ? { ...c, favorite: !c.favorite } : c)));
  }

  function remove(c: StoreCard) {
    setCards((list) => list.filter((x) => x.id !== c.id));
    setLastDeleted(c);
    if (editing === c.id) closeEditor();
  }

  async function scanPhoto(file: File | undefined) {
    const Detector = getDetector();
    if (!file || !Detector) return;
    setScanMsg("Reading the barcode…");
    try {
      const bitmap = await createImageBitmap(file);
      const found = await new Detector().detect(bitmap);
      const hit = found.find((f) => f.rawValue && f.rawValue.trim());
      if (!hit) {
        setScanMsg("Couldn't find a barcode. Try a closer, sharper photo, or type the number.");
        return;
      }
      const value = cleanNumber(hit.rawValue);
      setNumber(value);
      setFormat(fromDetectorFormat(hit.format, value));
      setScanMsg(
        hit.format === "qr_code"
          ? "Got the number from a QR code. LifeSaver shows it as a number (QR display isn't supported yet)."
          : "Got it. Check the number matches the card.",
      );
    } catch {
      setScanMsg("Couldn't read that photo. Type the number instead.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const editor =
    editing !== null ? (
      <form ref={editorRef} onSubmit={save} className="scroll-mt-4 space-y-3 rounded-3xl border bg-card px-4 py-4 shadow-sm">
        <div className="flex items-center gap-2">
          <p className="flex-1 font-serif text-2xl">{editingCard ? "Edit card" : "Add a card"}</p>
          <button type="button" onClick={closeEditor} aria-label="Close without saving" className="p-1 text-muted-foreground">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <label className="block text-xs font-semibold">
          Store or program
          <Input
            placeholder="Like Kroger or Casey's Rewards"
            value={store}
            maxLength={40}
            list="cards-stores"
            autoFocus={!editingCard}
            onChange={(e) => setStore(e.target.value)}
            className="mt-1 h-11 rounded-2xl text-base"
          />
          <datalist id="cards-stores">
            {STORE_SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label className="block text-xs font-semibold">
          Card number
          <Input
            placeholder="Type the number under the barcode"
            value={number}
            maxLength={48}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => setNumber(e.target.value)}
            className="mt-1 h-11 rounded-2xl font-mono text-base"
          />
        </label>
        {canScan ? (
          <div className="space-y-1">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              aria-label="Photo of the card's barcode"
              onChange={(e) => scanPhoto(e.target.files?.[0])}
            />
            <Button type="button" variant="secondary" className="h-10 rounded-full" onClick={() => fileRef.current?.click()}>
              <Camera className="size-4" aria-hidden="true" /> Scan from a photo
            </Button>
            {scanMsg ? (
              <p className="text-xs text-muted-foreground" role="status">
                {scanMsg}
              </p>
            ) : null}
          </div>
        ) : null}
        <div>
          <p className="text-xs font-semibold">Barcode type</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {FORMATS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={format === f}
                onClick={() => setFormat(f)}
                className={cn("h-8 rounded-full px-3 text-sm font-semibold", format === f ? "bg-primary text-primary-foreground" : "bg-secondary")}
              >
                {FORMAT_LABEL[f]}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Auto works for most cards. If the checkout scanner won&apos;t read it, try Code 128.
          </p>
        </div>
        {cleaned ? (
          formatProblem ? (
            <p className="rounded-2xl bg-sun/40 px-3 py-2 text-sm">{formatProblem}</p>
          ) : previewModules ? (
            <div className="rounded-2xl border bg-white px-2 py-2">
              <Barcode modules={previewModules} label={`Preview: ${FORMAT_LABEL[previewFmt]} barcode`} />
              <p className="mt-1 text-center font-mono text-sm text-ink">
                {grouped(cleaned)} · {FORMAT_LABEL[previewFmt]}
              </p>
            </div>
          ) : (
            <p className="rounded-2xl bg-secondary px-3 py-2 text-sm">This card will show the number only, no barcode.</p>
          )
        ) : null}
        <div>
          <p className="text-xs font-semibold">Color</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={c.label}
                aria-pressed={color === c.id}
                onClick={() => setColor(c.id)}
                className={cn("flex size-9 items-center justify-center rounded-full border-2", c.tile, color === c.id ? "border-ink ring-2 ring-ink/30" : "border-ink/15")}
              >
                {color === c.id ? <Check className="size-4" aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
        </div>
        <label className="block text-xs font-semibold">
          Note <span className="font-normal text-muted-foreground">(optional, like “or use phone number at checkout”)</span>
          <Input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} className="mt-1 h-11 rounded-2xl text-base" />
        </label>
        <div className="flex gap-2">
          <Button type="submit" className="h-11 rounded-full px-5" disabled={!loaded || !store.trim() || !cleaned || Boolean(formatProblem)}>
            <Check className="size-4" aria-hidden="true" /> Save
          </Button>
          <Button type="button" variant="ghost" className="h-11 rounded-full" onClick={closeEditor}>
            Cancel
          </Button>
          {editingCard ? (
            <Button type="button" variant="ghost" className="ml-auto h-11 rounded-full text-destructive" onClick={() => remove(editingCard)}>
              <Trash2 className="size-4" aria-hidden="true" /> Delete
            </Button>
          ) : null}
        </div>
      </form>
    ) : null;

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold tracking-wide text-primary uppercase">New · Free</p>
        <h1 className="font-serif text-3xl tracking-tight">Store cards</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every rewards and loyalty card in your pocket without the keychain. Add the number once, then tap a card at checkout to show a big
          barcode the scanner can read.
        </p>
      </header>

      {lastDeleted ? (
        <div className="flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2 text-sm" role="status">
          <span className="flex-1 truncate">Deleted {lastDeleted.store}.</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 font-semibold underline"
            onClick={() => {
              setCards((list) => (list.some((c) => c.id === lastDeleted.id) ? list : [lastDeleted, ...list]));
              setLastDeleted(null);
            }}
          >
            <Undo2 className="size-3.5" aria-hidden="true" /> Undo
          </button>
        </div>
      ) : null}

      {editor}

      {loaded && editing === null ? (
        <section className="flex items-center gap-3 rounded-3xl bg-pop px-4 py-4 text-white">
          <CreditCard className="size-8 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-serif text-2xl leading-tight">
              {cards.length === 0 ? "No cards yet" : `${cards.length} card${cards.length === 1 ? "" : "s"}`}
            </p>
            <p className="text-sm text-white/90">
              {cards.length === 0 ? "Grocery, gas, pharmacy, pet store, library, gym." : "Starred and most-used cards stay on top."}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="h-10 rounded-full px-4"
            onClick={() => openEditor(null)}
            disabled={cards.length >= MAX_CARDS}
          >
            <Plus className="size-4" aria-hidden="true" /> Add
          </Button>
        </section>
      ) : null}

      {cards.length > 4 ? (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            placeholder="Search cards"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-11 rounded-full pl-9 text-base"
            aria-label="Search cards"
          />
        </div>
      ) : null}

      {shown.length ? (
        <ul className="grid grid-cols-2 gap-2">
          {shown.map((c) => (
            <li key={c.id} className={cn("relative rounded-3xl shadow-[3px_3px_0_#2a1038]", tileClass(c.color))}>
              <button type="button" onClick={() => show(c)} className="block w-full px-3 pt-3 pb-4 text-left" aria-label={`Show ${c.store} card`}>
                <span className="block pr-7 font-serif text-xl leading-tight break-words">{c.store}</span>
                <span className="mt-2 block font-mono text-xs opacity-80">{lastFour(c.number)}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleFavorite(c.id)}
                aria-pressed={c.favorite}
                aria-label={c.favorite ? `Unstar ${c.store}` : `Star ${c.store}`}
                className="absolute top-2 right-2 p-1"
              >
                <Star className={cn("size-4", c.favorite && "fill-current")} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {cards.length > 0 && shown.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">No cards match “{query.trim()}”.</p>
      ) : null}

      {cards.length > 0 ? (
        <p className="px-1 text-xs text-muted-foreground">Tap a card to show its barcode. Edit or delete from inside the card.</p>
      ) : null}

      <p className="rounded-2xl bg-muted px-3 py-2 text-xs leading-5 text-muted-foreground">
        Your cards are saved only on this phone, in this browser. They aren&apos;t uploaded or synced, so clearing your browser data erases
        them. For rewards and loyalty numbers only: don&apos;t add credit cards, gift card PINs, or passwords. Store names are just suggestions;
        LifeSaver isn&apos;t affiliated with any store, and some stores only accept their own app.
      </p>

      {showingCard ? (
        <ShowCard card={showingCard} onClose={() => setShowing(null)} onEdit={() => openEditor(showingCard)} />
      ) : null}
    </div>
  );
}
