"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { datesOverlap, targetPlatforms } from "../lib/domain";

type Booking = {
  id: string; guestName: string; platform: string; room: string; checkinDate: string; checkoutDate: string;
  status: "Active" | "Cancelled" | "Replaced"; createdAt: string; updatedAt: string; replacedById?: string | null;
};
type Actionable = {
  id: string; bookingId: string; platform: string; actionType: "Block" | "Unblock" | "Update";
  note: string; status: "Pending" | "Complete" | "Superseded"; createdAt: string; completedAt?: string | null;
};
type HistoryItem = { id: string; bookingId: string; eventType: string; summary: string; createdAt: string };
type DataSet = { bookings: Booking[]; actionables: Actionable[]; history: HistoryItem[] };
type BookingDraft = { guestName: string; platform: string; room: string; checkinDate: string; checkoutDate: string };
type ApiBody = {
  error?: string;
  conflicts?: Booking[];
  booking?: Booking;
  actionables?: Actionable[];
  actionable?: Pick<Actionable, "id" | "status" | "completedAt">;
  history?: HistoryItem;
};

const ROOMS = ["101", "201", "301", "401", "402", "403"];
const PLATFORMS = ["Airbnb", "MMT", "Booking.com", "Manual"];
const TABS = ["Calendar", "Bookings", "Actionables", "History"] as const;
const PLATFORM_CLASS: Record<string, string> = { Airbnb: "airbnb", MMT: "mmt", "Booking.com": "booking", Manual: "manual" };

function todayIso() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function dateAdd(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  if (!iso || Number.isNaN(date.getTime())) return "";
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function monthAdd(iso: string, months: number) {
  const date = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`); date.setUTCMonth(date.getUTCMonth() + months); return date.toISOString().slice(0, 10);
}
function formatDate(iso: string, withYear = true) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}
function formatTime(iso: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));
}
function bookingName(item: Booking) {
  return `${item.guestName}_${item.platform}_R_${item.room}_${formatDate(item.checkinDate)} to ${formatDate(item.checkoutDate)}`;
}
function isOccupied(item: Booking, date: string) { return item.status === "Active" && item.checkinDate <= date && date < item.checkoutDate; }
function nights(item: Booking | BookingDraft) { return Math.round((Date.parse(item.checkoutDate) - Date.parse(item.checkinDate)) / 86400000); }
function isOverdue(item: Actionable, now = Date.now()) { return item.status === "Pending" && now - Date.parse(item.createdAt) > 30 * 60 * 1000; }
function defaultDraft(): BookingDraft { const start = todayIso(); return { guestName: "", platform: "Airbnb", room: "101", checkinDate: start, checkoutDate: dateAdd(start, 1) }; }

export default function BookingManager() {
  const [auth, setAuth] = useState<"checking" | "in" | "out">("checking");
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [data, setData] = useState<DataSet>({ bookings: [], actionables: [], history: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<(typeof TABS)[number]>("Calendar");
  const [calendarMode, setCalendarMode] = useState<"Month" | "Week" | "Day">("Month");
  const [anchor, setAnchor] = useState(todayIso());
  const [roomFilter, setRoomFilter] = useState("All rooms");
  const [platformFilter, setPlatformFilter] = useState("All platforms");
  const [statusFilter, setStatusFilter] = useState("Active");
  const [bookingSort, setBookingSort] = useState("Check-in date");
  const [modal, setModal] = useState<"none" | "booking" | "conflict" | "cancel" | "delete">("none");
  const [draft, setDraft] = useState<BookingDraft>(defaultDraft());
  const [editing, setEditing] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [conflicts, setConflicts] = useState<Booking[]>([]);
  const [saving, setSaving] = useState(false);
  const actionRequests = useRef(new Set<string>());
  const [savingActionIds, setSavingActionIds] = useState<Set<string>>(new Set());
  const [clock, setClock] = useState(() => Date.now());

  const loadData = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/bookings", { cache: "no-store" });
      if (response.status === 401) { setAuth("out"); setLoading(false); return; }
      const text = await response.text();
      const body = text ? JSON.parse(text) : {};
      if (!response.ok) setError(body.error ?? "Could not load bookings"); else setData(body);
    } catch {
      setError("Could not load the booking database. Please refresh once.");
    }
    if (showLoading) setLoading(false);
  }, []);

  useEffect(() => {
    fetch("/api/session", { cache: "no-store" }).then((r) => r.json()).then((body) => {
      setAuth(body.authenticated ? "in" : "out");
      if (body.authenticated) loadData(); else setLoading(false);
    }).catch(() => { setAuth("out"); setLoading(false); });
  }, [loadData]);

  useEffect(() => {
    if (modal === "none") return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) setModal("none");
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [modal, saving]);

  useEffect(() => {
    if (auth !== "in") return;
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [auth]);

  async function responseBody(response: Response) {
    const text = await response.text();
    if (!text) return {} as ApiBody;
    try { return JSON.parse(text) as ApiBody; }
    catch { return {} as ApiBody; }
  }

  async function login(event: FormEvent) {
    event.preventDefault(); setPinError(""); setLoginBusy(true);
    try {
      const response = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) });
      const body = await responseBody(response);
      if (!response.ok) {
        setPinError(response.status === 429 ? (body.error ?? "Too many attempts. Try again later.") : "That PIN is incorrect. Please try again.");
        setPin("");
        return;
      }
      setAuth("in"); setPin(""); await loadData();
    } catch {
      setPinError("Could not connect. Check your internet and try again.");
    } finally {
      setLoginBusy(false);
    }
  }
  async function logout() {
    setError("");
    try {
      const response = await fetch("/api/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      setAuth("out"); setData({ bookings: [], actionables: [], history: [] });
    } catch {
      setError("Could not log out. Check your internet and try again.");
    }
  }

  const active = useMemo(() => data.bookings.filter((item) => item.status === "Active"), [data.bookings]);
  const pending = useMemo(() => data.actionables.filter((item) => item.status === "Pending"), [data.actionables]);
  const overdue = useMemo(() => pending.filter((item) => isOverdue(item, clock)), [pending, clock]);
  const today = todayIso();
  const occupiedToday = active.filter((item) => isOccupied(item, today));
  const futureCheckins = active.filter((item) => item.checkinDate >= today).sort((a, b) => a.checkinDate.localeCompare(b.checkinDate));
  const futureCheckouts = active.filter((item) => item.checkoutDate >= today).sort((a, b) => a.checkoutDate.localeCompare(b.checkoutDate));
  const upcomingCheckins = futureCheckins.slice(0, 4);
  const upcomingCheckouts = futureCheckouts.slice(0, 4);

  function openNew() { setEditing(null); setDraft(defaultDraft()); setConflicts([]); setModal("booking"); }
  function openEdit(item: Booking) { if (item.id.startsWith("pending-")) return; setEditing(item); setDraft({ guestName: item.guestName, platform: item.platform, room: item.room, checkinDate: item.checkinDate, checkoutDate: item.checkoutDate }); setConflicts([]); setModal("booking"); }
  function openCancel(item: Booking) { if (item.id.startsWith("pending-")) return; setCancelTarget(item); setModal("cancel"); }

  async function saveBooking(forceReplace = false) {
    if (!editing && !forceReplace) {
      const localConflicts = data.bookings.filter((item) => item.status === "Active" && item.room === draft.room && datesOverlap(item.checkinDate, item.checkoutDate, draft.checkinDate, draft.checkoutDate));
      if (localConflicts.length) { setConflicts(localConflicts); setModal("conflict"); return; }
    }

    setSaving(true); setError("");
    let optimisticId = "";
    if (!editing && !forceReplace) {
      optimisticId = `pending-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const optimisticBooking: Booking = { id: optimisticId, guestName: draft.guestName.trim(), platform: draft.platform, room: draft.room, checkinDate: draft.checkinDate, checkoutDate: draft.checkoutDate, status: "Active", createdAt: now, updatedAt: now };
      const optimisticActionables: Actionable[] = targetPlatforms(draft.platform).map((platform) => ({ id: `pending-${crypto.randomUUID()}`, bookingId: optimisticId, platform, actionType: "Block", note: "", status: "Pending", createdAt: now }));
      setData((current) => ({ ...current, bookings: [...current.bookings, optimisticBooking], actionables: [...optimisticActionables, ...current.actionables] }));
      setModal("none");
    }

    const removeOptimistic = () => {
      if (!optimisticId) return;
      setData((current) => ({ ...current, bookings: current.bookings.filter((item) => item.id !== optimisticId), actionables: current.actionables.filter((item) => item.bookingId !== optimisticId) }));
    };

    try {
      const response = await fetch(editing ? `/api/bookings/${editing.id}` : "/api/bookings", {
        method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { ...draft, action: "edit", forceReplace } : { ...draft, forceReplace }),
      });
      const body = await responseBody(response);
      if (response.status === 401) { removeOptimistic(); setAuth("out"); setModal("none"); return; }
      if (response.status === 409) { removeOptimistic(); setConflicts(body.conflicts ?? []); setModal("conflict"); return; }
      if (!response.ok) { removeOptimistic(); setError(body.error ?? "Could not save booking"); setModal("booking"); return; }

      if (optimisticId && body.booking && body.actionables) {
        setData((current) => ({
          bookings: current.bookings.map((item) => item.id === optimisticId ? body.booking! : item),
          actionables: [...body.actionables!, ...current.actionables.filter((item) => item.bookingId !== optimisticId)],
          history: body.history ? [body.history, ...current.history.filter((item) => item.id !== body.history?.id)] : current.history,
        }));
      } else {
        removeOptimistic(); setModal("none"); await loadData(false);
      }
    } catch {
      removeOptimistic();
      setError("Could not save the booking. Check your internet and try again.");
      setModal("booking");
    } finally {
      setSaving(false);
    }
  }
  async function cancelBooking() {
    if (!cancelTarget) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/bookings/${cancelTarget.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
      const body = await responseBody(response);
      if (response.status === 401) { setAuth("out"); setModal("none"); return; }
      if (!response.ok) { setError(body.error ?? "Could not cancel booking"); return; }
      setModal("none"); setCancelTarget(null); await loadData(false);
    } catch {
      setError("Could not cancel the booking. Check your internet and try again.");
    } finally { setSaving(false); }
  }
  async function deleteBooking() {
    if (!editing) return;
    const deletedBooking = editing;
    const deletedActionables = data.actionables.filter((item) => item.bookingId === deletedBooking.id);
    setSaving(true); setError("");
    setModal("none"); setEditing(null);
    setData((current) => ({ ...current, bookings: current.bookings.filter((item) => item.id !== deletedBooking.id), actionables: current.actionables.filter((item) => item.bookingId !== deletedBooking.id) }));
    try {
      const response = await fetch(`/api/bookings/${deletedBooking.id}`, { method: "DELETE" });
      const body = await responseBody(response);
      if (response.status === 401) { setAuth("out"); setModal("none"); return; }
      if (!response.ok) throw new Error(body.error ?? "Could not delete booking");
      if (body.history) setData((current) => ({ ...current, history: [body.history!, ...current.history.filter((item) => item.id !== body.history?.id)] }));
    } catch {
      setData((current) => ({
        ...current,
        bookings: current.bookings.some((item) => item.id === deletedBooking.id) ? current.bookings : [...current.bookings, deletedBooking],
        actionables: [...deletedActionables.filter((item) => !current.actionables.some((currentItem) => currentItem.id === item.id)), ...current.actionables],
      }));
      setEditing(deletedBooking);
      setDraft({ guestName: deletedBooking.guestName, platform: deletedBooking.platform, room: deletedBooking.room, checkinDate: deletedBooking.checkinDate, checkoutDate: deletedBooking.checkoutDate });
      setError("Could not delete the booking. Check your internet and try again.");
      setModal("booking");
    } finally { setSaving(false); }
  }
  async function toggleAction(item: Actionable) {
    if (actionRequests.current.has(item.id)) return;
    const nextStatus: Actionable["status"] = item.status === "Complete" ? "Pending" : "Complete";
    const nextCompletedAt = nextStatus === "Complete" ? new Date().toISOString() : null;
    actionRequests.current.add(item.id);
    setSavingActionIds((current) => new Set(current).add(item.id));
    setError("");
    setData((current) => ({
      ...current,
      actionables: current.actionables.map((entry) => entry.id === item.id ? { ...entry, status: nextStatus, completedAt: nextCompletedAt } : entry),
    }));
    try {
      const response = await fetch(`/api/actionables/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ complete: nextStatus === "Complete" }) });
      const body = await responseBody(response);
      if (response.status === 401) { setAuth("out"); return; }
      if (!response.ok) throw new Error(body.error ?? "Could not update the actionable");
      setData((current) => ({
        ...current,
        actionables: current.actionables.map((entry) => entry.id === item.id && body.actionable ? { ...entry, ...body.actionable } : entry),
        history: body.history ? [body.history, ...current.history.filter((entry) => entry.id !== body.history?.id)] : current.history,
      }));
    } catch (reason) {
      setData((current) => ({
        ...current,
        actionables: current.actionables.map((entry) => entry.id === item.id ? { ...entry, status: item.status, completedAt: item.completedAt } : entry),
      }));
      setError(reason instanceof Error && reason.message !== "Failed to fetch" ? reason.message : "Could not update the actionable. Check your internet and try again.");
    } finally {
      actionRequests.current.delete(item.id);
      setSavingActionIds((current) => { const next = new Set(current); next.delete(item.id); return next; });
    }
  }

  if (auth === "checking") return <div className="splash"><div className="brand-mark">AH</div><p>Opening Anjali&apos;s Homestay…</p></div>;
  if (auth === "out") return (
    <main className="login-page">
      <section className="login-card">
        <div className="brand-mark large">AH</div>
        <p className="eyebrow">Family booking manager</p>
        <h1>Anjali&apos;s Homestay</h1>
        <p className="login-copy">One calendar for all six rooms. Enter the shared family PIN to continue.</p>
        <form onSubmit={login}>
          <label htmlFor="pin">6-digit PIN</label>
          <input id="pin" name="pin" type="password" className="pin-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="******" autoComplete="current-password" enterKeyHint="done" aria-invalid={Boolean(pinError)} aria-describedby={pinError ? "pin-error" : undefined} autoFocus required />
          {pinError && <p id="pin-error" className="field-error" role="alert">{pinError}</p>}
          <button className="primary full" type="submit" disabled={pin.length !== 6 || loginBusy}>{loginBusy ? "Checking…" : "Open calendar"}</button>
        </form>
        <p className="secure-note">Private family access • Session stays signed in for 30 days</p>
      </section>
    </main>
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="property">
          <div className="brand-mark">AH</div>
          <div><h1>Anjali&apos;s Homestay</h1><p>6 rooms · Check-in 10:00 AM · Checkout 9:00 AM</p></div>
        </div>
        <div className="header-actions"><button type="button" className="quiet header-logout" onClick={logout} aria-label="Log out"><span className="desktop-only">Log out</span><span className="mobile-only" aria-hidden="true">↪</span></button><button type="button" className="primary new-booking" onClick={openNew}><span aria-hidden="true">＋</span><span className="new-booking-text">New booking</span><span className="new-booking-short">New</span></button></div>
      </header>

      <nav className="tabs" aria-label="Main sections">
        {TABS.map((item) => <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{item}{item === "Actionables" && pending.length > 0 && <span className={`count ${overdue.length ? "danger" : ""}`}>{pending.length}</span>}</button>)}
      </nav>

      <main className="main-content">
        {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError("")}>Dismiss</button></div>}
        {tab === "Calendar" && <>
          <section className="summary-grid">
            <SummaryCard label="Occupied today" value={`${occupiedToday.length}/6`} sub={`${6 - occupiedToday.length} rooms free`} tone="green" />
            <SummaryCard label="Upcoming check-ins" value={String(futureCheckins.length)} sub={upcomingCheckins[0] ? `${formatDate(upcomingCheckins[0].checkinDate, false)} · Room ${upcomingCheckins[0].room}` : "None scheduled"} />
            <SummaryCard label="Upcoming check-outs" value={String(futureCheckouts.length)} sub={upcomingCheckouts[0] ? `${formatDate(upcomingCheckouts[0].checkoutDate, false)} · Room ${upcomingCheckouts[0].room}` : "None scheduled"} />
            <SummaryCard label="Action needed" value={String(pending.length)} sub={overdue.length ? `${overdue.length} overdue by 30+ min` : "Nothing overdue"} tone={overdue.length ? "red" : "amber"} onClick={() => setTab("Actionables")} />
          </section>
          {loading ? <div className="loading-card">Loading calendar…</div> : <CalendarPanel bookings={active} mode={calendarMode} setMode={setCalendarMode} anchor={anchor} setAnchor={setAnchor} roomFilter={roomFilter} setRoomFilter={setRoomFilter} onBooking={openEdit} />}
          <section className="split-panels">
            <Upcoming title="Next check-ins" items={upcomingCheckins} dateKey="checkinDate" />
            <Upcoming title="Next check-outs" items={upcomingCheckouts} dateKey="checkoutDate" />
          </section>
        </>}
        {tab === "Bookings" && <BookingsPanel bookings={data.bookings} actionables={data.actionables} roomFilter={roomFilter} setRoomFilter={setRoomFilter} platformFilter={platformFilter} setPlatformFilter={setPlatformFilter} statusFilter={statusFilter} setStatusFilter={setStatusFilter} sort={bookingSort} setSort={setBookingSort} onEdit={openEdit} onCancel={openCancel} />}
        {tab === "Actionables" && <ActionablesPanel items={data.actionables} bookings={data.bookings} savingIds={savingActionIds} now={clock} onToggle={toggleAction} />}
        {tab === "History" && <HistoryPanel items={data.history} />}
      </main>

      {modal !== "none" && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setModal("none"); }}>
        {modal === "booking" && <BookingModal draft={draft} setDraft={setDraft} editing={editing} saving={saving} onClose={() => setModal("none")} onSave={() => saveBooking(false)} onDelete={() => setModal("delete")} />}
        {modal === "conflict" && <ConflictModal conflicts={conflicts} draft={draft} saving={saving} onBack={() => setModal("booking")} onReplace={() => saveBooking(true)} />}
        {modal === "cancel" && cancelTarget && <CancelModal booking={cancelTarget} saving={saving} onClose={() => setModal("none")} onCancel={cancelBooking} />}
        {modal === "delete" && editing && <DeleteModal booking={editing} saving={saving} onBack={() => setModal("booking")} onDelete={deleteBooking} />}
      </div>}
    </div>
  );
}

function SummaryCard({ label, value, sub, tone = "", onClick }: { label: string; value: string; sub: string; tone?: string; onClick?: () => void }) {
  const content = <><div className={`summary-icon ${tone}`}>{label === "Occupied today" ? "⌂" : label.includes("check-in") ? "↘" : label.includes("check-out") ? "↗" : "!"}</div><div><p>{label}</p><strong>{value}</strong><span>{sub}</span></div></>;
  return onClick ? <button className="summary-card clickable" onClick={onClick}>{content}</button> : <article className="summary-card">{content}</article>;
}

function periodDates(anchor: string, mode: "Month" | "Week" | "Day") {
  if (mode === "Day") return [anchor];
  if (mode === "Week") {
    const date = new Date(`${anchor}T00:00:00Z`); const mondayOffset = (date.getUTCDay() + 6) % 7; const monday = dateAdd(anchor, -mondayOffset);
    return Array.from({ length: 7 }, (_, index) => dateAdd(monday, index));
  }
  const first = `${anchor.slice(0, 7)}-01`; const next = monthAdd(first, 1); const days = Math.round((Date.parse(next) - Date.parse(first)) / 86400000);
  return Array.from({ length: days }, (_, index) => dateAdd(first, index));
}

function CalendarPanel({ bookings, mode, setMode, anchor, setAnchor, roomFilter, setRoomFilter, onBooking }: { bookings: Booking[]; mode: "Month" | "Week" | "Day"; setMode: (v: "Month" | "Week" | "Day") => void; anchor: string; setAnchor: (v: string) => void; roomFilter: string; setRoomFilter: (v: string) => void; onBooking: (b: Booking) => void }) {
  const dates = periodDates(anchor, mode); const rooms = roomFilter === "All rooms" ? ROOMS : [roomFilter];
  const step = mode === "Month" ? (delta: number) => setAnchor(monthAdd(anchor, delta)) : (delta: number) => setAnchor(dateAdd(anchor, delta * (mode === "Week" ? 7 : 1)));
  const title = mode === "Month" ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${anchor}T00:00:00Z`)) : mode === "Week" ? `${formatDate(dates[0], false)} – ${formatDate(dates[6])}` : formatDate(anchor);
  return <section className="panel calendar-panel">
    <div className="panel-head calendar-head"><div><p className="eyebrow">Master calendar</p><h2>{title}</h2></div><div className="view-switch">{(["Month", "Week", "Day"] as const).map((item) => <button key={item} className={mode === item ? "active" : ""} onClick={() => setMode(item)}>{item}</button>)}</div></div>
    <div className="calendar-tools"><div className="nav-buttons"><button onClick={() => step(-1)} aria-label="Previous period">‹</button><button onClick={() => setAnchor(todayIso())}>Today</button><button onClick={() => step(1)} aria-label="Next period">›</button></div><select value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}><option>All rooms</option>{ROOMS.map((room) => <option key={room}>{room}</option>)}</select><div className="legend">{PLATFORMS.map((platform) => <span key={platform}><i className={PLATFORM_CLASS[platform]} />{platform}</span>)}</div></div>
    {mode === "Day" ? <div className="day-grid">{rooms.map((room) => { const item = bookings.find((booking) => booking.room === room && isOccupied(booking, anchor)); return <article key={room} className="day-room"><div className="room-number"><span>Room</span><strong>{room}</strong></div>{item ? <button className={`day-booking ${PLATFORM_CLASS[item.platform]}`} onClick={() => onBooking(item)}><strong>{item.guestName}</strong><span>{item.platform} · {formatDate(item.checkinDate, false)} → {formatDate(item.checkoutDate, false)}</span></button> : <div className="free-room"><strong>Available</strong><span>No booking for this date</span></div>}</article>; })}</div> : <div className="calendar-scroll"><div className="room-calendar" style={{ gridTemplateColumns: `86px repeat(${dates.length}, minmax(${mode === "Week" ? 94 : 42}px, 1fr))` }}>
      <div className="corner">Room</div>{dates.map((date) => <div key={`h-${date}`} className={`date-head ${date === todayIso() ? "today" : ""}`}><span>{new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)).slice(0, 1)}</span><strong>{Number(date.slice(8))}</strong></div>)}
      {rooms.map((room) => <CalendarRow key={room} room={room} dates={dates} bookings={bookings} onBooking={onBooking} />)}
    </div></div>}
    <p className="calendar-note">Checkout day is free again: a 20 Aug → 25 Aug booking occupies nights 20–24 Aug.</p>
  </section>;
}

function CalendarRow({ room, dates, bookings, onBooking }: { room: string; dates: string[]; bookings: Booking[]; onBooking: (b: Booking) => void }) {
  const firstVisible = dates[0];
  return <><div className="room-label">{room}</div>{dates.map((date, index) => { const item = bookings.find((booking) => booking.room === room && isOccupied(booking, date)); if (!item) return <div key={`${room}-${date}`} className={`date-cell ${date === todayIso() ? "today" : ""}`} />; const showLabel = date === item.checkinDate || (date === firstVisible && item.checkinDate < firstVisible); const segmentStart = showLabel; const segmentEnd = dateAdd(date, 1) === item.checkoutDate || index === dates.length - 1; return <button key={`${room}-${date}`} title={bookingName(item)} onClick={() => onBooking(item)} className={`booking-cell ${PLATFORM_CLASS[item.platform]} ${segmentStart ? "start" : ""} ${segmentEnd ? "end" : ""}`}>{showLabel && <span>{item.guestName}</span>}</button>; })}</>;
}

function Upcoming({ title, items, dateKey }: { title: string; items: Booking[]; dateKey: "checkinDate" | "checkoutDate" }) {
  return <section className="panel compact"><div className="panel-head"><h3>{title}</h3></div>{items.length ? <div className="upcoming-list">{items.map((item) => <div key={`${title}-${item.id}`}><div className={`platform-avatar ${PLATFORM_CLASS[item.platform]}`}>{item.guestName.slice(0, 1).toUpperCase()}</div><div><strong>{item.guestName}</strong><span>Room {item.room} · {item.platform}</span></div><time>{formatDate(item[dateKey], false)}</time></div>)}</div> : <p className="empty-inline">Nothing scheduled.</p>}</section>;
}

function syncStatus(booking: Booking, items: Actionable[]) {
  const relevant = items.filter((item) => item.bookingId === booking.id && ["Block", "Update"].includes(item.actionType) && item.status !== "Superseded");
  const done = relevant.filter((item) => item.status === "Complete").length;
  if (relevant.length > 0 && done === relevant.length) return "Fully Blocked";
  if (done > 0) return "Partially Blocked";
  return "Pending Sync";
}

function actionableTitle(item: Actionable, booking?: Booking) {
  if (!booking) return `${item.actionType} on ${item.platform}`;
  return `${item.actionType} ${booking.room} on ${item.platform} for ${formatDate(booking.checkinDate)} to ${formatDate(booking.checkoutDate)}`;
}

function BookingsPanel({ bookings, actionables, roomFilter, setRoomFilter, platformFilter, setPlatformFilter, statusFilter, setStatusFilter, sort, setSort, onEdit, onCancel }: { bookings: Booking[]; actionables: Actionable[]; roomFilter: string; setRoomFilter: (v: string) => void; platformFilter: string; setPlatformFilter: (v: string) => void; statusFilter: string; setStatusFilter: (v: string) => void; sort: string; setSort: (v: string) => void; onEdit: (b: Booking) => void; onCancel: (b: Booking) => void }) {
  const filtered = bookings.filter((item) => (roomFilter === "All rooms" || item.room === roomFilter) && (platformFilter === "All platforms" || item.platform === platformFilter) && (statusFilter === "All statuses" || item.status === statusFilter)).sort((a, b) => sort === "Guest name" ? a.guestName.localeCompare(b.guestName) : sort === "Room" ? a.room.localeCompare(b.room) || a.checkinDate.localeCompare(b.checkinDate) : a.checkinDate.localeCompare(b.checkinDate));
  return <section className="panel list-panel"><div className="panel-head"><div><p className="eyebrow">All records</p><h2>Bookings</h2></div><span className="record-count">{filtered.length} shown</span></div><div className="filters"><select value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}><option>All rooms</option>{ROOMS.map((room) => <option key={room}>{room}</option>)}</select><select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)}><option>All platforms</option>{PLATFORMS.map((platform) => <option key={platform}>{platform}</option>)}</select><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option>All statuses</option><option>Active</option><option>Cancelled</option><option>Replaced</option></select><select value={sort} onChange={(e) => setSort(e.target.value)}><option>Check-in date</option><option>Room</option><option>Guest name</option></select></div>
    <div className="booking-table"><div className="table-header"><span>Guest / booking name</span><span>Stay</span><span>Status</span><span>Sync</span><span /></div>{filtered.map((item) => <div className="table-row" key={item.id}><div className="guest-cell"><div className={`platform-avatar ${PLATFORM_CLASS[item.platform]}`}>{item.guestName.slice(0, 1).toUpperCase()}</div><div><strong>{item.guestName}</strong><span>{item.platform} · Room {item.room}</span><small>{bookingName(item)}</small></div></div><div className="stay-cell"><strong>{formatDate(item.checkinDate, false)} → {formatDate(item.checkoutDate)}</strong><span>{nights(item)} night{nights(item) !== 1 ? "s" : ""}</span></div><div><span className={`status-pill ${item.status.toLowerCase()}`}>{item.status}</span></div><div>{item.status === "Active" ? <span className={`sync-pill ${syncStatus(item, actionables).toLowerCase().replaceAll(" ", "-")}`}>{syncStatus(item, actionables)}</span> : <span className="muted">—</span>}</div><div className="row-actions">{item.status === "Active" && <><button onClick={() => onEdit(item)}>Edit</button><button className="danger-text" onClick={() => onCancel(item)}>Cancel</button></>}</div></div>)}</div>{!filtered.length && <EmptyState icon="⌕" title="No bookings match" text="Change the filters or add a new booking." />}
  </section>;
}

function ActionablesPanel({ items, bookings, savingIds, now, onToggle }: { items: Actionable[]; bookings: Booking[]; savingIds: Set<string>; now: number; onToggle: (a: Actionable) => void }) {
  const visible = items.filter((item) => item.status !== "Superseded").sort((a, b) => Number(a.status === "Complete") - Number(b.status === "Complete") || a.createdAt.localeCompare(b.createdAt));
  const pendingCount = visible.filter((item) => item.status === "Pending").length; const overdueCount = visible.filter((item) => isOverdue(item, now)).length;
  return <section className="panel list-panel"><div className="panel-head"><div><p className="eyebrow">Manual OTA updates</p><h2>Actionables</h2><p className="head-copy">Complete these promptly to prevent double bookings.</p></div><div className="action-summary"><strong>{pendingCount}</strong><span>pending</span>{overdueCount > 0 && <em>{overdueCount} overdue</em>}</div></div>
    {visible.length ? <div className="action-list">{visible.map((item) => { const booking = bookings.find((entry) => entry.id === item.bookingId); const overdue = isOverdue(item, now); const isSaving = savingIds.has(item.id); return <article key={item.id} className={`${item.status === "Complete" ? "done" : ""} ${overdue ? "overdue" : ""}`}><button className={`check ${item.status === "Complete" ? "checked" : ""}`} onClick={() => onToggle(item)} disabled={isSaving} aria-busy={isSaving} aria-label={item.status === "Complete" ? "Reopen action" : "Mark complete"}>{item.status === "Complete" ? "✓" : ""}</button><div className={`action-platform ${PLATFORM_CLASS[item.platform]}`}>{item.platform === "Booking.com" ? "B" : item.platform.slice(0, 1)}</div><div className="action-copy"><div><strong>{actionableTitle(item, booking)}</strong>{overdue && <span className="overdue-pill">Overdue 30+ min</span>}{item.status === "Complete" && <span className="complete-pill">Complete</span>}</div>{booking && <p>Guest: {booking.guestName} · Source: {booking.platform}</p>}{item.actionType !== "Block" && <small>{item.note}</small>}</div><time>{formatTime(item.createdAt)}</time></article>; })}</div> : <EmptyState icon="✓" title="All synchronized" text="There are no platform actions to complete." />}
  </section>;
}

function HistoryPanel({ items }: { items: HistoryItem[] }) {
  return <section className="panel list-panel"><div className="panel-head"><div><p className="eyebrow">Change log</p><h2>History</h2><p className="head-copy">Every booking change and completed action is retained here.</p></div></div>{items.length ? <div className="timeline">{items.map((item) => <article key={item.id}><div className="timeline-dot" /><div><div><strong>{item.eventType}</strong><time>{formatTime(item.createdAt)}</time></div><p>{item.summary}</p></div></article>)}</div> : <EmptyState icon="↺" title="No changes yet" text="Booking activity will appear here." />}</section>;
}

function EmptyState({ icon, title, text }: { icon: string; title: string; text: string }) { return <div className="empty-state"><div>{icon}</div><strong>{title}</strong><p>{text}</p></div>; }

function BookingModal({ draft, setDraft, editing, saving, onClose, onSave, onDelete }: { draft: BookingDraft; setDraft: (v: BookingDraft) => void; editing: Booking | null; saving: boolean; onClose: () => void; onSave: () => void; onDelete: () => void }) {
  const update = (key: keyof BookingDraft, value: string) => setDraft({ ...draft, [key]: value });
  return <section className="modal" role="dialog" aria-modal="true" aria-labelledby="booking-title"><div className="modal-head"><div><p className="eyebrow">{editing ? "Change reservation" : "New reservation"}</p><h2 id="booking-title">{editing ? "Edit booking" : "Add booking"}</h2></div><button type="button" className="close" onClick={onClose} aria-label="Close">×</button></div><form onSubmit={(e) => { e.preventDefault(); onSave(); }}><label>Guest name<input value={draft.guestName} maxLength={80} onChange={(e) => update("guestName", e.target.value)} placeholder="e.g. Rahul" autoComplete="off" autoFocus required /></label><div className="field-row"><label>Source platform<select value={draft.platform} onChange={(e) => update("platform", e.target.value)}>{PLATFORMS.map((item) => <option key={item}>{item}</option>)}</select></label><label>Room<select value={draft.room} onChange={(e) => update("room", e.target.value)}>{ROOMS.map((item) => <option key={item}>{item}</option>)}</select></label></div><div className="field-row"><label>Check-in <small>10:00 AM</small><input type="date" value={draft.checkinDate} onChange={(e) => update("checkinDate", e.target.value)} required /></label><label>Check-out <small>9:00 AM</small><input type="date" value={draft.checkoutDate} min={draft.checkinDate ? dateAdd(draft.checkinDate, 1) : undefined} onChange={(e) => update("checkoutDate", e.target.value)} required /></label></div>{draft.checkinDate && draft.checkoutDate > draft.checkinDate && <div className="booking-preview"><span>Booking record</span><strong>{draft.guestName || "Guest"}_{draft.platform}_R_{draft.room}_{formatDate(draft.checkinDate)} to {formatDate(draft.checkoutDate)}</strong><p>{nights(draft)} night{nights(draft) !== 1 ? "s" : ""} · Checkout date becomes available again</p></div>}<div className={`modal-actions ${editing ? "edit-actions" : ""}`}>{editing && <button type="button" className="delete-link" onClick={onDelete}>Delete booking</button>}<div className="modal-primary-actions"><button type="button" className="quiet" onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={saving || !draft.guestName.trim() || draft.checkoutDate <= draft.checkinDate}>{saving ? "Saving…" : editing ? "Save changes" : "Add booking"}</button></div></div></form></section>;
}

function CancelModal({ booking, saving, onClose, onCancel }: { booking: Booking; saving: boolean; onClose: () => void; onCancel: () => void }) {
  return <section className="modal cancel-modal" role="alertdialog" aria-modal="true" aria-labelledby="cancel-title"><div className="cancel-icon">!</div><p className="eyebrow danger-copy">Cancel reservation</p><h2 id="cancel-title">Cancel {booking.guestName}&apos;s booking?</h2><p className="delete-booking-name">{bookingName(booking)}</p><div className="warning-copy">The booking will remain in History. Pending block tasks will close, and new <strong>Unblock</strong> tasks will be created for the source OTA and every other OTA already marked complete.</div><div className="modal-actions"><button className="quiet" onClick={onClose} disabled={saving} autoFocus>Keep booking</button><button className="danger-button" onClick={onCancel} disabled={saving}>{saving ? "Cancelling…" : "Cancel booking"}</button></div></section>;
}

function DeleteModal({ booking, saving, onBack, onDelete }: { booking: Booking; saving: boolean; onBack: () => void; onDelete: () => void }) {
  return <section className="modal delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><div className="delete-icon">×</div><p className="eyebrow danger-copy">Permanent action</p><h2 id="delete-title">Delete this booking?</h2><p className="delete-booking-name">{bookingName(booking)}</p><div className="warning-copy"><strong>Use Delete only for a wrong or test entry.</strong> The booking and its actionables will be removed from the calendar and booking list. A deletion record will remain in History. For a real guest cancellation, use <strong>Cancel booking</strong> so the system creates unblock reminders.</div><div className="modal-actions"><button className="quiet" onClick={onBack} disabled={saving} autoFocus>Keep booking</button><button className="danger-button" onClick={onDelete} disabled={saving}>{saving ? "Deleting…" : "Delete permanently"}</button></div></section>;
}

function ConflictModal({ conflicts, draft, saving, onBack, onReplace }: { conflicts: Booking[]; draft: BookingDraft; saving: boolean; onBack: () => void; onReplace: () => void }) {
  return <section className="modal conflict-modal" role="alertdialog" aria-modal="true"><div className="conflict-icon">!</div><p className="eyebrow danger-copy">Booking conflict</p><h2>Room {draft.room} is already booked</h2><p>The selected dates overlap with {conflicts.length === 1 ? "this active booking" : "these active bookings"}:</p><div className="conflict-list">{conflicts.map((item) => <div key={item.id}><strong>{item.guestName}</strong><span>{item.platform} · {formatDate(item.checkinDate)} → {formatDate(item.checkoutDate)}</span></div>)}</div><div className="warning-copy"><strong>Replace means:</strong> the old booking remains in History, is marked Replaced, and new unblock/cancellation actionables are created.</div><div className="modal-actions"><button className="quiet" onClick={onBack}>Go back</button><button className="danger-button" onClick={onReplace} disabled={saving}>{saving ? "Replacing…" : "Replace existing booking"}</button></div></section>;
}
