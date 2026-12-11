import { useState, useEffect, useMemo, Component } from "react";
import { supabase } from './supabase.js'

// Error boundary — catches JS crashes and shows friendly message instead of black screen
class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(error) { return { hasError: true, error }; }
  componentDidCatch(error, info) { console.error("FleetMate error:", error, info); }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: "100vh", background: "#060910", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "sans-serif" }}>
          <div style={{ fontSize: 40, marginBottom: 16 }}>⚡</div>
          <div style={{ color: "#00c8e8", fontSize: 22, fontWeight: 800, marginBottom: 8 }}>FleetMate</div>
          <div style={{ color: "#f0f4f8", fontSize: 16, fontWeight: 600, marginBottom: 8 }}>Something went wrong</div>
          <div style={{ color: "#5a7a9a", fontSize: 13, textAlign: "center", marginBottom: 24, maxWidth: 300 }}>
            Your data is safe. Please try refreshing the page. If the problem continues, try clearing your browser cache.
          </div>
          <button
            onClick={() => window.location.reload()}
            style={{ background: "#00c8e8", color: "#000", border: "none", borderRadius: 10, padding: "12px 28px", fontWeight: 700, fontSize: 14, cursor: "pointer" }}
          >
            Refresh App
          </button>
          <div style={{ color: "#2a3f5a", fontSize: 11, marginTop: 16 }}>
            {this.state.error?.message || "Unknown error"}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function uid() { return crypto.randomUUID(); }
function fmt(n) { return "$" + Number(n || 0).toFixed(2); }
function fmtKm(n) { return Number(n || 0).toFixed(0) + " km"; }
function fmtRate(n) { return "$" + Number(n || 0).toFixed(3) + "/km"; }
function receivedOf(w) { return w.paid ? Number(w.amount || 0) : Math.min(Number(w.amount || 0), Number(w.paid_amount || 0)); }
function owedOf(w) { return w.paid ? 0 : Math.max(0, Number(w.amount || 0) - Number(w.paid_amount || 0)); }
function today() { return new Date().toISOString().slice(0, 10); }
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function getMondayStr(ref) {
  const d = ref ? new Date(ref) : new Date();
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}
function getSundayStr(mondayStr) {
  const d = new Date(mondayStr);
  d.setDate(d.getDate() + 6);
  return d.toISOString().slice(0, 10);
}
function addDaysStr(dateStr, days) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}
function fmtWeekRange(startStr, endStr) {
  const start = new Date(startStr);
  const end = new Date(endStr || addDaysStr(startStr, 6));
  const opts = { day: "numeric", month: "short" };
  return start.toLocaleDateString("en-GB", opts) + " \u2013 " + end.toLocaleDateString("en-GB", { ...opts, year: "numeric" });
}
function daysUntil(dateStr) {
  return Math.ceil((new Date(dateStr) - new Date(today())) / 86400000);
}
function fmtDaysExtra(d) {
  const absD = Math.abs(d);
  if (absD < 14) return "";
  const weeks = Math.round(absD / 7);
  const months = absD / 30.44;
  if (absD < 60) return " (~" + weeks + "wk)";
  return " (~" + months.toFixed(1) + "mo)";
}
function docStatus(expiry) {
  const d = daysUntil(expiry);
  if (d < 0)   return { label: "Expired " + Math.abs(d) + "d ago" + fmtDaysExtra(d), color: "#ef4444", level: "expired" };
  if (d <= 7)  return { label: "Expires in " + d + "d \u2014 urgent!", color: "#ef4444", level: "critical" };
  if (d <= 30) return { label: "Expires in " + d + "d" + fmtDaysExtra(d), color: "#f59e0b", level: "soon" };
  return { label: "Valid \u00b7 " + d + "d left" + fmtDaysExtra(d), color: "#22c55e", level: "ok" };
}
function currentOdometer(car, weeks) {
  const baseline = Number(car.odometer_baseline || 0);
  const baselineDate = car.odometer_baseline_date;
  const carWeeks = weeks.filter(w => w.car_id === car.id);
  const countedKm = carWeeks
    .filter(w => !baselineDate || w.week_start >= baselineDate)
    .reduce((s, w) => s + Number(w.km || 0), 0);
  return baseline + countedKm;
}
// Estimated odometer on a given date, from the baseline plus logged weekly km (partial week pro-rated).
function odometerAt(car, weeks, date) {
  const baseline = Number(car.odometer_baseline || 0);
  const bd = car.odometer_baseline_date;
  let km = 0;
  weeks.filter(w => w.car_id === car.id && (!bd || w.week_start >= bd)).forEach(w => {
    const end = w.week_end || addDays(w.week_start, 6);
    if (date >= end) km += Number(w.km || 0);
    else if (date >= w.week_start) km += Number(w.km || 0) * ((dayDiff(w.week_start, date) + 1) / Math.max(1, dayDiff(w.week_start, end) + 1));
  });
  return baseline + km;
}
// ── Analytics helpers ─────────────────────────────────────────────────────────
const DAY_MS = 86400000;
function dayDiff(a, b) { return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY_MS); }
function addDays(d, n) { return new Date(Date.parse(d + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10); }
function mondayOf(d) { const dow = new Date(d + "T00:00:00Z").getUTCDay(); return addDays(d, -((dow + 6) % 7)); }
function shortDate(d) { return new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }); }

// Groups a cost row into a bucket for analysis. Docs-derived rows and old "Full cover" entries count as Insurance.
function costBucket(c) {
  const n = (c.notes || "").toLowerCase();
  if (/insurance|full cover|third party/.test(n)) return "Insurance";
  if (c.derived) return "Licences & docs";
  if (c.category === "Repairs") return "Repairs";
  if (c.category === "Accessories") return "Accessories";
  if (/service|mainten|mantain|oil|filter|align|balanc/.test(n)) return "Servicing";
  return "Other";
}

// Projected income = weekly rate × weeks elapsed since the car's first logged week.
// The gap to what was actually received is split into unpaid, short-paid and missing/unlogged weeks.
function incomeProjection(cars, weeks) {
  const t = today();
  const rows = cars.map(car => {
    const cw = weeks.filter(w => w.car_id === car.id);
    if (!cw.length) return null;
    const rate = Number(car.weekly_rate) || 130;
    const first = cw.reduce((m, w) => (w.week_start < m ? w.week_start : m), cw[0].week_start);
    const weeksElapsed = Math.max(1, Math.floor(dayDiff(first, t) / 7));
    const projected = weeksElapsed * rate;
    const received = cw.reduce((s, w) => s + receivedOf(w), 0);
    const unpaid = cw.reduce((s, w) => s + owedOf(w), 0);
    const short = cw.reduce((s, w) => s + Math.max(0, rate - Number(w.amount || 0)), 0);
    const missing = Math.max(0, projected - received - unpaid - short);
    return { car, rate, first, weeksElapsed, projected, received, unpaid, short, missing, pct: projected ? received / projected : 0 };
  }).filter(Boolean);
  const sum = k => rows.reduce((s, r) => s + r[k], 0);
  return { rows, projected: sum("projected"), received: sum("received"), unpaid: sum("unpaid"), short: sum("short"), missing: sum("missing") };
}

function monthKey(dateStr) { return dateStr ? dateStr.slice(0, 7) : ""; }
function monthLabel(key) {
  if (key === "all") return "All Time";
  const parts = key.split("-").map(Number);
  return new Date(parts[0], parts[1] - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

// ── Sector Configuration ──────────────────────────────────────────────────────
const SECTORS = {
  ridehailing: {
    label: "Ride-Hailing",
    icon: "🚗",
    desc: "InDrive, Uber, Bolt — driver pays you weekly",
    vehicleLabel: "Car",
    vehiclesLabel: "Cars",
    incomeLabel: "Weekly Income",
    incomeTab: "Weekly",
    driverLabel: "Driver",
    extraDocTypes: [],
    extraAlerts: [],
    incomeFields: ["weekStart", "weekEnd", "km", "amount", "paid"],
    color: "#22d3ee",
  },
  kombi: {
    label: "Kombi / Minibus",
    icon: "🚌",
    desc: "Minibus taxis — daily takings from driver",
    vehicleLabel: "Kombi",
    vehiclesLabel: "Kombis",
    incomeLabel: "Daily Takings",
    incomeTab: "Daily",
    driverLabel: "Driver",
    extraDocTypes: ["Route Permit", "Operator Licence", "PSV Licence"],
    extraAlerts: [{ label: "Brake Pads", intervalKm: 30000, lastDoneKm: 0 }],
    incomeFields: ["date", "route", "amount", "paid"],
    color: "#f59e0b",
  },
  haulage: {
    label: "Haulage / Trucks",
    icon: "🚛",
    desc: "Trucks — income per trip or load",
    vehicleLabel: "Truck",
    vehiclesLabel: "Trucks",
    incomeLabel: "Trip Income",
    incomeTab: "Trips",
    driverLabel: "Driver",
    extraDocTypes: ["Certificate of Fitness (COF)", "Goods Vehicle Licence", "Cross-Border Permit"],
    extraAlerts: [{ label: "Wheel Alignment", intervalKm: 20000, lastDoneKm: 0 }, { label: "Trailer Service", intervalKm: 15000, lastDoneKm: 0 }],
    incomeFields: ["date", "origin", "destination", "loadType", "amount", "paid"],
    color: "#ef4444",
  },
  schoolbus: {
    label: "School Bus",
    icon: "🏫",
    desc: "School transport — monthly contracts",
    vehicleLabel: "Bus",
    vehiclesLabel: "Buses",
    incomeLabel: "Contract Income",
    incomeTab: "Contracts",
    driverLabel: "Driver",
    extraDocTypes: ["PSV Licence", "School Transport Permit", "Operator Licence"],
    extraAlerts: [],
    incomeFields: ["month", "school", "learners", "amount", "paid"],
    color: "#22c55e",
  },
};

function getSectorCfg(sector) {
  return SECTORS[sector] || SECTORS.ridehailing;
}

const DOC_TYPES = ["Insurance (Full Cover)", "Insurance (Third Party)", "ZINARA / Vehicle Licence", "Roadworthy Certificate", "Other"];
const COST_CATS = ["Service & Insurance", "Tyres", "Repairs", "Accessories", "Safety", "Electronics", "Other"];
const INCIDENT_STATUSES = ["Quoted", "Approved", "In Repair", "Done"];

function DEFAULT_ALERTS() {
  return [
    { id: uid(), label: "Oil & Filter", intervalKm: 10000, lastDoneKm: 0 },
  ];
}

// ── Colours ───────────────────────────────────────────────────────────────────
const C = {
  bg: "#060910", surface: "#0c1220", card: "#111827",
  border: "#1e2d45", faint: "#162032",
  text: "#f0f4f8", muted: "#5a7a9a", dim: "#2a3f5a",
  green: "#16db6e", cyan: "#00c8e8", amber: "#ffb020",
  red: "#ff4d4d", purple: "#a855f7",
};

function mkS() {
  return {
    app: { minHeight: "100vh", background: "radial-gradient(ellipse at 15% 40%, #0c1a2e 0%, " + C.bg + " 50%), radial-gradient(ellipse at 85% 60%, #0a1525 0%, " + C.bg + " 50%)", color: C.text, fontFamily: "'Inter','SF Pro Display','Segoe UI',sans-serif", fontSize: 14, paddingBottom: 64 },
    header: { background: C.surface + "ee", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", borderBottom: "1px solid " + C.border, padding: "0 16px", display: "flex", alignItems: "center", gap: 10, height: 54, position: "sticky", top: 0, zIndex: 100 },
    logo: { color: C.cyan, fontWeight: 900, fontSize: 17, letterSpacing: "-0.05em" },
    page: { padding: "16px 16px 80px", maxWidth: 960, margin: "0 auto" },
    card: { background: C.card, border: "1px solid " + C.border, borderRadius: 14, padding: 16 },
    row: { display: "flex", gap: 10, flexWrap: "wrap" },
    label: { color: C.muted, fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6, display: "block" },
    input: { background: C.faint, border: "1px solid " + C.border, borderRadius: 10, color: C.text, padding: "10px 13px", fontSize: 14, width: "100%", boxSizing: "border-box", outline: "none" },
    btn: function(bg) { var b = bg || C.cyan; var isLight = b === C.cyan || b === C.green; return { background: b, color: isLight ? "#030810" : "#fff", border: "none", borderRadius: 10, padding: "10px 20px", fontWeight: 700, fontSize: 13, cursor: "pointer", letterSpacing: "0.01em" }; },
    ghost: { background: "transparent", color: C.muted, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 16px", fontSize: 13, cursor: "pointer" },
    th: { color: C.muted, fontWeight: 700, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", padding: "10px 12px", textAlign: "left", borderBottom: "1px solid " + C.border, whiteSpace: "nowrap", background: C.faint },
    td: { padding: "11px 12px", borderBottom: "1px solid " + C.border + "66", verticalAlign: "middle" },
    title: { fontSize: 20, fontWeight: 800, color: C.text, marginBottom: 4, letterSpacing: "-0.02em" },
    sub: { color: C.muted, fontSize: 13, marginBottom: 20 },
  };
}
const S = mkS();

function CardAccent({ color }) {
  return React.createElement("div", { style: { height: 3, background: color || C.cyan, borderRadius: "12px 12px 0 0", margin: "-16px -16px 16px" } });
}

function Stat({ label, value, sub, color, small }) {
  var statColor = color || C.cyan;
  return (
    <div style={{ background: C.faint, borderRadius: 12, padding: small ? "10px 14px" : "16px 18px", flex: 1, minWidth: 100, border: "1px solid " + C.border, position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", top: 0, right: 0, width: 60, height: 60, background: statColor + "12", borderRadius: "0 12px 0 60px", pointerEvents: "none" }} />
      <div style={{ color: C.muted, fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 }}>{label}</div>
      <div style={{ color: statColor, fontWeight: 800, fontSize: small ? 16 : 22, fontFamily: "'Roboto Mono','SF Mono','Fira Mono',monospace", letterSpacing: "-0.02em", lineHeight: 1 }}>{value}</div>
      {sub && <div style={{ color: C.muted, fontSize: 10, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function AlertBar({ alert, kmTotal }) {
  const kmSince = kmTotal - alert.lastDoneKm;
  const remaining = alert.intervalKm - kmSince;
  const pct = Math.min(kmSince / alert.intervalKm, 1);
  const status = remaining <= 0 ? "due" : remaining <= alert.intervalKm * 0.15 ? "soon" : "ok";
  const color = status === "due" ? C.red : status === "soon" ? C.amber : C.green;
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: status !== "ok" ? color : C.text, fontWeight: status !== "ok" ? 700 : 400 }}>
          {status === "due" && "⚠ "}{status === "soon" && "⏳ "}{alert.label}
        </span>
        <span style={{ fontSize: 11, color: C.muted }}>
          {status === "due" ? `Overdue ${fmtKm(Math.abs(remaining))}` : `${fmtKm(remaining)} left`}
        </span>
      </div>
      <div style={{ height: 5, background: C.border, borderRadius: 99 }}>
        <div style={{ height: 5, borderRadius: 99, width: `${pct * 100}%`, background: color }} />
      </div>
    </div>
  );
}

function WeeklyBars({ weeks, cars }) {
  const sorted = [...weeks].sort((a, b) => a.week_start.localeCompare(b.week_start)).slice(-12);
  if (!sorted.length) return null;
  const maxKm = Math.max(...sorted.map(w => w.km), 1);
  const byWeek = {};
  sorted.forEach(w => {
    if (!byWeek[w.week_start]) byWeek[w.week_start] = {};
    byWeek[w.week_start][w.car_id] = w.km;
  });
  const weekKeys = [...new Set(sorted.map(w => w.week_start))];
  return (
    <div style={{ overflowX: "auto" }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 120, minWidth: weekKeys.length * 56 }}>
        {weekKeys.map(wk => (
          <div key={wk} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
            <div style={{ display: "flex", gap: 2, alignItems: "flex-end", height: 100 }}>
              {cars.map(car => {
                const km = byWeek[wk]?.[car.id] || 0;
                const h = Math.round((km / maxKm) * 90);
                return <div key={car.id} title={`${car.name}: ${fmtKm(km)}`} style={{ width: 14, height: Math.max(h, 2), background: car.color, borderRadius: "3px 3px 0 0", opacity: km ? 1 : 0.15 }} />;
              })}
            </div>
            <div style={{ fontSize: 9, color: C.muted, textAlign: "center" }}>
              {new Date(wk).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 14, marginTop: 10 }}>
        {cars.map(c => (
          <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: C.muted }}>
            <div style={{ width: 10, height: 10, borderRadius: 2, background: c.color }} />
            {c.name}
          </div>
        ))}
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// TOP-LEVEL FORM COMPONENTS
// Defined outside App so React keeps stable identity across renders —
// this is what keeps inputs focused while typing (the keyboard-closing fix).
// ════════════════════════════════════════════════════════════════════════════

function WeekForm({ wForm, setWForm, cars, editingWeekId, activeDay, setActiveDay, syncing, onSave, onCancel }) {
  const totalKm = wForm.entryMode === "total"
    ? Number(wForm.totalKm) || 0
    : wForm.days.reduce((s, d) => s + (Number(d) || 0), 0);
  const perKm = totalKm > 0 && wForm.amount > 0 ? Number(wForm.amount) / totalKm : 0;
  const [csvInfo, setCsvInfo] = useState(null);
  const [csvError, setCsvError] = useState("");
  const [csvLoading, setCsvLoading] = useState(false);
  const [csvDateWarning, setCsvDateWarning] = useState("");

  const spanDays = Math.max(1, Math.round((new Date(wForm.weekEnd) - new Date(wForm.weekStart)) / 86400000) + 1);
  const isStandardWeek = spanDays === 7;

  function dayDate(i) {
    const d = new Date(wForm.weekStart);
    d.setDate(d.getDate() + i);
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }

  function handleCsvUpload(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setCsvError("");
    setCsvLoading(true);
    setCsvInfo(null);

    const reader = new FileReader();
    reader.onerror = () => {
      setCsvLoading(false);
      setCsvError("Couldn't open that file. Try selecting it again.");
    };
    reader.onload = (evt) => {
      setCsvLoading(false);
      try {
        let text = evt.target.result;
        if (typeof text !== "string") throw new Error("Empty file");
        text = text.replace(/^\uFEFF/, "");
        const lines = text.split(/\r\n|\r|\n/).map(l => l.trim()).filter(l => l.length > 0);
        if (lines.length < 2) throw new Error("File only has a header row, no data");

        const parseLine = (line) => line.split(",").map(cell => cell.replace(/^\t+/, "").trim());
        const headers = parseLine(lines[0]);
        const values = parseLine(lines[1]);
        const row = {};
        headers.forEach((h, i) => { row[h] = values[i]; });

        const kmKey = Object.keys(row).find(k => /mileage/i.test(k));
        const startKey = Object.keys(row).find(k => /start/i.test(k));
        const endKey = Object.keys(row).find(k => /end/i.test(k));
        const nameKey = Object.keys(row).find(k => /device/i.test(k));

        const km = kmKey ? parseFloat(row[kmKey]) : NaN;
        if (isNaN(km)) throw new Error("Found the file but couldn't read a mileage number from it");

        const deviceName = nameKey ? row[nameKey] : "Vehicle";

        // Declare matchedCar FIRST before any reference to it
        const matchedCar = cars.find(c =>
          deviceName.toLowerCase().includes(c.name.toLowerCase()) ||
          c.name.toLowerCase().includes(deviceName.toLowerCase())
        );

        const rawStart = startKey ? row[startKey] : "";
        const rawEnd = endKey ? row[endKey] : "";
        const startDateOnly = rawStart ? rawStart.split(" ")[0] : "";
        const endDateOnly = rawEnd ? rawEnd.split(" ")[0] : "";

        let dateWarning = "";
        if (startDateOnly && endDateOnly) {
          const sd = new Date(startDateOnly);
          const ed = new Date(endDateOnly);
          const dayDiff = Math.round((ed - sd) / 86400000);
          const startDow = sd.getDay();
          if (startDow !== 1) {
            dateWarning = "This range starts on a " + sd.toLocaleDateString("en-GB", { weekday: "long" }) + ", not a Monday — that's fine, it's been captured exactly as shown below.";
          } else if (dayDiff !== 6) {
            dateWarning = "This range covers " + (dayDiff + 1) + " days, not a full 7-day week — that's fine, it's been captured exactly as shown below.";
          }
        }
        setCsvDateWarning(dateWarning);

        setCsvInfo({
          km,
          startDate: startKey ? row[startKey] : "",
          endDate: endKey ? row[endKey] : "",
          deviceName,
          carMatched: matchedCar ? matchedCar.name : null,
        });

        // CSV gives one total for the range — always goes into total-only mode with real start/end dates
        setWForm(f => ({
          ...f,
          entryMode: "total",
          weekStart: startDateOnly && !isNaN(new Date(startDateOnly)) ? startDateOnly : f.weekStart,
          weekEnd: endDateOnly && !isNaN(new Date(endDateOnly)) ? endDateOnly : f.weekEnd,
          totalKm: String(km),
          days: Array(7).fill(""),
          // Only auto-switch car if we found a confident match
          ...(matchedCar ? { carId: matchedCar.id } : {}),
        }));
      } catch (err) {
        setCsvError(err.message || "Couldn't read that file — make sure it's the SinoTrack mileage export CSV");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  return (
    <div style={{ ...S.card, maxWidth: 560, marginBottom: 20, borderColor: C.cyan + "55" }}>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontWeight: 700, color: C.cyan, fontSize: 15 }}>{editingWeekId ? "Edit Week" : "Log This Week"}</div>
        <div style={{ color: C.muted, fontSize: 12, marginTop: 3 }}>{fmtWeekRange(wForm.weekStart, wForm.weekEnd)} · {spanDays} day{spanDays !== 1 ? "s" : ""}</div>
      </div>

      <div style={{ background: C.faint, borderRadius: 8, padding: "12px 14px", marginBottom: 16, border: `1px dashed ${C.border}` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: csvInfo ? 10 : 0 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.text }}>Import from SinoTrack</div>
            <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>Pick any date range on SinoTrack, download CSV, upload here</div>
          </div>
          <label style={{ ...S.btn(C.cyan), padding: "7px 14px", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>
            {csvLoading ? "Reading..." : "Choose File"}
            <input type="file" accept=".csv,text/csv,text/plain,application/vnd.ms-excel" onChange={handleCsvUpload} style={{ display: "none" }} />
          </label>
        </div>
        {csvLoading && <div style={{ color: C.muted, fontSize: 11, marginTop: 8 }}>Reading file...</div>}
        {csvError && <div style={{ color: C.red, fontSize: 11, marginTop: 8 }}>{csvError}</div>}
        {csvInfo && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
            <div style={{ fontSize: 12, color: C.cyan, fontWeight: 700, marginBottom: 4 }}>
              ✓ {csvInfo.deviceName} — {csvInfo.km.toFixed(1)} km imported
            </div>
            <div style={{ fontSize: 10, color: C.muted }}>
              {csvInfo.startDate} → {csvInfo.endDate} · dates set automatically below
            </div>
            {csvInfo.carMatched && (
              <div style={{ fontSize: 10, color: C.green, marginTop: 4 }}>
                ✓ Car auto-selected: {csvInfo.carMatched}
              </div>
            )}
            {!csvInfo.carMatched && (
              <div style={{ fontSize: 10, color: C.amber, marginTop: 4 }}>
                ⚠ Couldn't match device name to a car — please select the car manually below.
              </div>
            )}
            {csvDateWarning && (
              <div style={{ fontSize: 10, color: C.muted, marginTop: 4 }}>
                ℹ {csvDateWarning}
              </div>
            )}
          </div>
        )}
      </div>

      <div style={{ ...S.row, marginBottom: 16 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Car</label>
          <select style={S.input} value={wForm.carId} onChange={e => setWForm(f => ({ ...f, carId: e.target.value }))}>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Start Date</label>
          <input
            type="date" style={S.input} value={wForm.weekStart}
            onChange={e => {
              const newStart = e.target.value;
              setWForm(f => {
                // If the gap to the current end no longer makes sense, suggest +6 days — but never force it
                const currentSpan = Math.round((new Date(f.weekEnd) - new Date(f.weekStart)) / 86400000);
                const newEnd = new Date(newStart) > new Date(f.weekEnd) ? addDaysStr(newStart, Math.max(currentSpan, 0)) : f.weekEnd;
                return { ...f, weekStart: newStart, weekEnd: newEnd };
              });
            }}
          />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>End Date</label>
          <input
            type="date" style={S.input} value={wForm.weekEnd}
            onChange={e => setWForm(f => ({ ...f, weekEnd: e.target.value }))}
          />
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button
          style={{ ...S.btn(wForm.entryMode === "daily" ? C.cyan : C.faint), flex: 1, color: wForm.entryMode === "daily" ? "#000" : C.muted, fontSize: 12 }}
          onClick={() => setWForm(f => ({ ...f, entryMode: "daily" }))}
        >
          Daily breakdown
        </button>
        <button
          style={{ ...S.btn(wForm.entryMode === "total" ? C.cyan : C.faint), flex: 1, color: wForm.entryMode === "total" ? "#000" : C.muted, fontSize: 12 }}
          onClick={() => setWForm(f => ({ ...f, entryMode: "total" }))}
        >
          Just enter total km
        </button>
      </div>

      {wForm.entryMode === "daily" ? (
        <>
          {!isStandardWeek && (
            <div style={{ fontSize: 11, color: C.amber, marginBottom: 8 }}>
              ℹ This range is {spanDays} days, not 7 — the daily grid below assumes a 7-day week starting on
              the Start Date. If that doesn't fit, switch to "Just enter total km" above instead.
            </div>
          )}
          <label style={S.label}>Daily Mileage — tap each day as you read SinoTrack</label>
          <div style={{ overflowX: "auto", marginBottom: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(44px, 1fr))", gap: 6, minWidth: 320 }}>
            {DAYS.map((day, i) => {
              const isActive = activeDay === i;
              const hasVal = Number(wForm.days[i]) > 0;
              return (
                <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                  <div style={{ fontSize: 10, fontWeight: 600, color: isActive ? C.cyan : C.muted, textTransform: "uppercase" }}>{day}</div>
                  <div style={{ fontSize: 9, color: C.muted }}>{dayDate(i)}</div>
                  <input
                    type="number" inputMode="numeric" placeholder="0"
                    value={wForm.days[i]}
                    onFocus={() => setActiveDay(i)}
                    onBlur={() => setActiveDay(null)}
                    onChange={e => { const days = [...wForm.days]; days[i] = e.target.value; setWForm(f => ({ ...f, days })); }}
                    style={{ ...S.input, textAlign: "center", padding: "10px 2px", fontSize: 15, fontWeight: 700, fontFamily: "monospace", borderColor: isActive ? C.cyan : C.border, color: hasVal ? C.cyan : C.muted, background: isActive ? "#0d2030" : C.faint, width: "100%" }}
                  />
                </div>
              );
            })}
          </div>
          </div>
        </>
      ) : (
        <div style={{ marginBottom: 12 }}>
          <label style={S.label}>Total Mileage for This Range (km)</label>
          <input
            type="number" inputMode="numeric" placeholder="e.g. 602"
            value={wForm.totalKm}
            onChange={e => setWForm(f => ({ ...f, totalKm: e.target.value }))}
            style={{ ...S.input, fontSize: 18, fontWeight: 800, fontFamily: "monospace", color: C.cyan, padding: "12px 14px" }}
          />
        </div>
      )}

      <div style={{ background: C.faint, borderRadius: 8, padding: "10px 14px", marginBottom: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <span style={{ color: C.muted, fontSize: 12 }}>Total</span>
          <span style={{ color: C.cyan, fontWeight: 800, fontFamily: "monospace", fontSize: 18 }}>{totalKm.toFixed(0)} km</span>
        </div>
        {perKm > 0 && <span style={{ color: C.amber, fontFamily: "monospace", fontSize: 12, fontWeight: 600 }}>{fmtRate(perKm)}</span>}
      </div>

      <div style={{ ...S.row, marginBottom: 14 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Payment Received ($)</label>
          <input type="number" inputMode="numeric" style={{ ...S.input, fontSize: 16, fontWeight: 700 }}
            placeholder={cars.find(c => c.id === wForm.carId)?.weekly_rate || 130}
            value={wForm.amount} onChange={e => setWForm(f => ({ ...f, amount: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Status</label>
          <div style={{ display: "flex", gap: 6 }}>
            <button style={{ ...S.btn(wForm.paid ? C.green : C.faint), flex: 1, color: wForm.paid ? "#000" : C.muted }} onClick={() => setWForm(f => ({ ...f, paid: true }))}>✓ Paid</button>
            <button style={{ ...S.btn(!wForm.paid ? C.amber : C.faint), flex: 1, color: !wForm.paid ? "#000" : C.muted }} onClick={() => setWForm(f => ({ ...f, paid: false }))}>Pending</button>
          </div>
        </div>
      </div>
      {wForm.paid ? (
        <div style={{ marginBottom: 12 }}>
          <label style={S.label}>Paid on (optional — leave blank if on time)</label>
          <input type="date" style={S.input} value={wForm.paidOn || ""} onChange={e => setWForm(f => ({ ...f, paidOn: e.target.value }))} />
        </div>
      ) : (
        <div style={{ marginBottom: 12 }}>
          <label style={S.label}>Received so far (optional — for part-payments)</label>
          <input type="number" style={S.input} placeholder="0" value={wForm.paidAmount || ""} onChange={e => setWForm(f => ({ ...f, paidAmount: e.target.value }))} />
        </div>
      )}

      <div style={{ marginBottom: 14 }}>
        <label style={S.label}>Notes (optional)</label>
        <input style={S.input} placeholder="e.g. Gweru trip, short week..." value={wForm.notes} onChange={e => setWForm(f => ({ ...f, notes: e.target.value }))} />
      </div>

      <div style={S.row}>
        <button style={{ ...S.btn(), flex: 1 }} onClick={onSave} disabled={syncing}>{syncing ? "Saving..." : editingWeekId ? "Update Week" : "Save Week"}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function CostForm({ cForm, setCForm, cars, editingCostId, syncing, onSave, onCancel }) {
  return (
    <div style={{ ...S.card, maxWidth: 500, marginBottom: 16, borderColor: C.red + "44" }}>
      <div style={{ fontWeight: 700, color: C.red, marginBottom: 14 }}>{editingCostId ? "Edit Cost" : "Record Cost"}</div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Car</label>
          <select style={S.input} value={cForm.carId} onChange={e => setCForm(f => ({ ...f, carId: e.target.value }))}>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>Date</label>
          <input type="date" style={S.input} value={cForm.date} onChange={e => setCForm(f => ({ ...f, date: e.target.value }))} />
        </div>
      </div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Amount ($)</label>
          <input type="number" style={S.input} value={cForm.amount} onChange={e => setCForm(f => ({ ...f, amount: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>Category</label>
          <select style={S.input} value={cForm.category} onChange={e => setCForm(f => ({ ...f, category: e.target.value }))}>
            {COST_CATS.map(c => <option key={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <div style={{ marginBottom: 12 }}><label style={S.label}>Description</label>
        <input style={S.input} placeholder="e.g. 3 tyres, insurance..." value={cForm.notes} onChange={e => setCForm(f => ({ ...f, notes: e.target.value }))} />
      </div>
      {(cars.find(c => c.id === cForm.carId)?.alerts || []).length > 0 && (
        <div style={{ ...S.row, marginBottom: 14 }}>
          <div style={{ flex: 2 }}><label style={S.label}>Counts as service for</label>
            <select style={S.input} value={cForm.serviceFor || "none"} onChange={e => setCForm(f => ({ ...f, serviceFor: e.target.value }))}>
              <option value="auto">Auto — detect from description</option>
              <option value="none">None</option>
              {(cars.find(c => c.id === cForm.carId)?.alerts || []).map(a => <option key={a.id} value={a.id}>{a.label} — reset counter</option>)}
            </select>
          </div>
          {(cForm.serviceFor || "none") !== "none" && (
            <div style={{ flex: 1 }}><label style={S.label}>Odometer (optional)</label>
              <input type="number" inputMode="numeric" style={S.input} placeholder="estimated" value={cForm.odometer || ""} onChange={e => setCForm(f => ({ ...f, odometer: e.target.value }))} />
            </div>
          )}
        </div>
      )}
      <div style={S.row}>
        <button style={S.btn(C.red)} onClick={onSave} disabled={syncing}>{syncing ? "Saving..." : editingCostId ? "Update" : "Save"}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function DocForm({ form, setForm, cars, syncing, uploading, onSave, onCancel, editingDocId, cfg }) {
  const allDocTypes = [...DOC_TYPES.slice(0, -1), ...(cfg?.extraDocTypes || []), "Other"];
  const fileInputId = "doc-photo-gallery-" + form.carId;
  const cameraInputId = "doc-photo-camera-" + form.carId;
  function handlePhotoSelect(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setForm(f => ({ ...f, photoFile: file, photoPreview: URL.createObjectURL(file) }));
  }
  return (
    <div style={{ ...S.card, maxWidth: 500, marginBottom: 16, borderColor: C.cyan + "44" }}>
      <div style={{ fontWeight: 700, color: C.cyan, marginBottom: 14 }}>{editingDocId ? "Edit Document" : "Add Document"}</div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Car</label>
          <select style={S.input} value={form.carId} onChange={e => setForm(f => ({ ...f, carId: e.target.value }))}>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>Type</label>
          <select style={S.input} value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
            {allDocTypes.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
      </div>
      {form.type && form.type.includes("Insurance") && (
        <div style={{ ...S.row, marginBottom: 12 }}>
          <div style={{ flex: 1 }}><label style={S.label}>Start Date</label>
            <input type="date" style={S.input} value={form.start_date || ""} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} />
          </div>
          <div style={{ flex: 1 }}><label style={S.label}>Insurer</label>
            <input style={S.input} placeholder="e.g. Alliance Insurance" value={form.insurer || ""} onChange={e => setForm(f => ({ ...f, insurer: e.target.value }))} />
          </div>
        </div>
      )}
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Expiry Date</label>
          <input type="date" style={S.input} value={form.expiry} onChange={e => setForm(f => ({ ...f, expiry: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>{form.type && form.type.includes("Insurance") ? "Policy Number" : "Notes"}</label>
          <input style={S.input} placeholder={form.type && form.type.includes("Insurance") ? "e.g. 151/070/1/025692" : "notes..."} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>Premium / Amount Paid (USD)</label>
        <input type="number" min="0" step="0.01" style={S.input} placeholder="e.g. 120.00" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
      </div>
      {form.expiry && (() => { const st = docStatus(form.expiry); return <div style={{ background: C.faint, borderRadius: 8, padding: "8px 12px", marginBottom: 12, fontSize: 12, color: st.color, fontWeight: 600 }}>{st.label}</div>; })()}
      <div style={{ marginBottom: 14 }}>
        <label style={S.label}>Licence Disc Photo (optional)</label>
        {form.photoPreview ? (
          <div style={{ position: "relative", display: "inline-block", marginBottom: 8 }}>
            <img src={form.photoPreview} alt="Disc" style={{ width: 120, height: 120, objectFit: "cover", borderRadius: 8, border: "1px solid " + C.border }} />
            <button onClick={() => setForm(f => ({ ...f, photoFile: null, photoPreview: null }))}
              style={{ position: "absolute", top: 4, right: 4, background: "#000a", color: "#fff", border: "none", borderRadius: 99, width: 22, height: 22, cursor: "pointer", fontSize: 12 }}>✕</button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, marginBottom: 4 }}>
            {/* Camera — opens camera directly */}
            <label htmlFor={cameraInputId} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", border: "1px solid " + C.cyan + "66", borderRadius: 8, cursor: "pointer", color: C.cyan, fontSize: 12, background: C.cyan + "11" }}>
              📷 Take Photo
            </label>
            {/* Gallery — opens file picker */}
            <label htmlFor={fileInputId} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", border: "1px dashed " + C.border, borderRadius: 8, cursor: "pointer", color: C.muted, fontSize: 12 }}>
              📁 Choose File
            </label>
          </div>
        )}
        {/* Camera input — capture=environment forces rear camera */}
        <input id={cameraInputId} type="file" accept="image/*" capture="environment" onChange={handlePhotoSelect} style={{ display: "none" }} />
        {/* Gallery input — no capture attribute so shows full file picker */}
        <input id={fileInputId} type="file" accept="image/*,application/pdf" onChange={handlePhotoSelect} style={{ display: "none" }} />
        <div style={{ fontSize: 10, color: C.muted }}>Take a photo of the disc, or upload from gallery / PDF</div>
      </div>
      <div style={S.row}>
        <button style={S.btn()} onClick={onSave} disabled={syncing || uploading}>{uploading ? "Uploading..." : syncing ? "Saving..." : editingDocId ? "Update" : "Save"}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function IncidentForm({ form, setForm, cars, syncing, uploading, onSave, onCancel }) {
  const fileInputId = "incident-photos-input";

  function handlePhotosSelect(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const previews = files.map(f => ({ file: f, preview: URL.createObjectURL(f) }));
    setForm(f => ({ ...f, photoFiles: [...(f.photoFiles || []), ...previews] }));
    e.target.value = "";
  }

  function removePhoto(i) {
    setForm(f => ({ ...f, photoFiles: f.photoFiles.filter((_, idx) => idx !== i) }));
  }

  return (
    <div style={{ ...S.card, maxWidth: 540, marginBottom: 16, borderColor: C.red + "44" }}>
      <div style={{ fontWeight: 700, color: C.red, marginBottom: 14 }}>🚗 Log Accident / Damage</div>

      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Car</label>
          <select style={S.input} value={form.carId} onChange={e => setForm(f => ({ ...f, carId: e.target.value }))}>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>Date of Incident</label>
          <input type="date" style={S.input} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>What happened</label>
        <input style={S.input} placeholder="e.g. Rear-ended at intersection on Harare Drive" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
      </div>

      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Repair Shop</label>
          <input style={S.input} placeholder="e.g. Panel beaters name" value={form.repairShop} onChange={e => setForm(f => ({ ...f, repairShop: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>Status</label>
          <select style={S.input} value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
            {INCIDENT_STATUSES.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Quotation Amount ($)</label>
          <input type="number" inputMode="numeric" style={S.input} placeholder="0.00" value={form.quotationAmount} onChange={e => setForm(f => ({ ...f, quotationAmount: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Actual Repair Cost ($)</label>
          <input type="number" inputMode="numeric" style={{ ...S.input, color: form.repairAmount ? C.red : C.muted }} placeholder="fill when done" value={form.repairAmount} onChange={e => setForm(f => ({ ...f, repairAmount: e.target.value }))} />
        </div>
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, fontSize: 13, cursor: "pointer" }}>
        <input type="checkbox" checked={!!form.insuranceCovered} onChange={e => setForm(f => ({ ...f, insuranceCovered: e.target.checked }))} />
        <span>Paid by insurance <span style={{ color: C.muted, fontSize: 11 }}>(not counted as your cost)</span></span>
      </label>

      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>Notes</label>
        <input style={S.input} placeholder="insurance claim number, fault details, etc." value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
      </div>

      <div style={{ marginBottom: 14 }}>
        <label style={S.label}>Damage Photos & Quotation Documents</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
          {(form.photoFiles || []).map((p, i) => {
            const isPdf = p.file.type === "application/pdf" || p.file.name.toLowerCase().endsWith(".pdf");
            return (
              <div key={i} style={{ position: "relative" }}>
                {isPdf ? (
                  <div style={{ width: 80, height: 80, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, background: C.faint, borderRadius: 6, border: "1px solid " + C.border }}>
                    <span style={{ fontSize: 24 }}>📄</span>
                    <div style={{ fontSize: 8, color: C.muted, textAlign: "center", padding: "0 4px", wordBreak: "break-all" }}>{p.file.name.slice(0, 12)}</div>
                  </div>
                ) : (
                  <img src={p.preview} alt={"file " + (i + 1)} style={{ width: 80, height: 80, objectFit: "cover", borderRadius: 6, border: "1px solid " + C.border }} />
                )}
                <button onClick={() => removePhoto(i)} style={{ position: "absolute", top: 2, right: 2, background: "#000a", color: "#fff", border: "none", borderRadius: 99, width: 18, height: 18, cursor: "pointer", fontSize: 10 }}>✕</button>
              </div>
            );
          })}
          <label htmlFor={fileInputId} style={{ width: 80, height: 80, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, border: "1px dashed " + C.border, borderRadius: 6, cursor: "pointer", color: C.muted, fontSize: 10 }}>
            <span style={{ fontSize: 20 }}>📎</span>Add
          </label>
        </div>
        <input id={fileInputId} type="file" accept="image/*,application/pdf" multiple onChange={handlePhotosSelect} style={{ display: "none" }} />
        <div style={{ fontSize: 10, color: C.muted }}>Photos, PDFs, or quotation documents — multiple allowed</div>
      </div>

      <div style={S.row}>
        <button style={S.btn(C.red)} onClick={onSave} disabled={syncing || uploading}>
          {uploading ? "Uploading photos..." : syncing ? "Saving..." : "Save Incident"}
        </button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}


function NewCarForm({ newCar, setNewCar, syncing, onSave, onCancel, vehicleLabel }) {
  const vLabel = vehicleLabel || "Car";
  return (
    <div style={{ ...S.card, maxWidth: 420, marginBottom: 16, borderColor: C.cyan + "44" }}>
      <div style={{ fontWeight: 700, color: C.cyan, marginBottom: 14 }}>New {vLabel}</div>
      <div style={{ marginBottom: 12 }}><label style={S.label}>Name</label>
        <input style={S.input} placeholder="e.g. Car 3 (Silver)" value={newCar.name} onChange={e => setNewCar(n => ({ ...n, name: e.target.value }))} />
      </div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Weekly Rate ($)</label>
          <input type="number" style={S.input} value={newCar.weeklyRate} onChange={e => setNewCar(n => ({ ...n, weeklyRate: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>Colour</label>
          <input type="color" value={newCar.color} onChange={e => setNewCar(n => ({ ...n, color: e.target.value }))} style={{ height: 40, width: "100%", borderRadius: 8, border: "none", cursor: "pointer" }} />
        </div>
      </div>
      <div style={{ ...S.row, marginBottom: 14 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Starting Odometer (km)</label>
          <input type="number" style={S.input} placeholder="e.g. 45000" value={newCar.odometerBaseline} onChange={e => setNewCar(n => ({ ...n, odometerBaseline: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>As Of Date</label>
          <input type="date" style={S.input} value={newCar.odometerDate} onChange={e => setNewCar(n => ({ ...n, odometerDate: e.target.value }))} />
        </div>
      </div>
      <div style={{ fontSize: 11, color: C.muted, marginBottom: 14 }}>
        Optional — set this to the car's actual odometer reading today, and FleetMate will add every km you log from here onward to show the true total.
      </div>
      <div style={S.row}>
        <button style={S.btn()} onClick={onSave} disabled={syncing}>{syncing ? "Saving..." : "Add " + vLabel}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function OdometerEditForm({ car, value, setValue, syncing, onSave, onCancel }) {
  return (
    <div style={{ ...S.card, maxWidth: 420, marginBottom: 14, borderColor: C.cyan + "44" }}>
      <div style={{ fontWeight: 700, color: C.cyan, marginBottom: 14 }}>Set Odometer — {car.name}</div>
      <div style={{ ...S.row, marginBottom: 14 }}>
        <div style={{ flex: 1 }}><label style={S.label}>Odometer Reading (km)</label>
          <input type="number" style={S.input} placeholder="e.g. 52340" value={value.reading} onChange={e => setValue(v => ({ ...v, reading: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}><label style={S.label}>As Of Date</label>
          <input type="date" style={S.input} value={value.date} onChange={e => setValue(v => ({ ...v, date: e.target.value }))} />
        </div>
      </div>
      <div style={{ fontSize: 11, color: C.muted, marginBottom: 14 }}>
        Set this whenever you check the car's real odometer, to keep FleetMate's total accurate. Weeks logged before this date won't be double-counted.
      </div>
      <div style={S.row}>
        <button style={S.btn()} onClick={onSave} disabled={syncing}>{syncing ? "Saving..." : "Save"}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function ServiceRecordForm({ car, alerts, form, setForm, syncing, uploading, onSave, onCancel }) {
  const fileInputId = `service-photo-${car.id}`;

  function handlePhotoSelect(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setForm(f => ({ ...f, photoFile: file, photoPreview: URL.createObjectURL(file) }));
  }

  const STICKER_ITEMS = [
    "Engine Oil Changed", "Gear Oil Changed", "Diff Oil Changed",
    "Oil Filter Changed", "Air Filter Changed", "Fuel Filter Changed",
  ];

  return (
    <div style={{ ...S.card, maxWidth: 460, marginBottom: 14, borderColor: C.green + "44" }}>
      <div style={{ fontWeight: 700, color: C.green, marginBottom: 14 }}>Add Service Record — {car.name}</div>

      {/* Photo — no capture= so Android lets you choose camera OR gallery */}
      <div style={{ marginBottom: 14 }}>
        <label style={S.label}>Photo of Service Sticker</label>
        {form.photoPreview ? (
          <div style={{ position: "relative", marginBottom: 8 }}>
            <img src={form.photoPreview} alt="Service sticker" style={{ width: "100%", maxHeight: 220, objectFit: "contain", borderRadius: 8, background: C.faint, border: `1px solid ${C.border}` }} />
            <button
              onClick={() => setForm(f => ({ ...f, photoFile: null, photoPreview: null }))}
              style={{ position: "absolute", top: 8, right: 8, background: "#000a", color: "#fff", border: "none", borderRadius: 99, width: 26, height: 26, cursor: "pointer", fontSize: 14 }}
            >✕</button>
          </div>
        ) : (
          <label htmlFor={fileInputId} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, height: 120, border: `1px dashed ${C.border}`, borderRadius: 8, cursor: "pointer", color: C.muted, fontSize: 12 }}>
            <span style={{ fontSize: 22 }}>📷</span>
            Tap to take photo or choose from gallery
          </label>
        )}
        {/* No capture attribute — lets Android show both camera and gallery options */}
        <input id={fileInputId} type="file" accept="image/*" onChange={handlePhotoSelect} style={{ display: "none" }} />
      </div>

      {/* Date, odometer at service */}
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Date of Service</label>
          <input type="date" style={S.input} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Odometer at Service (km)</label>
          <input type="number" inputMode="numeric" style={S.input} placeholder="e.g. 49500" value={form.odometerKm} onChange={e => setForm(f => ({ ...f, odometerKm: e.target.value }))} />
        </div>
      </div>

      {/* Next service due km — taken directly from the sticker */}
      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>Next Service Due (km) — from sticker</label>
        <input type="number" inputMode="numeric" style={{ ...S.input, color: C.cyan, fontWeight: 700 }} placeholder="e.g. 52000" value={form.nextServiceKm} onChange={e => setForm(f => ({ ...f, nextServiceKm: e.target.value }))} />
        {form.nextServiceKm && form.odometerKm && (
          <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>
            That's {(Number(form.nextServiceKm) - Number(form.odometerKm)).toLocaleString()} km from now
          </div>
        )}
      </div>

      {/* What alert this service resets */}
      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>Which maintenance alert does this reset?</label>
        <select style={S.input} value={form.alertId} onChange={e => setForm(f => ({ ...f, alertId: e.target.value }))}>
          <option value="">None / don't reset an alert</option>
          {alerts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      </div>

      {/* Sticker checklist — what was actually done */}
      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>What was done (tick from sticker)</label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {STICKER_ITEMS.map(item => {
            const checked = (form.itemsDone || []).includes(item);
            return (
              <label key={item} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: checked ? C.text : C.muted, cursor: "pointer", padding: "6px 10px", borderRadius: 6, background: checked ? C.green + "18" : C.faint, border: `1px solid ${checked ? C.green + "44" : C.border}` }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    setForm(f => {
                      const current = f.itemsDone || [];
                      return { ...f, itemsDone: checked ? current.filter(i => i !== item) : [...current, item] };
                    });
                  }}
                  style={{ accentColor: C.green }}
                />
                {item}
              </label>
            );
          })}
        </div>
      </div>

      {/* Service type and garage */}
      <div style={{ ...S.row, marginBottom: 14 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Service Type</label>
          <select style={S.input} value={form.serviceType || "A"} onChange={e => setForm(f => ({ ...f, serviceType: e.target.value }))}>
            <option>A</option>
            <option>B</option>
            <option>C</option>
            <option>Full</option>
            <option>Other</option>
          </select>
        </div>
        <div style={{ flex: 2 }}>
          <label style={S.label}>Garage / Fitment Centre</label>
          <input style={S.input} placeholder="e.g. Transerv Fitment Centre" value={form.garage || ""} onChange={e => setForm(f => ({ ...f, garage: e.target.value }))} />
        </div>
      </div>

      {form.alertId && (
        <div style={{ fontSize: 11, color: C.muted, marginBottom: 14, background: C.green + "11", borderRadius: 6, padding: "8px 10px" }}>
          ✓ Saving this will reset "{alerts.find(a => a.id === form.alertId)?.label}" countdown
          {form.nextServiceKm ? ` — next due at ${Number(form.nextServiceKm).toLocaleString()} km (from sticker)` : ` — last done marked at ${form.odometerKm || "0"} km`}.
        </div>
      )}

      <div style={S.row}>
        <button style={S.btn(C.green)} onClick={onSave} disabled={syncing || uploading}>
          {uploading ? "Uploading photo..." : syncing ? "Saving..." : "Save Record"}
        </button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// PAGE COMPONENTS
// ════════════════════════════════════════════════════════════════════════════

function Onboarding({ onComplete }) {
  const [selected, setSelected] = useState(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleStart() {
    if (!selected) return;
    setSaving(true);
    await onComplete(selected, name.trim());
    setSaving(false);
  }

  return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div style={{ maxWidth: 480, width: "100%" }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>⚡</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: C.cyan, marginBottom: 8 }}>Welcome to FleetMate</div>
          <div style={{ color: C.muted, fontSize: 14 }}>Let's set up your fleet. What type of vehicles do you operate?</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          {Object.entries(SECTORS).map(([key, cfg]) => (
            <button
              key={key}
              onClick={() => setSelected(key)}
              style={{
                background: selected === key ? cfg.color + "22" : C.surface,
                border: "2px solid " + (selected === key ? cfg.color : C.border),
                borderRadius: 12, padding: "14px 18px", cursor: "pointer",
                display: "flex", alignItems: "center", gap: 14, textAlign: "left",
                transition: "all 0.15s",
              }}
            >
              <span style={{ fontSize: 28 }}>{cfg.icon}</span>
              <div>
                <div style={{ fontWeight: 700, color: selected === key ? cfg.color : C.text, fontSize: 15 }}>{cfg.label}</div>
                <div style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>{cfg.desc}</div>
              </div>
              {selected === key && <span style={{ marginLeft: "auto", color: cfg.color, fontSize: 18 }}>✓</span>}
            </button>
          ))}
        </div>

        <div style={{ marginBottom: 20 }}>
          <label style={S.label}>Your name or business name (optional)</label>
          <input
            style={S.input}
            placeholder="e.g. Vushe Transport"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </div>

        <button
          onClick={handleStart}
          disabled={!selected || saving}
          style={{ ...S.btn(selected ? SECTORS[selected].color : C.border), width: "100%", padding: "14px", fontSize: 15, fontWeight: 800, opacity: selected ? 1 : 0.5 }}
        >
          {saving ? "Setting up..." : selected ? "Get Started with " + SECTORS[selected].label + " " + SECTORS[selected].icon : "Select a sector above"}
        </button>

        <div style={{ color: C.muted, fontSize: 11, textAlign: "center", marginTop: 16 }}>
          You can change this later in Settings · Free to start, upgrade anytime
        </div>
      </div>
    </div>
  );
}

function Dashboard({ cars, weeks, costs, incidents, docs, movements, allAlerts, docAlerts, paymentAlerts, missingWeekAlerts, carName, setView, sector }) {
  const [selectedMonth, setSelectedMonth] = useState("all");

  // Build the list of months that actually have data, newest first, plus "All Time"
  const availableMonths = useMemo(() => {
    const keys = new Set();
    weeks.forEach(w => keys.add(monthKey(w.week_start)));
    costs.forEach(c => keys.add(monthKey(c.date)));
    const sorted = [...keys].filter(Boolean).sort().reverse();
    return ["all", ...sorted];
  }, [weeks, costs]);

  const monthWeeks = selectedMonth === "all" ? weeks : weeks.filter(w => monthKey(w.week_start) === selectedMonth);
  const monthCosts = selectedMonth === "all" ? costs : costs.filter(c => monthKey(c.date) === selectedMonth);

  const monthCarStats = useMemo(() => cars.map(car => {
    const cw = monthWeeks.filter(w => w.car_id === car.id);
    const cc = monthCosts.filter(c => c.car_id === car.id);
    const totalKm       = cw.reduce((s, w) => s + Number(w.km || 0), 0);
    const totalReceived = cw.reduce((s, w) => s + receivedOf(w), 0);
    const totalCosts    = cc.reduce((s, c) => s + Number(c.amount || 0), 0);
    const net           = totalReceived - totalCosts;
    const perKm         = totalKm > 0 ? totalReceived / totalKm : 0;
    const avgWeeklyKm   = cw.length > 0 ? totalKm / cw.length : 0;
    const unpaidCount   = cw.filter(w => !w.paid).length;
    const unpaidAmt     = cw.reduce((s, w) => s + owedOf(w), 0);
    return { car, totalKm, totalReceived, totalCosts, net, perKm, avgWeeklyKm, unpaidCount, unpaidAmt, weekCount: cw.length, costCount: cc.length };
  }), [cars, monthWeeks, monthCosts]);

  const totKm  = monthCarStats.reduce((s, c) => s + c.totalKm, 0);
  const totRec = monthCarStats.reduce((s, c) => s + c.totalReceived, 0);
  const totCost= monthCarStats.reduce((s, c) => s + c.totalCosts, 0);
  const totNet = totRec - totCost;
  const totWeekCount = monthCarStats.reduce((s, c) => s + c.weekCount, 0);
  const totCostCount = monthCarStats.reduce((s, c) => s + c.costCount, 0);

  // Flag months that look like they're missing data — earnings logged but zero costs at all,
  // which for an operating fleet usually means costs weren't entered, not that there were none.
  const looksIncomplete = selectedMonth !== "all" && totWeekCount > 0 && totCostCount === 0;

  // Generate plain-language insights from the data
  const insights = useMemo(() => {
    const out = [];
    if (monthCarStats.length === 0 || totRec === 0) return out;

    // 1. Loss-making vehicle
    const lossVehicles = monthCarStats.filter(s => s.totalReceived > 0 && s.net < 0);
    lossVehicles.forEach(s => {
      out.push({ level: "danger", text: s.car.name + " is running at a loss — earned " + fmt(s.totalReceived) + " but costs were " + fmt(s.totalCosts) + ". Net: " + fmt(s.net) + ". Check if recent repairs are a one-off or a pattern." });
    });

    // 2. $/km efficiency gap — use perKm but fall back to net/weekCount if km=0
    const ranked = [...monthCarStats]
      .map(s => ({ ...s, efficiencyScore: s.perKm > 0 ? s.perKm : (s.weekCount > 0 ? s.net / s.weekCount : 0) }))
      .filter(s => s.efficiencyScore > 0)
      .sort((a, b) => b.efficiencyScore - a.efficiencyScore);
    if (ranked.length >= 2) {
      const best = ranked[0], worst = ranked[ranked.length - 1];
      if (best.perKm > 0 && worst.perKm > 0) {
        const gap = ((best.perKm - worst.perKm) / best.perKm * 100).toFixed(0);
        if (Number(gap) > 15) {
          out.push({ level: "warn", text: best.car.name + " earns " + fmtRate(best.perKm) + " while " + worst.car.name + " earns " + fmtRate(worst.perKm) + " — a " + gap + "% efficiency gap. " + worst.car.name + " may have higher costs or lower mileage worth investigating." });
        }
      }
    }

    // 3. High cost ratio
    monthCarStats.forEach(s => {
      if (s.totalReceived > 0 && s.totalCosts > 0) {
        const costRatio = s.totalCosts / s.totalReceived;
        if (costRatio > 0.4) {
          out.push({ level: costRatio > 0.7 ? "danger" : "warn", text: s.car.name + ": " + (costRatio * 100).toFixed(0) + "% of earnings went to costs" + (selectedMonth === "all" ? " all time" : " this period") + " — " + fmt(s.totalCosts) + " in costs against " + fmt(s.totalReceived) + " earned." });
        }
      }
    });

    // 4. Fleet summary — always show overall health with time period
    if (lossVehicles.length === 0 && totNet > 0) {
      const margin = ((totNet / totRec) * 100).toFixed(0);
      const bestEarner = [...monthCarStats].sort((a, b) => b.net - a.net)[0];
      const period = selectedMonth === "all"
        ? (weeks.length > 0 ? "since tracking started" : "all time")
        : "in " + monthLabel(selectedMonth);
      out.push({ level: "good", text: "Fleet is profitable at " + margin + "% margin " + period + " — net " + fmt(totNet) + " on " + fmt(totRec) + " earned. Top performer: " + bestEarner.car.name + " with " + fmt(bestEarner.net) + " net." });
    }

    // 5. Unpaid weeks
    const totalUnpaid = monthCarStats.reduce((s, c) => s + c.unpaidCount, 0);
    const totalUnpaidAmt = monthCarStats.reduce((s, c) => s + c.unpaidAmt, 0);
    if (totalUnpaid > 0) {
      out.push({ level: "warn", text: totalUnpaid + " week" + (totalUnpaid > 1 ? "s" : "") + " still unpaid — " + fmt(totalUnpaidAmt) + " outstanding. Follow up with your driver" + (totalUnpaid > 1 ? "s" : "") + "." });
    }

    // 6. Accident/repair pattern
    if (incidents && incidents.length > 0) {
      const incidentsBycar = {};
      cars.forEach(car => { incidentsBycar[car.id] = { car, count: 0, totalRepair: 0 }; });
      incidents.forEach(inc => {
        if (incidentsBycar[inc.car_id]) {
          incidentsBycar[inc.car_id].count++;
          incidentsBycar[inc.car_id].totalRepair += Number(inc.repair_amount || inc.quotation_amount || 0);
        }
      });
      const incList = Object.values(incidentsBycar).filter(x => x.count > 0);
      if (incList.length > 0) {
        const mostIncidents = incList.sort((a, b) => b.count - a.count)[0];
        if (mostIncidents.count >= 2) {
          out.push({ level: "warn", text: mostIncidents.car.name + " has been involved in " + mostIncidents.count + " incidents" + (mostIncidents.totalRepair > 0 ? " with " + fmt(mostIncidents.totalRepair) + " in repair costs" : "") + ". Consider reviewing that driver's care record — recurring incidents may signal a pattern worth addressing." });
        } else if (incList.length >= 2) {
          const sorted = incList.sort((a, b) => b.totalRepair - a.totalRepair);
          if (sorted[0].totalRepair > 0 && sorted[0].totalRepair > sorted[1].totalRepair * 2) {
            out.push({ level: "warn", text: sorted[0].car.name + " has accumulated " + fmt(sorted[0].totalRepair) + " in incident repairs vs " + fmt(sorted[1].totalRepair) + " for " + sorted[1].car.name + ". One vehicle is significantly more accident-prone — worth a conversation with that driver." });
          }
        }
      }
    }

    return out.slice(0, 6);
  }, [monthCarStats, totRec, totNet, selectedMonth, incidents, weeks]);

  // Monthly trend — best and worst months analysis (always all-time, not filtered)
  const monthlyTrend = useMemo(() => {
    const allMonths = [...new Set([...weeks.map(w => monthKey(w.week_start)), ...costs.map(c => monthKey(c.date))])].filter(Boolean).sort().slice(-6);
    return allMonths.map(mk => {
      const mw = weeks.filter(w => monthKey(w.week_start) === mk);
      const mc = costs.filter(c => monthKey(c.date) === mk);
      const rec = mw.reduce((s, w) => s + receivedOf(w), 0);
      const cost = mc.reduce((s, c) => s + Number(c.amount || 0), 0);
      const net = rec - cost;
      const highCostCar = (() => {
        const byCar = {};
        mc.forEach(c => { byCar[c.car_id] = (byCar[c.car_id] || 0) + Number(c.amount || 0); });
        const top = Object.entries(byCar).sort((a, b) => b[1] - a[1])[0];
        return top ? { carId: top[0], amount: top[1] } : null;
      })();
      return { month: mk, net, rec, cost, highCostCar };
    });
  }, [weeks, costs]);

  return (
    <div style={S.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4, flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={S.title}>Fleet Dashboard</div>
          <div style={S.sub}>{cars.length} {getSectorCfg(sector).vehiclesLabel} · {monthLabel(selectedMonth)}
            {selectedMonth === "all" && weeks.length > 0 && (() => {
              const dates = weeks.map(w => w.week_start).sort();
              const first = new Date(dates[0]).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
              const last = new Date(today()).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
              return <span style={{ color: C.muted, fontSize: 11, marginLeft: 6 }}>({first} – {last})</span>;
            })()}
          </div>
        </div>
        <select
          style={{ ...S.input, width: "auto", minWidth: 160 }}
          value={selectedMonth}
          onChange={e => setSelectedMonth(e.target.value)}
        >
          {availableMonths.map(k => <option key={k} value={k}>{monthLabel(k)}</option>)}
        </select>
      </div>

      {looksIncomplete && (
        <div style={{ ...S.card, borderColor: C.amber, marginBottom: 16, fontSize: 12, color: C.amber }}>
          ℹ {monthLabel(selectedMonth)} has {totWeekCount} week{totWeekCount !== 1 ? "s" : ""} logged but no costs recorded.
          If you had any expenses this month, they're probably just not entered yet — these numbers may look
          better than reality until they are.
        </div>
      )}

      {(allAlerts.length > 0 || docAlerts.length > 0 || paymentAlerts.length > 0 || missingWeekAlerts.length > 0) && (
        <div style={{ ...S.card, borderColor: (allAlerts.some(a => a.status === "due") || docAlerts.some(d => d.level === "expired" || d.level === "critical") || paymentAlerts.length > 0) ? C.red : C.amber, marginBottom: 16 }}>
          {allAlerts.length > 0 && <>
            <div style={{ fontWeight: 700, color: allAlerts.some(a => a.status === "due") ? C.red : C.amber, marginBottom: 8, fontSize: 13 }}>
              {allAlerts.some(a => a.status === "due") ? "⚠ Maintenance Overdue" : "⏳ Maintenance Due Soon"}
            </div>
            {allAlerts.map((a, i) => (
              <div key={i} style={{ fontSize: 12, color: a.status === "due" ? C.red : C.amber, marginBottom: 3, display: "flex", justifyContent: "space-between" }}>
                <span><strong>{a.car.name}</strong> — {a.alert.label}</span>
                <span style={{ color: C.muted }}>{a.status === "due" ? `${fmtKm(Math.abs(a.remaining))} overdue` : `${fmtKm(a.remaining)} left`}</span>
              </div>
            ))}
          </>}
          {docAlerts.length > 0 && <>
            {allAlerts.length > 0 && <div style={{ borderTop: `1px solid ${C.border}`, margin: "10px 0" }} />}
            <div style={{ fontWeight: 700, color: docAlerts.some(d => d.level === "expired") ? C.red : C.amber, marginBottom: 8, fontSize: 13 }}>
              📋 {docAlerts.some(d => d.level === "expired") ? "Documents Expired" : "Documents Expiring Soon"}
            </div>
            {docAlerts.map(d => (
              <div key={d.id} style={{ fontSize: 12, color: d.color, marginBottom: 3, display: "flex", justifyContent: "space-between" }}>
                <span><strong>{carName(d.car_id)}</strong> — {d.type}</span>
                <span style={{ color: C.muted }}>{d.label}</span>
              </div>
            ))}
          </>}
          {paymentAlerts.length > 0 && <>
            {(allAlerts.length > 0 || docAlerts.length > 0) && <div style={{ borderTop: `1px solid ${C.border}`, margin: "10px 0" }} />}
            <div style={{ fontWeight: 700, color: C.red, marginBottom: 8, fontSize: 13 }}>
              💰 Payment Overdue
            </div>
            {paymentAlerts.map(w => (
              <div key={w.id} style={{ fontSize: 12, color: C.red, marginBottom: 3, display: "flex", justifyContent: "space-between" }}>
                <span><strong>{carName(w.car_id)}</strong> — week ending {new Date(w.endStr).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                <span style={{ color: C.muted }}>{w.daysSinceEnd}d unpaid · {fmt(w.amount)}</span>
              </div>
            ))}
          </>}
          {missingWeekAlerts.length > 0 && <>
            {(allAlerts.length > 0 || docAlerts.length > 0 || paymentAlerts.length > 0) && <div style={{ borderTop: `1px solid ${C.border}`, margin: "10px 0" }} />}
            <div style={{ fontWeight: 700, color: C.amber, marginBottom: 8, fontSize: 13 }}>
              📋 Week Possibly Not Logged
            </div>
            {missingWeekAlerts.map(({ car, latestEndStr, daysSinceLastWeek }) => (
              <div key={car.id} style={{ fontSize: 12, color: C.amber, marginBottom: 3, display: "flex", justifyContent: "space-between" }}>
                <span><strong>{car.name}</strong> — last week ended {new Date(latestEndStr).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                <span style={{ color: C.muted }}>{daysSinceLastWeek}d ago — new week due?</span>
              </div>
            ))}
          </>}
        </div>
      )}

      {/* Insurance Cost Summary */}
      {(() => {
        const insuranceDocs = docs.filter(d => d.type && d.type.includes("Insurance"));
        if (insuranceDocs.length === 0) return null;
        const insCarStats = cars.map(car => {
          const carIns = insuranceDocs
            .filter(d => d.car_id === car.id)
            .sort((a, b) => new Date(b.expiry) - new Date(a.expiry));
          const current = carIns[0];
          if (!current) return null;
          const startD = current.start_date ? new Date(current.start_date) : null;
          const expiryD = new Date(current.expiry);
          const today_ = new Date();
          const weeksInTerm = startD ? Math.round((expiryD - startD) / (7 * 24 * 3600 * 1000)) : null;
          const weeksPassed = startD ? Math.max(0, Math.round((Math.min(today_, expiryD) - startD) / (7 * 24 * 3600 * 1000))) : null;
          const weeksRemaining = weeksInTerm && weeksPassed != null ? Math.max(0, weeksInTerm - weeksPassed) : null;
          const costPerWeek = (weeksInTerm && current.amount) ? (Number(current.amount) / weeksInTerm) : null;
          const pctUsed = (weeksInTerm && weeksPassed != null) ? Math.min(1, weeksPassed / weeksInTerm) : null;
          const isExpired = expiryD < today_;
          const fmtD = d => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
          return { car, current, startD, expiryD, weeksInTerm, weeksPassed, weeksRemaining, costPerWeek, pctUsed, isExpired, fmtD };
        }).filter(Boolean);
        if (insCarStats.length === 0) return null;
        return (
          <div style={{ ...S.card, marginBottom: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
              <span>🛡️</span><span>Insurance Cost Summary</span>
              <span style={{ fontSize: 10, color: C.muted, marginLeft: "auto" }}>Current term per vehicle</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {insCarStats.map(({ car, current, startD, expiryD, weeksInTerm, weeksPassed, weeksRemaining, costPerWeek, pctUsed, isExpired, fmtD }) => (
                <div key={car.id} style={{ borderLeft: `3px solid ${car.color}`, paddingLeft: 12 }}>
                  <div style={{ fontWeight: 700, color: car.color, fontSize: 13, marginBottom: 6 }}>{car.name}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "6px 14px", marginBottom: 8, fontSize: 12 }}>
                    {startD && <div><span style={{ color: C.muted }}>Term: </span><span style={{ fontWeight: 600 }}>{fmtD(startD)} → {fmtD(expiryD)}</span></div>}
                    {!startD && <div><span style={{ color: C.muted }}>Expires: </span><span style={{ fontWeight: 600 }}>{fmtD(expiryD)}</span></div>}
                    {current.insurer && <div><span style={{ color: C.muted }}>Insurer: </span><span style={{ fontWeight: 600 }}>{current.insurer}</span></div>}
                    {current.amount != null && <div><span style={{ color: C.muted }}>Premium: </span><span style={{ fontWeight: 700, color: C.green }}>${Number(current.amount).toFixed(2)}</span></div>}
                    {weeksInTerm && <div><span style={{ color: C.muted }}>Total weeks: </span><span style={{ fontWeight: 600 }}>{weeksInTerm} wks</span></div>}
                    {costPerWeek && <div><span style={{ color: C.muted }}>Cost/week: </span><span style={{ fontWeight: 700, color: C.amber }}>${costPerWeek.toFixed(2)}/wk</span></div>}
                    {weeksPassed != null && !isExpired && <div><span style={{ color: C.muted }}>Weeks used: </span><span style={{ fontWeight: 600 }}>{weeksPassed} wks</span></div>}
                    {weeksRemaining != null && !isExpired && <div><span style={{ color: C.muted }}>Weeks left: </span><span style={{ fontWeight: 600, color: weeksRemaining <= 4 ? C.red : weeksRemaining <= 8 ? C.amber : C.green }}>{weeksRemaining} wks</span></div>}
                  </div>
                  {pctUsed != null && !isExpired && (
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.muted, marginBottom: 3 }}>
                        <span>Term progress</span><span>{Math.round(pctUsed * 100)}% used</span>
                      </div>
                      <div style={{ height: 6, background: C.border, borderRadius: 99 }}>
                        <div style={{ height: 6, borderRadius: 99, width: `${pctUsed * 100}%`, background: pctUsed > 0.85 ? C.red : pctUsed > 0.6 ? C.amber : car.color }} />
                      </div>
                    </div>
                  )}
                  {isExpired && <div style={{ fontSize: 11, color: C.red, fontWeight: 600 }}>⚠ This term has expired</div>}
                  {current.notes && <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>Policy: {current.notes}</div>}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
        <Stat label="Total Received" value={fmt(totRec)} color={C.green} />
        <Stat label="Total Costs" value={fmt(totCost)} color={C.red} />
        <Stat label="Net Profit" value={fmt(totNet)} color={totNet >= 0 ? C.green : C.red} />
        <Stat label="Fleet km" value={fmtKm(totKm)} color={C.cyan} />
      </div>

      {/* Projected vs received — links to Analytics */}
      {(() => {
        const p = incomeProjection(cars, weeks);
        if (!p.rows.length) return null;
        const pct = p.projected ? p.received / p.projected : 0;
        const col = pct >= 0.95 ? C.green : pct >= 0.85 ? C.amber : C.red;
        return (
          <div onClick={() => setView("analytics")} style={{ ...S.card, marginBottom: 16, cursor: "pointer", borderColor: col + "44" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>📈 Projected vs received <span style={{ color: C.muted, fontWeight: 500, fontSize: 10 }}>· all time</span></div>
              <span style={{ fontSize: 11, color: C.cyan }}>Analytics ›</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontFamily: "monospace", marginBottom: 6 }}>
              <span>{fmt(p.received)} <span style={{ color: C.muted }}>of {fmt(p.projected)}</span></span>
              <span style={{ color: col, fontWeight: 700 }}>{(pct * 100).toFixed(0)}% · gap {fmt(p.projected - p.received)}</span>
            </div>
            <div style={{ height: 6, background: C.border, borderRadius: 99 }}><div style={{ height: 6, borderRadius: 99, width: Math.min(100, pct * 100) + "%", background: col }} /></div>
          </div>
        );
      })()}

      {/* Cash Position Card — links to Cash tab */}
      {(() => {
        const totalIn    = weeks.reduce((s, w) => s + receivedOf(w), 0);
        const totalOut   = costs.reduce((s, c) => s + Number(c.amount || 0), 0)
                         + incidents.filter(i => !i.insurance_covered).reduce((s, i) => s + Number(i.repair_amount || i.quotation_amount || 0), 0);
        const totalMoved = (movements || []).filter(m => !m.repaid).reduce((s, m) => s + Number(m.amount || 0), 0);
        const cash = totalIn - totalOut - totalMoved;
        const col  = cash >= 0 ? C.green : C.red;
        return (
          <div onClick={() => setView("cash")} style={{ ...S.card, marginBottom: 16, cursor: "pointer", borderColor: col + "44", background: col + "06", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>💵 Cash at Hand</div>
              <div style={{ fontSize: 26, fontWeight: 900, color: col, fontFamily: "monospace" }}>{cash < 0 ? "-" : ""}{fmt(Math.abs(cash))}</div>
              <div style={{ fontSize: 10, color: C.muted, marginTop: 3 }}>{fmt(totalIn)} in · {fmt(totalOut)} out · {fmt(totalMoved)} moved</div>
            </div>
            <div style={{ color: C.muted, fontSize: 20 }}>›</div>
          </div>
        );
      })()}

      {/* Insights Panel */}
      {insights.length > 0 && (
        <div style={{ ...S.card, marginBottom: 16, borderColor: insights.some(i => i.level === "danger") ? C.red + "66" : insights.some(i => i.level === "warn") ? C.amber + "66" : C.green + "66" }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 16 }}>🧠</span>
            <span style={{ color: C.text }}>Fleet Insights</span>
            <span style={{ fontSize: 10, color: C.muted, marginLeft: "auto" }}>{selectedMonth === "all" ? "All time" : monthLabel(selectedMonth)}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {insights.map((ins, i) => {
              const col = ins.level === "danger" ? C.red : ins.level === "good" ? C.green : C.amber;
              const icon = ins.level === "danger" ? "⚠" : ins.level === "good" ? "✓" : "ℹ";
              return (
                <div key={i} style={{ display: "flex", gap: 10, padding: "10px 12px", background: col + "10", borderRadius: 10, borderLeft: "3px solid " + col }}>
                  <span style={{ color: col, fontSize: 14, flexShrink: 0, marginTop: 1 }}>{icon}</span>
                  <span style={{ color: C.text, fontSize: 13, lineHeight: 1.5 }}>{ins.text}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div style={{ ...S.row, marginBottom: 16 }}>
        {monthCarStats.map(({ car, totalKm, totalReceived, totalCosts, net, perKm, avgWeeklyKm, unpaidCount, unpaidAmt }) => {
          const odo = currentOdometer(car, weeks); // odometer is always true total-to-date, not month-scoped
          const maxPK = Math.max(...monthCarStats.map(s => s.perKm), 0.001);
          return (
            <div key={car.id} style={{ ...S.card, flex: 1, minWidth: 280, borderTop: "3px solid " + car.color }}>
              <div style={{ fontWeight: 700, color: car.color, fontSize: 15, marginBottom: 12 }}>{car.name}</div>
              <div style={{ ...S.row, marginBottom: 12 }}>
                <Stat label="Received" value={fmt(totalReceived)} color={C.green} small />
                <Stat label="Costs" value={fmt(totalCosts)} color={C.red} small />
                <Stat label="Net" value={fmt(net)} color={net >= 0 ? C.green : C.red} small />
              </div>
              <div style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
                  <span style={{ fontSize: 11, color: C.muted }}>Earnings per km</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: C.amber, fontFamily: "monospace" }}>{fmtRate(perKm)}</span>
                </div>
                <div style={{ height: 6, background: C.border, borderRadius: 99 }}>
                  <div style={{ height: 6, borderRadius: 99, width: `${(perKm / maxPK) * 100}%`, background: C.amber }} />
                </div>
              </div>
              <div style={{ fontSize: 12, color: C.muted, lineHeight: 2 }}>
                <div>Odometer: <strong style={{ color: C.cyan }}>{fmtKm(odo)}</strong> · Avg/wk: <strong style={{ color: C.text }}>{fmtKm(avgWeeklyKm)}</strong></div>
                {unpaidCount > 0 && <div style={{ color: C.red }}>{unpaidCount} unpaid week{unpaidCount > 1 ? "s" : ""} · {fmt(unpaidAmt)}</div>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Monthly Net Profit Trend */}
      {monthlyTrend.length >= 2 && (
        <div style={{ ...S.card, marginBottom: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14 }}>Monthly Net Profit — Last 6 Months</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 80 }}>
            {monthlyTrend.map((m, i) => {
              const maxAbs = Math.max(...monthlyTrend.map(x => Math.abs(x.net)), 1);
              const barH = Math.round((Math.abs(m.net) / maxAbs) * 64);
              const isPos = m.net >= 0;
              return (
                <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                  <div style={{ fontSize: 9, color: isPos ? C.green : C.red, fontWeight: 700, fontFamily: "monospace" }}>{m.net >= 0 ? "+" : ""}{fmt(m.net).replace("$", "")}</div>
                  <div style={{ display: "flex", alignItems: "flex-end", height: 64 }}>
                    <div style={{ width: "100%", minWidth: 24, height: Math.max(barH, 3), background: isPos ? C.green : C.red, borderRadius: isPos ? "4px 4px 0 0" : "0 0 4px 4px", opacity: 0.85 }} />
                  </div>
                  <div style={{ fontSize: 9, color: C.muted, textAlign: "center" }}>
                    {new Date(m.month + "-01").toLocaleDateString("en-GB", { month: "short" })}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 16, marginTop: 10, fontSize: 10, color: C.muted }}>
            <span style={{ color: C.green }}>▌</span> Profitable month
            <span style={{ color: C.red, marginLeft: 8 }}>▌</span> Loss month
          </div>
        </div>
      )}

      <div style={S.card}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Mileage — Last 12 Weeks</div>
        <div style={{ fontSize: 11, color: C.muted, marginBottom: 14 }}>Always shows recent trend regardless of month selected above</div>
        <WeeklyBars weeks={weeks} cars={cars} />
      </div>
    </div>
  );
}

function DailyForm({ form, setForm, cars, cfg, syncing, editingId, onSave, onCancel }) {
  return (
    <div style={{ ...S.card, maxWidth: 500, marginBottom: 20, borderColor: C.amber + "55" }}>
      <div style={{ fontWeight: 700, color: C.amber, fontSize: 15, marginBottom: 14 }}>{editingId ? "Edit Daily Record" : "Log Daily Takings"}</div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>{cfg.vehicleLabel}</label>
          <select style={S.input} value={form.carId} onChange={e => setForm(f => ({ ...f, carId: e.target.value }))}>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Date</label>
          <input type="date" style={S.input} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>Route</label>
        <input style={S.input} placeholder="e.g. Harare CBD – Chitungwiza" value={form.route || ""} onChange={e => setForm(f => ({ ...f, route: e.target.value }))} />
      </div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Daily Takings ($)</label>
          <input type="number" inputMode="numeric" style={{ ...S.input, fontSize: 18, fontWeight: 800, color: C.green }} placeholder="0.00" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Trips / Runs</label>
          <input type="number" inputMode="numeric" style={S.input} placeholder="e.g. 8" value={form.trips || ""} onChange={e => setForm(f => ({ ...f, trips: e.target.value }))} />
        </div>
      </div>
      <div style={{ ...S.row, marginBottom: 14 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Status</label>
          <div style={{ display: "flex", gap: 6 }}>
            <button style={{ ...S.btn(form.paid ? C.green : C.faint), flex: 1, color: form.paid ? "#000" : C.muted }} onClick={() => setForm(f => ({ ...f, paid: true }))}>✓ Paid</button>
            <button style={{ ...S.btn(!form.paid ? C.amber : C.faint), flex: 1, color: !form.paid ? "#000" : C.muted }} onClick={() => setForm(f => ({ ...f, paid: false }))}>Pending</button>
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Notes (optional)</label>
          <input style={S.input} placeholder="breakdown, short day..." value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        </div>
      </div>
      <div style={S.row}>
        <button style={{ ...S.btn(C.amber), flex: 1, color: "#000" }} onClick={onSave} disabled={syncing}>{syncing ? "Saving..." : editingId ? "Update" : "Save"}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

const LOAD_TYPES = ["General Cargo", "Bulk Grain", "Livestock", "Fuel / Tanker", "Building Materials", "Refrigerated Goods", "Container", "Mining Ore", "Other"];

function TripForm({ form, setForm, cars, cfg, syncing, editingId, onSave, onCancel }) {
  return (
    <div style={{ ...S.card, maxWidth: 500, marginBottom: 20, borderColor: C.red + "55" }}>
      <div style={{ fontWeight: 700, color: C.red, fontSize: 15, marginBottom: 14 }}>{editingId ? "Edit Trip" : "Log Trip"}</div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>{cfg.vehicleLabel}</label>
          <select style={S.input} value={form.carId} onChange={e => setForm(f => ({ ...f, carId: e.target.value }))}>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Date</label>
          <input type="date" style={S.input} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
        </div>
      </div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Origin</label>
          <input style={S.input} placeholder="e.g. Harare" value={form.origin || ""} onChange={e => setForm(f => ({ ...f, origin: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Destination</label>
          <input style={S.input} placeholder="e.g. Beira" value={form.destination || ""} onChange={e => setForm(f => ({ ...f, destination: e.target.value }))} />
        </div>
      </div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Load Type</label>
          <select style={S.input} value={form.loadType || ""} onChange={e => setForm(f => ({ ...f, loadType: e.target.value }))}>
            <option value="">Select load…</option>
            {LOAD_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Distance (km, optional)</label>
          <input type="number" inputMode="numeric" style={S.input} placeholder="e.g. 580" value={form.km || ""} onChange={e => setForm(f => ({ ...f, km: e.target.value }))} />
        </div>
      </div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Trip Income ($)</label>
          <input type="number" inputMode="numeric" style={{ ...S.input, fontSize: 18, fontWeight: 800, color: C.green }} placeholder="0.00" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Status</label>
          <div style={{ display: "flex", gap: 6 }}>
            <button style={{ ...S.btn(form.paid ? C.green : C.faint), flex: 1, color: form.paid ? "#000" : C.muted }} onClick={() => setForm(f => ({ ...f, paid: true }))}>✓ Paid</button>
            <button style={{ ...S.btn(!form.paid ? C.amber : C.faint), flex: 1, color: !form.paid ? "#000" : C.muted }} onClick={() => setForm(f => ({ ...f, paid: false }))}>Pending</button>
          </div>
        </div>
      </div>
      <div style={{ marginBottom: 14 }}>
        <label style={S.label}>Notes (optional)</label>
        <input style={S.input} placeholder="client, delays, border notes…" value={form.notes || ""} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
      </div>
      <div style={S.row}>
        <button style={{ ...S.btn(C.red), flex: 1, color: "#fff" }} onClick={onSave} disabled={syncing}>{syncing ? "Saving..." : editingId ? "Update Trip" : "Save Trip"}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function ContractForm({ form, setForm, cars, cfg, syncing, editingId, onSave, onCancel }) {
  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const currentMonth = new Date().toISOString().slice(0, 7); // YYYY-MM
  return (
    <div style={{ ...S.card, maxWidth: 500, marginBottom: 20, borderColor: C.green + "55" }}>
      <div style={{ fontWeight: 700, color: C.green, fontSize: 15, marginBottom: 14 }}>{editingId ? "Edit Contract" : "Log Contract Payment"}</div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>{cfg.vehicleLabel}</label>
          <select style={S.input} value={form.carId} onChange={e => setForm(f => ({ ...f, carId: e.target.value }))}>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Month</label>
          <input type="month" style={S.input} value={form.month || currentMonth} onChange={e => setForm(f => ({ ...f, month: e.target.value }))} />
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={S.label}>School Name</label>
        <input style={S.input} placeholder="e.g. Mzilikazi Primary School" value={form.school || ""} onChange={e => setForm(f => ({ ...f, school: e.target.value }))} />
      </div>
      <div style={{ ...S.row, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Learners</label>
          <input type="number" inputMode="numeric" style={S.input} placeholder="e.g. 24" value={form.learners || ""} onChange={e => setForm(f => ({ ...f, learners: e.target.value }))} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Contract Amount ($)</label>
          <input type="number" inputMode="numeric" style={{ ...S.input, fontSize: 18, fontWeight: 800, color: C.green }} placeholder="0.00" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
        </div>
      </div>
      <div style={{ ...S.row, marginBottom: 14 }}>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Status</label>
          <div style={{ display: "flex", gap: 6 }}>
            <button style={{ ...S.btn(form.paid ? C.green : C.faint), flex: 1, color: form.paid ? "#000" : C.muted }} onClick={() => setForm(f => ({ ...f, paid: true }))}>✓ Paid</button>
            <button style={{ ...S.btn(!form.paid ? C.amber : C.faint), flex: 1, color: !form.paid ? "#000" : C.muted }} onClick={() => setForm(f => ({ ...f, paid: false }))}>Pending</button>
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <label style={S.label}>Notes (optional)</label>
          <input style={S.input} placeholder="partial, late payer…" value={form.notes || ""} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        </div>
      </div>
      <div style={S.row}>
        <button style={{ ...S.btn(C.green), flex: 1, color: "#000" }} onClick={onSave} disabled={syncing}>{syncing ? "Saving..." : editingId ? "Update Contract" : "Save Contract"}</button>
        <button style={S.ghost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function Weekly({
  weeks, cars, filterCar, setFilterCar, carColor, carName, togglePaid, del, setWeeks,
  showW, setShowW, wForm, setWForm, editingWeekId, setEditingWeekId,
  activeDay, setActiveDay, syncing, blankDaily,
  onSaveWeek, onCancelWeekForm, onStartEditWeek,
  cfg, sector,
  dailyForm, setDailyForm, editingDailyId, onSaveDaily, onCancelDaily,
  tripForm, setTripForm, editingTripId, onSaveTrip, onCancelTrip,
  contractForm, setContractForm, editingContractId, onSaveContract, onCancelContract,
}) {
  const filtered = weeks.filter(w => filterCar === "all" || w.car_id === filterCar);
  const isKombi = sector === "kombi";
  const isHaulage = sector === "haulage";
  const isBus = sector === "schoolbus";
  const accentColor = isKombi ? C.amber : isHaulage ? C.red : isBus ? C.green : C.cyan;

  return (
    <div style={S.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={S.title}>{cfg ? cfg.incomeLabel : "Weekly Log"}</div>
          <div style={S.sub}>{isKombi ? "Daily takings per vehicle" : "Mileage + payment per week"}</div>
        </div>
        <div style={S.row}>
          <select style={{ ...S.input, width: "auto" }} value={filterCar} onChange={e => setFilterCar(e.target.value)}>
            <option value="all">All {cfg ? cfg.vehiclesLabel : "Cars"}</option>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button style={S.btn(accentColor)} onClick={() => {
            if (isKombi && setDailyForm) {
              setDailyForm({ carId: cars[0]?.id || "", date: today(), route: "", amount: "", trips: "", paid: true, notes: "" });
            } else if (isHaulage && setTripForm) {
              setTripForm({ carId: cars[0]?.id || "", date: today(), origin: "", destination: "", loadType: "", km: "", amount: "", paid: true, notes: "" });
            } else if (isBus && setContractForm) {
              setContractForm({ carId: cars[0]?.id || "", month: today().slice(0,7), school: "", learners: "", amount: "", paid: true, notes: "" });
            } else {
              setEditingWeekId(null); setWForm(blankDaily());
            }
            setShowW(v => !v);
          }}>+ Add {isKombi ? "Day" : isHaulage ? "Trip" : isBus ? "Contract" : "Week"}</button>
        </div>
      </div>

      {showW && isKombi && dailyForm && (
        <DailyForm form={dailyForm} setForm={setDailyForm} cars={cars} cfg={cfg || { vehicleLabel: "Car" }} syncing={syncing} editingId={editingDailyId} onSave={onSaveDaily} onCancel={onCancelDaily} />
      )}
      {showW && isHaulage && tripForm && (
        <TripForm form={tripForm} setForm={setTripForm} cars={cars} cfg={cfg || { vehicleLabel: "Truck" }} syncing={syncing} editingId={editingTripId} onSave={onSaveTrip} onCancel={onCancelTrip} />
      )}
      {showW && isBus && contractForm && (
        <ContractForm form={contractForm} setForm={setContractForm} cars={cars} cfg={cfg || { vehicleLabel: "Bus" }} syncing={syncing} editingId={editingContractId} onSave={onSaveContract} onCancel={onCancelContract} />
      )}
      {showW && !isKombi && !isHaulage && !isBus && (
        <WeekForm
          wForm={wForm} setWForm={setWForm} cars={cars}
          editingWeekId={editingWeekId} activeDay={activeDay} setActiveDay={setActiveDay}
          syncing={syncing} onSave={onSaveWeek} onCancel={onCancelWeekForm}
        />
      )}

      <div style={{ ...S.card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr>
              {isKombi ? (
                <><th style={S.th}>Date</th><th style={S.th}>{cfg?.vehicleLabel||"Kombi"}</th><th style={S.th}>Route</th><th style={S.th}>Trips</th><th style={S.th}>Takings</th><th style={S.th}>Status</th><th style={S.th}></th></>
              ) : isHaulage ? (
                <><th style={S.th}>Date</th><th style={S.th}>{cfg?.vehicleLabel||"Truck"}</th><th style={S.th}>Route</th><th style={S.th}>Load</th><th style={S.th}>Distance</th><th style={S.th}>Income</th><th style={S.th}>Status</th><th style={S.th}></th></>
              ) : isBus ? (
                <><th style={S.th}>Month</th><th style={S.th}>{cfg?.vehicleLabel||"Bus"}</th><th style={S.th}>School</th><th style={S.th}>Learners</th><th style={S.th}>Amount</th><th style={S.th}>Status</th><th style={S.th}></th></>
              ) : (
                <><th style={S.th}>Week</th><th style={S.th}>Car</th><th style={S.th}>Mileage</th><th style={S.th}>Payment</th><th style={S.th}>$/km</th><th style={S.th}>Status</th><th style={S.th}>Notes</th><th style={S.th}></th></>
              )}
            </tr>
          </thead>
          <tbody>
            {filtered.map(w => {
              // Parse notes for kombi/haulage/bus (route, trips, origin→dest, load stored in notes)
              const notesParts = (w.notes || "").split(" · ");
              const paidBtn = (
                <button onClick={() => togglePaid(w.id, w.paid)} style={{ background: w.paid ? C.green + "22" : C.amber + "22", color: w.paid ? C.green : C.amber, border: "none", borderRadius: 6, padding: "3px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                  {w.paid ? "✓ Paid" : Number(w.paid_amount) > 0 ? "Part · " + fmt(owedOf(w)) + " due" : "Pending"}
                </button>
              );
              const editDelBtns = (
                <div style={{ display: "flex", gap: 10 }}>
                  <button onClick={() => onStartEditWeek(w)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13 }} title="Edit">✎</button>
                  <button onClick={() => del("weeks", w.id, setWeeks)} style={{ background: "none", border: "none", color: C.border, cursor: "pointer" }} title="Delete">✕</button>
                </div>
              );
              if (isKombi) {
                const route = notesParts[0] || "—";
                const trips = notesParts.find(p => p.includes("trips")) || "—";
                return (
                  <tr key={w.id} onMouseEnter={e => e.currentTarget.style.background = C.faint} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <td style={{ ...S.td, color: "#f8fafc", fontWeight: 600 }}>{w.week_start}</td>
                    <td style={S.td}><span style={{ color: carColor(w.car_id), fontWeight: 600 }}>{carName(w.car_id)}</span></td>
                    <td style={{ ...S.td, color: C.muted }}>{route}</td>
                    <td style={{ ...S.td, color: C.muted }}>{trips}</td>
                    <td style={{ ...S.td, fontFamily: "monospace", color: C.green, fontWeight: 700 }}>{fmt(w.amount)}</td>
                    <td style={S.td}>{paidBtn}</td>
                    <td style={S.td}>{editDelBtns}</td>
                  </tr>
                );
              }
              if (isHaulage) {
                // notes format: "Origin → Dest · LoadType · Xkm · notes"
                const routePart = notesParts[0] || "—";
                const loadPart = notesParts[1] || "—";
                const distPart = notesParts[2] || "";
                const kmNum = Number((distPart.match(/\d+/) || [])[0] || 0);
                return (
                  <tr key={w.id} onMouseEnter={e => e.currentTarget.style.background = C.faint} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <td style={{ ...S.td, color: "#f8fafc", fontWeight: 600 }}>{w.week_start}</td>
                    <td style={S.td}><span style={{ color: carColor(w.car_id), fontWeight: 600 }}>{carName(w.car_id)}</span></td>
                    <td style={{ ...S.td, color: C.muted, maxWidth: 140 }}>{routePart}</td>
                    <td style={{ ...S.td, color: C.muted }}>{loadPart}</td>
                    <td style={{ ...S.td, fontFamily: "monospace", color: C.cyan }}>{kmNum > 0 ? fmtKm(kmNum) : "—"}</td>
                    <td style={{ ...S.td, fontFamily: "monospace", color: C.green, fontWeight: 700 }}>{fmt(w.amount)}</td>
                    <td style={S.td}>{paidBtn}</td>
                    <td style={S.td}>{editDelBtns}</td>
                  </tr>
                );
              }
              if (isBus) {
                // notes format: "SchoolName · Xlearners · notes"
                const school = notesParts[0] || "—";
                const learnersStr = notesParts[1] || "";
                const month = w.week_start ? w.week_start.slice(0, 7) : "—";
                return (
                  <tr key={w.id} onMouseEnter={e => e.currentTarget.style.background = C.faint} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <td style={{ ...S.td, color: "#f8fafc", fontWeight: 600 }}>{month}</td>
                    <td style={S.td}><span style={{ color: carColor(w.car_id), fontWeight: 600 }}>{carName(w.car_id)}</span></td>
                    <td style={{ ...S.td, color: C.muted }}>{school}</td>
                    <td style={{ ...S.td, color: C.muted }}>{learnersStr || "—"}</td>
                    <td style={{ ...S.td, fontFamily: "monospace", color: C.green, fontWeight: 700 }}>{fmt(w.amount)}</td>
                    <td style={S.td}>{paidBtn}</td>
                    <td style={S.td}>{editDelBtns}</td>
                  </tr>
                );
              }
              // Default: ride-hailing
              const pk = w.km > 0 ? w.amount / w.km : 0;
              return (
                <tr key={w.id} onMouseEnter={e => e.currentTarget.style.background = C.faint} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                  <td style={{ ...S.td, color: "#f8fafc", fontWeight: 600 }}>{fmtWeekRange(w.week_start, w.week_end)}</td>
                  <td style={S.td}><span style={{ color: carColor(w.car_id), fontWeight: 600 }}>{carName(w.car_id)}</span></td>
                  <td style={{ ...S.td, fontFamily: "monospace", color: C.cyan }}>{fmtKm(w.km)}</td>
                  <td style={{ ...S.td, fontFamily: "monospace", color: C.green, fontWeight: 700 }}>{fmt(w.amount)}</td>
                  <td style={{ ...S.td, fontFamily: "monospace", color: C.amber }}>{pk > 0 ? fmtRate(pk) : "—"}</td>
                  <td style={S.td}>{paidBtn}</td>
                  <td style={{ ...S.td, color: C.muted, maxWidth: 140 }}>{w.notes}</td>
                  <td style={S.td}>{editDelBtns}</td>
                </tr>
              );
            })}
          </tbody>
          {filtered.length > 0 && (() => {
            const tk = filtered.reduce((s, w) => s + Number(w.km), 0);
            const ta = filtered.reduce((s, w) => s + receivedOf(w), 0);
            const colSpanExtra = isHaulage ? 8 : (isKombi || isBus) ? 7 : 8;
            return (
              <tfoot>
                <tr style={{ background: C.faint }}>
                  <td style={{ ...S.td, fontWeight: 700 }} colSpan={2}>
                    Totals ({filtered.length} {isKombi ? "days" : isHaulage ? "trips" : isBus ? "contracts" : "weeks"})
                  </td>
                  {isHaulage && <td style={{ ...S.td }} colSpan={2} />}
                  {(isKombi || isBus) && <td style={{ ...S.td }} colSpan={2} />}
                  {!isKombi && !isBus && !isHaulage && <td style={{ ...S.td, fontFamily: "monospace", color: C.cyan, fontWeight: 700 }}>{fmtKm(tk)}</td>}
                  <td style={{ ...S.td, fontFamily: "monospace", color: C.green, fontWeight: 700 }}>{fmt(ta)}</td>
                  {!isKombi && !isBus && !isHaulage && <td style={{ ...S.td, fontFamily: "monospace", color: C.amber, fontWeight: 700 }}>{tk > 0 ? fmtRate(ta / tk) : "—"}</td>}
                  <td colSpan={isHaulage ? 2 : 2} />
                </tr>
              </tfoot>
            );
          })()}
        </table>
      </div>
    </div>
  );
}

function Analytics({ cars, weeks, costs, incidents, docs, setView }) {
  const t = today();
  const HORIZON = 16;

  const proj = useMemo(() => incomeProjection(cars, weeks), [cars, weeks]);

  // Per-car profitability, cost mix and repair rate
  const perCar = useMemo(() => cars.map(car => {
    const cw = weeks.filter(w => w.car_id === car.id);
    if (!cw.length) return null;
    const cc = costs.filter(c => c.car_id === car.id);
    const first = cw.reduce((m, w) => (w.week_start < m ? w.week_start : m), cw[0].week_start);
    const wksElapsed = Math.max(1, dayDiff(first, t) / 7);
    const received = cw.reduce((s, w) => s + receivedOf(w), 0);
    const km = cw.reduce((s, w) => s + Number(w.km || 0), 0);
    const buckets = {};
    cc.forEach(c => { const b = costBucket(c); buckets[b] = (buckets[b] || 0) + Number(c.amount || 0); });
    const totalCosts = Object.values(buckets).reduce((a, b) => a + b, 0);
    const net = received - totalCosts;
    const inc = incidents.filter(i => i.car_id === car.id);
    const repairs = buckets["Repairs"] || 0;
    return {
      car, received, km, buckets, totalCosts, net, wksElapsed,
      margin: received ? net / received : 0,
      netPerWeek: net / wksElapsed,
      costPerWeek: totalCosts / wksElapsed,
      costPerKm: km ? totalCosts / km : 0,
      repairPerWeek: repairs / wksElapsed,
      repairPer1000: km ? (repairs / km) * 1000 : 0,
      incidents: inc.length,
      insurerPaid: inc.filter(i => i.insurance_covered).length,
      insurerPaidAmt: inc.filter(i => i.insurance_covered).reduce((s, i) => s + Number(i.repair_amount || i.quotation_amount || 0), 0),
      rate: Number(car.weekly_rate) || 130,
    };
  }).filter(Boolean), [cars, weeks, costs, incidents]);

  // 16-week look-ahead: projected income against known/likely costs, placed on the week they fall due
  const forecast = useMemo(() => {
    const start = mondayOf(t);
    const bks = Array.from({ length: HORIZON }, (_, i) => ({ start: addDays(start, i * 7), end: addDays(start, i * 7 + 6), items: [], income: 0, buffer: 0 }));
    const place = (date, item) => {
      const d = dayDiff(start, date);
      const idx = d < 0 ? 0 : Math.floor(d / 7);
      if (idx < HORIZON) bks[idx].items.push({ ...item, overdue: !!item.overdue || d < 0 });
    };
    const rateSum = cars.reduce((s, c) => s + (Number(c.weekly_rate) || 130), 0);
    const allServ = costs.filter(c => costBucket(c) === "Servicing" && /oil|routine|mainten|mantain|service/i.test(c.notes || "") && !/align/i.test(c.notes || ""));
    const avg = arr => (arr.length ? arr.reduce((s, c) => s + Number(c.amount), 0) / arr.length : null);
    const fleetServiceAvg = avg(allServ);

    cars.forEach(car => {
      const cw = weeks.filter(w => w.car_id === car.id).sort((a, b) => b.week_start.localeCompare(a.week_start));
      const pc = perCar.find(p => p.car.id === car.id);
      bks.forEach(b => { b.income += Number(car.weekly_rate) || 130; b.buffer += pc ? pc.repairPerWeek : 0; });

      // Insurance renewals (repeat each term across the horizon)
      const ins = docs.filter(d => d.car_id === car.id && d.type.includes("Insurance")).sort((a, b) => b.expiry.localeCompare(a.expiry));
      if (ins.length) {
        const cur = ins[0];
        const withAmt = ins.find(d => Number(d.amount) > 0);
        const insCosts = costs.filter(c => c.car_id === car.id && costBucket(c) === "Insurance" && !c.derived);
        const premium = withAmt ? Number(withAmt.amount) : avg(insCosts);
        const term = cur.start_date ? Math.max(30, dayDiff(cur.start_date, cur.expiry)) : 120;
        let due = cur.expiry;
        for (let k = 0; k < 4 && dayDiff(start, due) < HORIZON * 7; k++) {
          place(due, { kind: "insurance", label: car.name + " insurance renewal", amount: premium, est: true });
          due = addDays(due, term);
        }
      }

      // Licence / roadworthy renewals
      const latest = {};
      docs.filter(d => d.car_id === car.id && !d.type.includes("Insurance")).forEach(d => { if (!latest[d.type] || d.expiry > latest[d.type].expiry) latest[d.type] = d; });
      Object.values(latest).forEach(d => {
        if (dayDiff(start, d.expiry) < HORIZON * 7) place(d.expiry, { kind: "doc", label: car.name + " " + d.type, amount: d.amount ? Number(d.amount) : null, est: true });
      });

      // Km-based servicing, projected from recent weekly mileage
      const recent = cw.slice(0, 8);
      const wkKm = recent.length ? Math.max(100, recent.reduce((s, w) => s + Number(w.km || 0), 0) / recent.length) : 600;
      const odo = currentOdometer(car, weeks);
      const carServ = avg(allServ.filter(c => c.car_id === car.id));
      (car.alerts || []).forEach(a => {
        const remaining = a.intervalKm - (odo - a.lastDoneKm);
        const first = remaining <= 0 ? 0 : Math.round((remaining / wkKm) * 7);
        const cycle = Math.max(7, Math.round((a.intervalKm / wkKm) * 7));
        for (let k = 0; k < 4; k++) {
          const date = addDays(t, first + k * cycle);
          if (dayDiff(start, date) >= HORIZON * 7) break;
          place(date, { kind: "service", label: car.name + " " + a.label, amount: carServ ?? fleetServiceAvg, est: true, overdue: k === 0 && remaining <= 0 });
        }
      });
    });
    bks.forEach(b => { b.planned = b.items.reduce((s, i) => s + (i.amount || 0), 0); b.net = b.income - b.planned - b.buffer; });
    return bks;
  }, [cars, weeks, costs, docs, perCar]);

  const fcIncome = forecast.reduce((s, b) => s + b.income, 0);
  const fcPlanned = forecast.reduce((s, b) => s + b.planned, 0);
  const fcBuffer = forecast.reduce((s, b) => s + b.buffer, 0);
  const heaviest = forecast.reduce((m, b) => (b.planned > (m?.planned || 0) ? b : m), null);

  const pctStr = n => (n * 100).toFixed(0) + "%";
  const money = n => (n < 0 ? "−" : "") + fmt(Math.abs(n));
  // ── Plain-language findings, generated from the live data ──
  const [showAllFindings, setShowAllFindings] = useState(false);
  const findings = useMemo(() => {
    const out = [];
    const add = (sev, title, body, action, carId) => out.push({ sev, title, body, action, carId });
    const rankOf = { head: -1, red: 0, amber: 1, info: 2, good: 3 };
    const isLate = w => /late|pending/i.test(w.notes || "");
    const wkKmOf = cw => { const r = cw.slice(0, 8); return r.length ? Math.max(100, r.reduce((s, w) => s + Number(w.km || 0), 0) / r.length) : 600; };
    const fleetNetPerWeek = perCar.reduce((s, p) => s + p.netPerWeek, 0);
    const fleetRate = perCar.reduce((s, p) => s + p.rate, 0);
    const fcNet = fcIncome - fcPlanned - fcBuffer;

    // Bottom line
    add("head", `Running the fleet nets about ${fmt(fleetNetPerWeek)} a week (≈ ${fmt(fleetNetPerWeek * 52 / 12)} a month)`,
      `That is after every cost on record, against ${fmt(fleetRate)} a week of rental income. Over the next ${HORIZON} weeks the outlook is ${money(fcNet)} net, after ${fmt(fcPlanned)} of known bills and a ${fmt(fcBuffer)} repair buffer.`,
      null);

    // Money not collected
    const gap = proj.projected - proj.received;
    const pct = proj.projected ? proj.received / proj.projected : 1;
    if (gap > 1) {
      const parts = [];
      if (proj.unpaid > 0) parts.push(`${fmt(proj.unpaid)} on weeks marked unpaid`);
      if (proj.short > 0) parts.push(`${fmt(proj.short)} from short-paid weeks`);
      if (proj.missing > 0) parts.push(`${fmt(proj.missing)} from weeks with no entry`);
      add(pct < 0.93 ? "amber" : pct >= 0.97 ? "good" : "info",
        `${pctStr(pct)} of expected rent has been collected — ${fmt(gap)} short`,
        parts.join(", ") + ".",
        proj.missing >= 100 ? "Log the missing weeks (WhatsApp cash announcements are the quickest source) so this number is honest." : null);
    }

    // Downtime cost (discounted weeks with a reason)
    let downtime = 0, downWeeks = 0;
    weeks.forEach(w => {
      const car = cars.find(c => c.id === w.car_id); const rate = Number(car?.weekly_rate) || 130;
      if (Number(w.amount) > 0 && Number(w.amount) < rate && /lost|repair|service|off the road|breakdown|down/i.test(w.notes || "")) { downtime += rate - Number(w.amount); downWeeks++; }
    });
    if (downWeeks >= 2) add("info", `Downtime has cost you ${fmt(downtime)} in ${downWeeks} discounted weeks`,
      "These are weeks where you charged less because the car was off the road for service or repairs. Cars that break down less earn more — it is the hidden cost of repairs on top of the repair bill.", null);

    perCar.forEach(p => {
      const car = p.car;
      const cw = weeks.filter(w => w.car_id === car.id).sort((a, b) => b.week_start.localeCompare(a.week_start));
      const last8 = cw.slice(0, 8);
      const wkKm = wkKmOf(cw);
      const odo = currentOdometer(car, weeks);

      // Money owed and payment behaviour
      const owedWeeks = cw.filter(w => !w.paid);
      const owed = owedWeeks.reduce((s, w) => s + owedOf(w), 0);
      if (owed > 0) add("red", `${car.name} owes you ${fmt(owed)}`,
        `Unpaid on ${owedWeeks.map(w => shortDate(w.week_start)).join(", ")}. Balances that roll forward tend to be the ones that never get paid.`,
        "Collect it on the next cash day, before it becomes a second week behind.", car.id);
      const lateN = last8.filter(isLate).length;
      if (last8.length >= 6) {
        if (lateN >= 3) add("amber", `${car.name}'s driver paid late or part-paid in ${lateN} of the last ${last8.length} weeks`,
          "A pattern, not a one-off. Late weeks are where income goes missing from the records and where arguments start.", "Set one fixed cash day and time and stick to it; a written warning has more weight when it cites the pattern.", car.id);
        else if (lateN === 0) add("good", `${car.name} has paid cleanly for ${last8.length} weeks straight`, "No late or pending notes on any recent week.", null, car.id);
      }

      // Measured lateness (only weeks entered with a "Paid on" date)
      const lag = cw.filter(w => w.paid && w.paid_on && w.week_end).slice(0, 8).map(w => Math.max(0, dayDiff(w.week_end, w.paid_on)));
      if (lag.length >= 3) {
        const avgLag = lag.reduce((a, b) => a + b, 0) / lag.length;
        if (avgLag >= 2) add("amber", `${car.name} pays on average ${avgLag.toFixed(1)} days after the week ends (last ${lag.length} dated weeks)`,
          `Slowest: ${Math.max(...lag)} days. Every day of delay is money you are fronting for costs.`, "Agree a fixed cash day and hold to it.", car.id);
      }

      // Mileage trend
      const recent = cw.slice(0, 4), prev = cw.slice(4, 12);
      if (recent.length === 4 && prev.length >= 4) {
        const a = recent.reduce((s, w) => s + Number(w.km || 0), 0) / 4;
        const b = prev.reduce((s, w) => s + Number(w.km || 0), 0) / prev.length;
        if (b > 200 && Math.abs(a / b - 1) >= 0.25) {
          const down = a < b;
          add("info", `${car.name} mileage is ${down ? "down" : "up"} ${Math.abs(Math.round((a / b - 1) * 100))}% over the last 4 weeks (${Math.round(a)} vs ${Math.round(b)} km/wk)`,
            down ? "Less driving means less income for the driver, which is when payments start slipping, or the car is spending time off the road." : "More driving than usual: more income for the driver, but also faster wear and an earlier service.",
            down ? "Worth a quick check on why." : null, car.id);
        }
      }

      // Repair spike vs this car's own normal
      const since = addDays(t, -56);
      const recentRep = costs.filter(c => c.car_id === car.id && costBucket(c) === "Repairs" && (c.date || "") >= since).reduce((s, c) => s + Number(c.amount || 0), 0);
      const usual = p.repairPerWeek * 8;
      if (recentRep >= 100 && recentRep > usual * 2) add(odo > 120000 ? "amber" : "info", `Repairs on ${car.name} ran ${(recentRep / Math.max(1, usual)).toFixed(1)}× normal in the last 8 weeks (${fmt(recentRep)} vs a usual ${fmt(usual)})`,
        odo > 120000 ? `At about ${Math.round(odo).toLocaleString()} km the car is in its wear-parts years, so expect more of this.` : `A cluster of fixes at once (${Math.round(odo).toLocaleString()} km on the clock). On a younger car this is usually a one-off, not a trend.`,
        odo > 120000 ? "Keep a repair fund of roughly " + fmt(Math.max(p.repairPerWeek * 1.5, 10)) + " a week for this car." : null, car.id);

      // Cost drag
      const top = Object.entries(p.buckets).sort((a, b) => b[1] - a[1])[0];
      if (top && p.totalCosts > 0) add("info", `${car.name}: ${top[0]} is the biggest cost (${fmt(top[1])}, ${pctStr(top[1] / p.totalCosts)} of its ${fmt(p.totalCosts)})`,
        `It nets ${fmt(p.netPerWeek)} a week, a ${pctStr(p.margin)} margin, which is ${p.margin >= 0.4 ? "healthy" : p.margin >= 0.2 ? "one to watch" : "weak"}. Running cost is ${fmt(p.costPerWeek)} a week, or ${(p.costPerKm * 100).toFixed(1)}c per km.`, null, car.id);

      // Insurer absorbed damage
      if (p.insurerPaid > 0 && p.insurerPaidAmt > 0) add("good", `Insurance absorbed ${fmt(p.insurerPaidAmt)} of damage on ${car.name}`,
        "That repair is not counted in your costs. The premium is, so it is working as intended.", null, car.id);

      // Oil service ETA
      (car.alerts || []).filter(a => /oil/i.test(a.label)).forEach(a => {
        const remaining = a.intervalKm - (odo - a.lastDoneKm);
        const days = Math.round(remaining / wkKm * 7);
        if (remaining <= 0) add("red", `${car.name} is ${Math.round(-remaining).toLocaleString()} km past its ${a.label} service`, "Book it now; this is the cheapest repair you can avoid.", null, car.id);
        else if (days <= 60) add("amber", `${car.name} needs ${a.label} in about ${days} days (around ${shortDate(addDays(t, days))})`,
          `${Math.round(remaining).toLocaleString()} km to go at roughly ${Math.round(wkKm)} km a week.`, "Plan the visit with the mechanic; log the cost and the counter resets itself.", car.id);
      });
    });

    // Cross-car repair rate
    const withKm = perCar.filter(p => p.km > 2000);
    if (withKm.length >= 2) {
      const sorted = [...withKm].sort((a, b) => b.repairPer1000 - a.repairPer1000);
      const hi = sorted[0], lo = sorted[sorted.length - 1];
      if (lo.repairPer1000 > 0 && hi.repairPer1000 / lo.repairPer1000 >= 1.5 && hi.repairPer1000 > 20) add("amber",
        `${hi.car.name} costs ${(hi.repairPer1000 / lo.repairPer1000).toFixed(1)}× more to keep on the road than ${lo.car.name}`,
        `${fmt(hi.repairPer1000)} of repairs per 1,000 km against ${fmt(lo.repairPer1000)}. If the gap keeps widening, this is the car to sell or replace first.`, null, hi.car.id);
    }

    // Cash crunch ahead
    if (heaviest && heaviest.planned > 0) {
      const tbc = heaviest.items.filter(i => !i.amount).length;
      add(heaviest.planned > heaviest.income * 0.6 ? "amber" : "info",
        `Heaviest bill week: ${shortDate(heaviest.start)} – ${shortDate(heaviest.end)}, ${fmt(heaviest.planned)} due${tbc ? " plus " + tbc + " bill(s) with no amount yet" : ""}`,
        heaviest.items.map(i => i.label + (i.amount ? " " + fmt(i.amount) : " (amount TBC)")).join("; ") + ".",
        `Set aside about ${fmt((fcPlanned + fcBuffer) / HORIZON)} a week from now so it never hits as a surprise.`);
    }

    // Documents about to lapse
    const latestDoc = {};
    docs.forEach(d => { const k = d.car_id + "|" + (d.type.includes("Insurance") ? "Insurance" : d.type); if (!latestDoc[k] || d.expiry > latestDoc[k].expiry) latestDoc[k] = d; });
    Object.values(latestDoc).forEach(d => {
      const left = dayDiff(t, d.expiry); const car = cars.find(c => c.id === d.car_id);
      if (!car) return;
      if (left < 0) add("red", `${car.name} ${d.type} expired ${-left} days ago`, "Driving uninsured or unlicensed risks fines and voids any claim.", "Renew it, then log it in Docs.", car.id);
      else if (left <= 30) add("amber", `${car.name} ${d.type} expires in ${left} days (${shortDate(d.expiry)})`, "", "Renew it, then log it in Docs.", car.id);
    });

    return out.map((f, i) => ({ ...f, i })).sort((a, b) => rankOf[a.sev] - rankOf[b.sev] || a.i - b.i);
  }, [cars, weeks, costs, docs, incidents, perCar, proj, forecast]);

  const label = { fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 };
  const bucketColors = { Insurance: C.amber, Servicing: C.cyan, Repairs: C.red, Accessories: C.purple, "Licences & docs": C.green, Other: C.muted };

  if (!perCar.length) return <div style={S.page}><div style={S.title}>Insights</div><div style={{ ...S.card, color: C.muted }}>Log some weeks and costs first — insights build from your data.</div></div>;

  return (
    <div style={S.page}>
      <div style={{ marginBottom: 16 }}>
        <div style={S.title}>Insights</div>
        <div style={S.sub}>What the data says, then the numbers · all time to {shortDate(t)}</div>
      </div>

      {/* 0. Findings */}
      <div style={{ ...S.card, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10 }}>What the data says</div>
        {(showAllFindings ? findings : findings.slice(0, 7)).map(f => {
          const col = { head: C.cyan, red: C.red, amber: C.amber, info: C.muted, good: C.green }[f.sev];
          const car = f.carId && cars.find(c => c.id === f.carId);
          return (
            <div key={f.i} style={{ borderLeft: `3px solid ${col}`, paddingLeft: 12, marginBottom: 14 }}>
              <div style={{ fontWeight: 700, fontSize: f.sev === "head" ? 15 : 13, lineHeight: 1.35, color: f.sev === "head" ? C.cyan : undefined }}>{f.title}</div>
              {f.body && <div style={{ fontSize: 12, color: C.muted, marginTop: 3, lineHeight: 1.5 }}>{f.body}</div>}
              {f.action && <div style={{ fontSize: 12, marginTop: 4, color: col === C.muted ? C.cyan : col }}>→ {f.action}</div>}
            </div>
          );
        })}
        {findings.length > 7 && (
          <button onClick={() => setShowAllFindings(v => !v)} style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.muted, borderRadius: 8, padding: "6px 14px", fontSize: 12, cursor: "pointer" }}>
            {showAllFindings ? "Show fewer" : `Show ${findings.length - 7} more`}
          </button>
        )}
      </div>

      {/* 1. Projected vs received */}
      <div style={{ ...S.card, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 2 }}>Projected vs received income</div>
        <div style={{ fontSize: 11, color: C.muted, marginBottom: 12 }}>Projected = weekly rate × full weeks since each car's first logged week</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 14 }}>
          <div><div style={label}>Projected</div><div style={{ fontWeight: 800, fontSize: 18, fontFamily: "monospace" }}>{fmt(proj.projected)}</div></div>
          <div><div style={label}>Received</div><div style={{ fontWeight: 800, fontSize: 18, fontFamily: "monospace", color: C.green }}>{fmt(proj.received)}</div></div>
          <div><div style={label}>Gap</div><div style={{ fontWeight: 800, fontSize: 18, fontFamily: "monospace", color: C.red }}>{fmt(proj.projected - proj.received)}</div></div>
        </div>
        {proj.rows.map(r => (
          <div key={r.car.id} style={{ borderLeft: `3px solid ${r.car.color}`, paddingLeft: 12, marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
              <span style={{ fontWeight: 700, color: r.car.color }}>{r.car.name} <span style={{ color: C.muted, fontWeight: 500, fontSize: 11 }}>· {fmt(r.rate)}/wk × {r.weeksElapsed} wks</span></span>
              <span style={{ fontFamily: "monospace", fontSize: 12 }}>{fmt(r.received)} <span style={{ color: C.muted }}>of {fmt(r.projected)}</span></span>
            </div>
            <div style={{ height: 6, background: C.border, borderRadius: 99, marginBottom: 6 }}>
              <div style={{ height: 6, borderRadius: 99, width: Math.min(100, r.pct * 100) + "%", background: r.pct >= 0.95 ? C.green : r.pct >= 0.85 ? C.amber : C.red }} />
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11, color: C.muted }}>
              <span>{pctStr(r.pct)} collected</span>
              {r.unpaid > 0 && <span style={{ color: C.red }}>Unpaid {fmt(r.unpaid)}</span>}
              {r.short > 0 && <span style={{ color: C.amber }}>Short-paid {fmt(r.short)}</span>}
              {r.missing > 0 && <span style={{ color: C.amber }}>Missing / not logged {fmt(r.missing)}</span>}
            </div>
          </div>
        ))}
      </div>

      {/* 2. Profitability */}
      <div style={{ fontWeight: 700, fontSize: 13, margin: "20px 0 8px" }}>Is each car profitable?</div>
      {perCar.map(p => {
        const verdict = p.margin >= 0.4 ? ["Healthy", C.green] : p.margin >= 0.2 ? ["Watch", C.amber] : ["Weak", C.red];
        return (
          <div key={p.car.id} style={{ ...S.card, marginBottom: 12, borderLeft: `4px solid ${p.car.color}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontWeight: 700, color: p.car.color, fontSize: 14 }}>{p.car.name}</div>
              <span style={{ background: verdict[1] + "22", color: verdict[1], borderRadius: 99, padding: "2px 10px", fontSize: 11, fontWeight: 700 }}>{verdict[0]} · {pctStr(p.margin)} margin</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 14px", marginBottom: 12 }}>
              <div><div style={label}>Net profit</div><div style={{ fontWeight: 800, fontSize: 16, fontFamily: "monospace", color: p.net >= 0 ? C.green : C.red }}>{money(p.net)}</div></div>
              <div><div style={label}>Net / week</div><div style={{ fontWeight: 700, fontSize: 16, fontFamily: "monospace" }}>{money(p.netPerWeek)}</div></div>
              <div><div style={label}>Running cost / week</div><div style={{ fontWeight: 600, fontSize: 13, fontFamily: "monospace" }}>{fmt(p.costPerWeek)} <span style={{ color: C.muted, fontSize: 11 }}>vs {fmt(p.rate)} rate</span></div></div>
              <div><div style={label}>Cost per km</div><div style={{ fontWeight: 600, fontSize: 13, fontFamily: "monospace" }}>{fmtRate(p.costPerKm)}</div></div>
              <div><div style={label}>Repairs / 1,000 km</div><div style={{ fontWeight: 600, fontSize: 13, fontFamily: "monospace" }}>{fmt(p.repairPer1000)}</div></div>
              <div><div style={label}>Damage incidents</div><div style={{ fontWeight: 600, fontSize: 13 }}>{p.incidents}{p.insurerPaid > 0 && <span style={{ color: C.green, fontSize: 11 }}> · {p.insurerPaid} insurer-paid ({fmt(p.insurerPaidAmt)})</span>}</div></div>
            </div>
            <div style={{ ...label, marginBottom: 6 }}>Where the money went</div>
            {Object.entries(p.buckets).sort((a, b) => b[1] - a[1]).map(([b, amt]) => (
              <div key={b} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, fontSize: 11 }}>
                <span style={{ width: 92, color: C.muted }}>{b}</span>
                <div style={{ flex: 1, height: 6, background: C.border, borderRadius: 99 }}>
                  <div style={{ height: 6, borderRadius: 99, width: (p.totalCosts ? (amt / p.totalCosts) * 100 : 0) + "%", background: bucketColors[b] || C.muted }} />
                </div>
                <span style={{ width: 64, textAlign: "right", fontFamily: "monospace" }}>{fmt(amt)}</span>
              </div>
            ))}
          </div>
        );
      })}
      <div style={{ fontSize: 10, color: C.muted, marginBottom: 8 }}>Costs are auto-grouped from your category and notes. Fuel and depreciation aren't tracked, so true profit is somewhat lower.</div>

      {/* 3. Look-ahead */}
      <div style={{ fontWeight: 700, fontSize: 13, margin: "20px 0 8px" }}>Next {HORIZON} weeks — projected income vs likely costs</div>
      <div style={{ ...S.card, marginBottom: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 14px" }}>
          <div><div style={label}>Projected income</div><div style={{ fontWeight: 800, fontSize: 16, fontFamily: "monospace", color: C.green }}>{fmt(fcIncome)}</div></div>
          <div><div style={label}>Planned costs</div><div style={{ fontWeight: 800, fontSize: 16, fontFamily: "monospace", color: C.amber }}>{fmt(fcPlanned)}</div></div>
          <div><div style={label}>Repair buffer</div><div style={{ fontWeight: 700, fontSize: 14, fontFamily: "monospace", color: C.muted }}>{fmt(fcBuffer)}</div></div>
          <div><div style={label}>Projected net</div><div style={{ fontWeight: 800, fontSize: 16, fontFamily: "monospace", color: fcIncome - fcPlanned - fcBuffer >= 0 ? C.green : C.red }}>{money(fcIncome - fcPlanned - fcBuffer)}</div></div>
        </div>
        {heaviest && heaviest.planned > 0 && <div style={{ fontSize: 11, color: C.muted, marginTop: 10 }}>Heaviest week: {shortDate(heaviest.start)}–{shortDate(heaviest.end)} with {fmt(heaviest.planned)} due. Repair buffer = what repairs have averaged per week so far.</div>}
      </div>
      {forecast.map(b => (
        <div key={b.start} style={{ ...S.card, marginBottom: 8, padding: "10px 12px", borderLeft: `3px solid ${b.planned > 0 ? C.amber : C.border}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 12 }}>
            <span style={{ fontWeight: 700 }}>{shortDate(b.start)} – {shortDate(b.end)}{b.start === mondayOf(t) && <span style={{ color: C.cyan, fontSize: 10, marginLeft: 6 }}>THIS WEEK</span>}</span>
            <span style={{ fontFamily: "monospace", fontWeight: 700, color: b.net >= 0 ? C.green : C.red }}>{money(b.net)} net</span>
          </div>
          <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>Income {fmt(b.income)}{b.planned > 0 ? " · planned −" + fmt(b.planned) : ""} · buffer −{fmt(b.buffer)}</div>
          {b.items.map((i, idx) => {
            const col = i.kind === "insurance" ? C.amber : i.kind === "service" ? C.cyan : C.purple;
            return (
              <div key={idx} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginTop: 4, color: col }}>
                <span>{i.kind === "insurance" ? "🛡️" : i.kind === "service" ? "🔧" : "📋"} {i.label}{i.overdue && <b style={{ color: C.red }}> · overdue</b>}</span>
                <span style={{ fontFamily: "monospace" }}>{i.amount != null ? "~" + fmt(i.amount) : "amount TBC"}</span>
              </div>
            );
          })}
        </div>
      ))}
      <div style={{ fontSize: 10, color: C.muted, marginTop: 4 }}>Insurance repeats each term at the last premium; services are timed from recent weekly km and priced at your average past service. Estimates only.</div>
    </div>
  );
}

function Costs({
  costs, cars, filterCar, setFilterCar, carColor, carName, del, setCosts,
  showC, setShowC, cForm, setCForm, editingCostId, setEditingCostId,
  syncing, blankCost, onSaveCost, onCancelCostForm, onStartEditCost,
}) {
  const filtered = costs.filter(c => filterCar === "all" || c.car_id === filterCar);
  const total = filtered.reduce((s, c) => s + Number(c.amount), 0);

  return (
    <div style={S.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
        <div><div style={S.title}>Costs</div><div style={S.sub}>What you spend · <strong style={{ color: C.red }}>{fmt(total)}</strong></div></div>
        <div style={S.row}>
          <select style={{ ...S.input, width: "auto" }} value={filterCar} onChange={e => setFilterCar(e.target.value)}>
            <option value="all">All Cars</option>
            {cars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button style={S.btn(C.red)} onClick={() => { setEditingCostId(null); setCForm(blankCost); setShowC(v => !v); }}>+ Add Cost</button>
        </div>
      </div>

      {showC && (
        <CostForm
          cForm={cForm} setCForm={setCForm} cars={cars}
          editingCostId={editingCostId} syncing={syncing}
          onSave={onSaveCost} onCancel={onCancelCostForm}
        />
      )}

      <div style={{ ...S.card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr><th style={S.th}>Date</th><th style={S.th}>Car</th><th style={S.th}>Amount</th><th style={S.th}>Category</th><th style={S.th}>Description</th><th style={S.th}></th></tr></thead>
          <tbody>
            {filtered.map(c => (
              <tr key={c.id} onMouseEnter={e => e.currentTarget.style.background = C.faint} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                <td style={{ ...S.td, color: "#f8fafc" }}>{c.date}</td>
                <td style={S.td}><span style={{ color: carColor(c.car_id), fontWeight: 600 }}>{carName(c.car_id)}</span></td>
                <td style={{ ...S.td, color: C.red, fontWeight: 700, fontFamily: "monospace" }}>{fmt(c.amount)}</td>
                <td style={S.td}><span style={{ background: C.faint, borderRadius: 6, padding: "2px 8px", fontSize: 11 }}>{c.category}</span></td>
                <td style={{ ...S.td, color: C.muted }}>{c.notes}</td>
                <td style={S.td}>
                  {c.derived ? <span style={{ fontSize: 10, color: C.muted, whiteSpace: "nowrap" }} title="Entered in Docs — edit it there">from Docs</span> : (
                  <div style={{ display: "flex", gap: 10 }}>
                    <button onClick={() => onStartEditCost(c)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13 }} title="Edit">✎</button>
                    <button onClick={() => del("costs", c.id, setCosts)} style={{ background: "none", border: "none", color: C.border, cursor: "pointer" }} title="Delete">✕</button>
                  </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Maintenance({
  cars, weeks, markDone, serviceRecords,
  showServiceForm, setShowServiceForm, serviceForm, setServiceForm,
  syncing, uploadingPhoto, onSaveServiceRecord, onDeleteServiceRecord,
}) {
  return (
    <div style={S.page}>
      <div style={S.title}>Maintenance</div>
      <div style={S.sub}>Mileage-based service reminders + service book</div>
      {cars.map(car => {
        const km = currentOdometer(car, weeks);
        const carRecords = serviceRecords.filter(r => r.car_id === car.id).sort((a, b) => new Date(b.date) - new Date(a.date));
        const isAdding = showServiceForm === car.id;
        return (
          <div key={car.id} style={{ ...S.card, marginBottom: 16, borderTop: `3px solid ${car.color}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
              <span style={{ fontWeight: 700, color: car.color, fontSize: 15 }}>{car.name}</span>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ fontSize: 12, color: C.muted }}>Odometer: <strong style={{ color: C.cyan }}>{fmtKm(km)}</strong></span>
                <button
                  style={{ ...S.btn(C.green), padding: "5px 12px", fontSize: 11 }}
                  onClick={() => {
                    setShowServiceForm(isAdding ? null : car.id);
                    setServiceForm({ alertId: car.alerts?.[0]?.id || "", date: today(), odometerKm: String(km), nextServiceKm: "", itemsDone: [], serviceType: "A", garage: "", notes: "", photoFile: null, photoPreview: null });
                  }}
                >
                  {isAdding ? "Cancel" : "📷 Add Service Record"}
                </button>
              </div>
            </div>

            {isAdding && (
              <ServiceRecordForm
                car={car} alerts={car.alerts || []} form={serviceForm} setForm={setServiceForm}
                syncing={syncing} uploading={uploadingPhoto}
                onSave={() => onSaveServiceRecord(car)}
                onCancel={() => setShowServiceForm(null)}
              />
            )}

            {(car.alerts || []).map(a => {
              const kmSince = km - a.lastDoneKm;
              const remaining = a.intervalKm - kmSince;
              const status = remaining <= 0 ? "due" : remaining <= a.intervalKm * 0.15 ? "soon" : "ok";
              return (
                <div key={a.id} style={{ marginBottom: 12, padding: "10px 12px", background: C.faint, borderRadius: 8, borderLeft: `3px solid ${status === "due" ? C.red : status === "soon" ? C.amber : C.border}` }}>
                  <AlertBar alert={a} kmTotal={km} />
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6, fontSize: 11, color: C.muted }}>
                    <span>Every {fmtKm(a.intervalKm)} · Last at {fmtKm(a.lastDoneKm)}</span>
                    {status !== "ok" && <button style={{ ...S.btn(C.green), padding: "4px 12px", fontSize: 11 }} onClick={() => markDone(car.id, a.id)}>✓ Mark Done</button>}
                  </div>
                </div>
              );
            })}

            {carRecords.length > 0 && (
              <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 10 }}>Service History</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {carRecords.map(r => (
                    <div key={r.id} style={{ display: "flex", gap: 10, alignItems: "center", background: C.faint, borderRadius: 8, padding: 8 }}>
                      {r.photo_url ? (
                        <a href={r.photo_url} target="_blank" rel="noopener noreferrer">
                          <img src={r.photo_url} alt="Service sticker" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 6, border: `1px solid ${C.border}` }} />
                        </a>
                      ) : (
                        <div style={{ width: 48, height: 48, borderRadius: 6, background: C.border, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>📋</div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{r.alert_label || "Service"} — {fmtKm(r.odometer_km)}</div>
                        <div style={{ fontSize: 11, color: C.muted }}>
                          {new Date(r.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                          {r.notes ? ` · ${r.notes}` : ""}
                        </div>
                      </div>
                      <button onClick={() => onDeleteServiceRecord(r.id)} style={{ background: "none", border: "none", color: C.border, cursor: "pointer", flexShrink: 0 }}>✕</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Docs({ docs, cars, del, setDocs, showForm, setShowForm, form, setForm, syncing, uploading, onSaveDoc, onCancelDoc,
  editingDocId, onStartEditDoc,
  incidents, setIncidents, incidentForm, setIncidentForm, showIncidentForm, setShowIncidentForm,
  onSaveIncident, updateIncidentStatus, carName, carColor, onStartEditIncident, editingIncidentId,
  hideIncidents, hideCompliance, cfg }) {
  const grouped = cars.map(car => {
    const carDocs = docs.filter(d => d.car_id === car.id);
    // Group by document type, sort each group newest-expiry-first so [0] is always "current"
    const byType = {};
    carDocs.forEach(d => {
      if (!byType[d.type]) byType[d.type] = [];
      byType[d.type].push(d);
    });
    Object.values(byType).forEach(arr => arr.sort((a, b) => new Date(b.expiry) - new Date(a.expiry)));
    return { car, byType };
  });

  return (
    <div style={S.page}>
      {!hideCompliance && (<>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
        <div><div style={S.title}>🛡️ Compliance</div><div style={S.sub}>Insurance, ZINARA, roadworthy</div></div>
        <button style={S.btn()} onClick={() => { if (onCancelDoc) onCancelDoc(); setShowForm(v => !v); }}>+ Add</button>
      </div>

      {showForm && (
        <DocForm form={form} setForm={setForm} cars={cars} syncing={syncing} uploading={uploading} onSave={onSaveDoc} onCancel={onCancelDoc || (() => setShowForm(false))} editingDocId={editingDocId} cfg={cfg} />
      )}

      {grouped.map(({ car, byType }) => (
        <div key={car.id} style={{ ...S.card, marginBottom: 16, borderTop: `3px solid ${car.color}` }}>
          <div style={{ fontWeight: 700, color: car.color, fontSize: 15, marginBottom: 14 }}>{car.name}</div>
          {Object.keys(byType).length === 0 && <div style={{ color: C.muted, fontSize: 13 }}>No documents yet.</div>}
          {Object.entries(byType).map(([type, entries]) => {
            const current = entries[0];
            const history = entries.slice(1);
            const st = docStatus(current.expiry);
            const fmtDate = d => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
            // compute start date from previous record's expiry or null
            return (
              <div key={type} style={{ marginBottom: 10 }}>
                {/* Current record row */}
                <details style={{ borderRadius: 8, overflow: "hidden" }}>
                  <summary style={{ listStyle: "none", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", background: C.faint, borderLeft: `4px solid ${st.color}` }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{type}</div>
                      <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
                        Expires <span style={{ color: st.color, fontWeight: 600 }}>{fmtDate(current.expiry)}</span>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: st.color, background: st.color + "18", borderRadius: 6, padding: "3px 8px", whiteSpace: "nowrap" }}>{st.label}</span>
                      <span style={{ color: C.muted, fontSize: 12 }}>›</span>
                    </div>
                  </summary>
                  {/* Expanded detail panel for current record */}
                  <div style={{ background: C.bg, borderLeft: `4px solid ${st.color}`, padding: "14px 14px 10px" }}>
                    {(() => {
                      const isInsurance = type.includes("Insurance");
                      const startD = current.start_date ? new Date(current.start_date) : null;
                      const expiryD = new Date(current.expiry);
                      const weeksInTerm = startD ? Math.round((expiryD - startD) / (7 * 24 * 3600 * 1000)) : null;
                      const costPerWeek = (weeksInTerm && current.amount) ? (Number(current.amount) / weeksInTerm) : null;
                      return (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 16px", marginBottom: 12 }}>
                      <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Type</div><div style={{ fontWeight: 600, fontSize: 13 }}>{type}</div></div>
                      <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Status</div><div style={{ fontWeight: 700, fontSize: 13, color: st.color }}>{st.label}</div></div>
                      {isInsurance && current.start_date && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Start Date</div><div style={{ fontWeight: 600, fontSize: 13 }}>{fmtDate(current.start_date)}</div></div>}
                      <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Expiry Date</div><div style={{ fontWeight: 600, fontSize: 13 }}>{fmtDate(current.expiry)}</div></div>
                      {isInsurance && current.insurer && <div style={{ gridColumn: "1/-1" }}><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Insurer</div><div style={{ fontWeight: 600, fontSize: 13 }}>{current.insurer}</div></div>}
                      <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Vehicle</div><div style={{ fontWeight: 600, fontSize: 13, color: car.color }}>{car.name}</div></div>
                      {current.amount != null && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>{isInsurance ? "Premium Paid" : "Amount Paid"}</div><div style={{ fontWeight: 700, fontSize: 14, color: C.green }}>${Number(current.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></div>}
                      {isInsurance && weeksInTerm && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Weeks in Term</div><div style={{ fontWeight: 600, fontSize: 13 }}>{weeksInTerm} wks</div></div>}
                      {isInsurance && costPerWeek && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Cost / Week</div><div style={{ fontWeight: 700, fontSize: 13, color: C.amber }}>${costPerWeek.toFixed(2)}/wk</div></div>}
                      {current.notes && <div style={{ gridColumn: "1/-1" }}><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>{isInsurance ? "Policy Number" : "Notes"}</div><div style={{ fontWeight: 600, fontSize: 13 }}>{current.notes}</div></div>}
                    </div>
                      );
                    })()}
                    {current.photo_url && (
                      <a href={current.photo_url} target="_blank" rel="noreferrer" style={{ display: "block", marginBottom: 12 }}>
                        <img src={current.photo_url} alt="Licence disc" style={{ width: "100%", maxWidth: 260, borderRadius: 8, border: `1px solid ${C.border}`, display: "block" }} />
                        <div style={{ fontSize: 10, color: C.cyan, marginTop: 4 }}>Tap to open full size ↗</div>
                      </a>
                    )}
                    <div style={{ display: "flex", gap: 10 }}>
                      <button onClick={() => onStartEditDoc && onStartEditDoc(current)} style={{ ...S.btn(), fontSize: 12, padding: "7px 14px" }}>✎ Edit</button>
                      <button onClick={() => del("docs", current.id, setDocs)} style={{ ...S.btn(C.red), fontSize: 12, padding: "7px 14px" }}>Delete</button>
                    </div>
                  </div>
                </details>

                {/* History records */}
                {history.length > 0 && (
                  <div style={{ marginTop: 4, marginLeft: 16, borderLeft: `2px solid ${C.border}`, paddingLeft: 12 }}>
                    <div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6, marginTop: 4 }}>Previous records ({history.length})</div>
                    {history.map((d, i) => {
                      const hst = docStatus(d.expiry);
                      const nextExpiry = i === 0 ? current.expiry : history[i - 1].expiry;
                      return (
                        <details key={d.id} style={{ marginBottom: 6 }}>
                          <summary style={{ listStyle: "none", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", background: C.faint, borderRadius: 7, borderLeft: `3px solid ${C.border}` }}>
                            <div>
                              <div style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>{fmtDate(d.expiry)}</div>
                              <div style={{ fontSize: 10, color: C.muted }}>Ran until {fmtDate(d.expiry)}</div>
                            </div>
                            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                              <span style={{ fontSize: 10, color: C.muted, background: C.border + "44", borderRadius: 4, padding: "2px 6px" }}>Expired</span>
                              <span style={{ color: C.muted, fontSize: 11 }}>›</span>
                            </div>
                          </summary>
                          <div style={{ background: C.bg, borderRadius: "0 0 7px 7px", padding: "12px 12px 10px", borderLeft: `3px solid ${C.border}` }}>
                            {(() => {
                              const isInsurance = type.includes("Insurance");
                              const startD = d.start_date ? new Date(d.start_date) : null;
                              const expiryD = new Date(d.expiry);
                              const weeksInTerm = startD ? Math.round((expiryD - startD) / (7 * 24 * 3600 * 1000)) : null;
                              const costPerWeek = (weeksInTerm && d.amount) ? (Number(d.amount) / weeksInTerm) : null;
                              return (
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 14px", marginBottom: 10 }}>
                              {isInsurance && d.start_date && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Start Date</div><div style={{ fontSize: 12, fontWeight: 600 }}>{fmtDate(d.start_date)}</div></div>}
                              <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Expiry</div><div style={{ fontSize: 12, fontWeight: 600 }}>{fmtDate(d.expiry)}</div></div>
                              <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Superseded by</div><div style={{ fontSize: 12, fontWeight: 600 }}>{fmtDate(nextExpiry)}</div></div>
                              {isInsurance && d.insurer && <div style={{ gridColumn: "1/-1" }}><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Insurer</div><div style={{ fontSize: 12, fontWeight: 600 }}>{d.insurer}</div></div>}
                              {d.amount != null && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>{isInsurance ? "Premium Paid" : "Amount Paid"}</div><div style={{ fontSize: 12, fontWeight: 700, color: C.green }}>${Number(d.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></div>}
                              {isInsurance && weeksInTerm && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Weeks in Term</div><div style={{ fontSize: 12, fontWeight: 600 }}>{weeksInTerm} wks</div></div>}
                              {isInsurance && costPerWeek && <div><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>Cost / Week</div><div style={{ fontSize: 12, fontWeight: 700, color: C.amber }}>${costPerWeek.toFixed(2)}/wk</div></div>}
                              {d.notes && <div style={{ gridColumn: "1/-1" }}><div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: 1 }}>{isInsurance ? "Policy Number" : "Notes"}</div><div style={{ fontSize: 12 }}>{d.notes}</div></div>}
                            </div>
                              );
                            })()}
                            {d.photo_url && (
                              <a href={d.photo_url} target="_blank" rel="noreferrer" style={{ display: "block", marginBottom: 10 }}>
                                <img src={d.photo_url} alt="Disc" style={{ width: "100%", maxWidth: 220, borderRadius: 7, border: `1px solid ${C.border}`, display: "block" }} />
                                <div style={{ fontSize: 10, color: C.cyan, marginTop: 3 }}>Tap to open ↗</div>
                              </a>
                            )}
                            <button onClick={() => del("docs", d.id, setDocs)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.muted, borderRadius: 6, padding: "5px 12px", cursor: "pointer", fontSize: 11 }}>Delete record</button>
                          </div>
                        </details>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      </>)}

      {!hideIncidents && (<>
      {/* Accident / Damage Records */}
      <div style={{ marginTop: hideCompliance ? 0 : 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: C.red }}>🔧 Accidents & Damage</div>
            <div style={{ fontSize: 12, color: C.muted }}>Repair quotations, status, and photos</div>
          </div>
          <button style={S.btn(C.red)} onClick={() => setShowIncidentForm(v => !v)}>+ Log Incident</button>
        </div>

        {showIncidentForm && (
          <IncidentForm
            form={incidentForm} setForm={setIncidentForm} cars={cars}
            syncing={syncing} uploading={uploading}
            onSave={onSaveIncident} onCancel={() => setShowIncidentForm(false)}
          />
        )}

        {incidents.length === 0 && !showIncidentForm && (
          <div style={{ ...S.card, color: C.muted, fontSize: 13 }}>No incidents logged yet.</div>
        )}

        {incidents.map(inc => {
          const statusColor = inc.status === "Done" ? C.green : inc.status === "In Repair" ? C.cyan : inc.status === "Approved" ? C.amber : C.red;
          const isEditing = editingIncidentId === inc.id;
          return (
            <div key={inc.id}>
              {isEditing && (
                <IncidentForm
                  form={incidentForm} setForm={setIncidentForm} cars={cars}
                  syncing={syncing} uploading={uploading}
                  onSave={onSaveIncident} onCancel={() => onStartEditIncident(null)}
                />
              )}
            <div key={inc.id} style={{ ...S.card, marginBottom: 12, borderLeft: `4px solid ${statusColor}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{inc.description}</div>
                  <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
                    <span style={{ color: carColor(inc.car_id), fontWeight: 600 }}>{carName(inc.car_id)}</span>
                    {" · "}{inc.date}{inc.repair_shop ? ` · ${inc.repair_shop}` : ""}
                    {inc.insurance_covered && <span style={{ marginLeft: 8, background: C.green + "22", color: C.green, borderRadius: 6, padding: "1px 7px", fontSize: 10, fontWeight: 700 }}>INSURER PAID</span>}
                  </div>
                </div>
                <select
                  value={inc.status}
                  onChange={e => updateIncidentStatus(inc.id, e.target.value)}
                  style={{ ...S.input, width: "auto", fontSize: 11, padding: "4px 8px", color: statusColor, borderColor: statusColor + "44" }}
                >
                  {INCIDENT_STATUSES.map(s => <option key={s}>{s}</option>)}
                </select>
              </div>

              <div style={{ ...S.row, marginBottom: inc.photo_urls?.length ? 10 : 0 }}>
                {inc.quotation_amount && (
                  <div style={{ background: C.faint, borderRadius: 6, padding: "6px 10px", fontSize: 12 }}>
                    <div style={{ color: C.muted, fontSize: 10, marginBottom: 2 }}>QUOTATION</div>
                    <div style={{ color: C.amber, fontWeight: 700, fontFamily: "monospace" }}>{fmt(inc.quotation_amount)}</div>
                  </div>
                )}
                {inc.repair_amount && (
                  <div style={{ background: C.faint, borderRadius: 6, padding: "6px 10px", fontSize: 12 }}>
                    <div style={{ color: C.muted, fontSize: 10, marginBottom: 2 }}>ACTUAL COST</div>
                    <div style={{ color: C.red, fontWeight: 700, fontFamily: "monospace" }}>{fmt(inc.repair_amount)}</div>
                  </div>
                )}
                {inc.quotation_amount && inc.repair_amount && (
                  <div style={{ background: C.faint, borderRadius: 6, padding: "6px 10px", fontSize: 12 }}>
                    <div style={{ color: C.muted, fontSize: 10, marginBottom: 2 }}>VARIANCE</div>
                    <div style={{ color: inc.repair_amount > inc.quotation_amount ? C.red : C.green, fontWeight: 700, fontFamily: "monospace" }}>
                      {inc.repair_amount > inc.quotation_amount ? "+" : ""}{fmt(inc.repair_amount - inc.quotation_amount)}
                    </div>
                  </div>
                )}
              </div>

              {inc.photo_urls?.length > 0 && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                  {inc.photo_urls.map((url, i) => {
                    const isPdf = url.toLowerCase().includes(".pdf") || url.toLowerCase().includes("application%2Fpdf");
                    return (
                      <a key={i} href={url} target="_blank" rel="noopener noreferrer">
                        {isPdf ? (
                          <div style={{ width: 64, height: 64, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, background: C.faint, borderRadius: 6, border: "1px solid " + C.border }}>
                            <span style={{ fontSize: 22 }}>📄</span>
                            <span style={{ fontSize: 8, color: C.cyan }}>View PDF</span>
                          </div>
                        ) : (
                          <img src={url} alt={"file " + (i + 1)} style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 6, border: "1px solid " + C.border }} />
                        )}
                      </a>
                    );
                  })}
                </div>
              )}

              {inc.notes && <div style={{ fontSize: 11, color: C.muted }}>{inc.notes}</div>}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 8 }}>
                <button onClick={() => onStartEditIncident(inc)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 11 }}>✎ Edit</button>
                <button onClick={() => del("incidents", inc.id, setIncidents)} style={{ background: "none", border: "none", color: C.border, cursor: "pointer", fontSize: 11 }}>Delete</button>
              </div>
            </div>
            </div>
          );
        })}
      </div>
      </>)}
    </div>
  );
}

// ── Monthly Cash Flow ─────────────────────────────────────────────────────────
function MonthlyCashFlow({ weeks, costs, docs, incidents, movements, markRepaid, deleteMovement }) {
  const [expanded, setExpanded] = useState(null);

  const months = useMemo(() => {
    const map = {};

    const ensure = key => {
      if (!map[key]) map[key] = { key, in: 0, out: 0, moved: 0, incomeItems: [], costItems: [], movementItems: [] };
    };

    weeks.filter(w => receivedOf(w) > 0).forEach(w => {
      const k = monthKey(w.week_start);
      ensure(k);
      map[k].in += receivedOf(w);
      map[k].incomeItems.push({ label: w.notes ? w.notes.split(" · ")[0] : "Income", amount: receivedOf(w) });
    });

    costs.forEach(c => {
      const k = monthKey(c.date);
      ensure(k);
      map[k].out += Number(c.amount || 0);
      map[k].costItems.push({ label: c.category || "Cost", amount: Number(c.amount || 0), notes: c.notes });
    });

    incidents.filter(i => !i.insurance_covered && (i.repair_amount || i.quotation_amount)).forEach(i => {
      const k = monthKey(i.date);
      ensure(k);
      const amt = Number(i.repair_amount || i.quotation_amount);
      map[k].out += amt;
      map[k].costItems.push({ label: "Repair: " + (i.description || "incident"), amount: amt });
    });

    movements.forEach(m => {
      const k = monthKey(m.date);
      ensure(k);
      if (!m.repaid) map[k].moved += Number(m.amount || 0);
      map[k].movementItems.push(m);
    });

    return Object.values(map).sort((a, b) => b.key.localeCompare(a.key));
  }, [weeks, costs, docs, incidents, movements]);

  if (months.length === 0) return (
    <div style={{ ...S.card, color: C.muted, fontSize: 13 }}>No data yet — income and costs will appear here by month.</div>
  );

  return (
    <div>
      {months.map(m => {
        const net = m.in - m.out - m.moved;
        const netColor = net >= 0 ? C.green : C.red;
        const isOpen = expanded === m.key;
        return (
          <div key={m.key} style={{ ...S.card, marginBottom: 10, padding: 0, overflow: "hidden" }}>
            {/* Month header — tap to expand */}
            <div onClick={() => setExpanded(isOpen ? null : m.key)}
              style={{ padding: "14px 16px", cursor: "pointer", display: "flex", alignItems: "center", gap: 12 }}>
              {/* Month label */}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: C.text }}>{monthLabel(m.key)}</div>
                <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
                  <span style={{ color: C.green }}>↑ {fmt(m.in)}</span>
                  <span style={{ color: C.dim }}> · </span>
                  <span style={{ color: C.red }}>↓ {fmt(m.out)}</span>
                  {m.moved > 0 && <><span style={{ color: C.dim }}> · </span><span style={{ color: C.amber }}>⟳ {fmt(m.moved)}</span></>}
                </div>
              </div>
              {/* Net */}
              <div style={{ textAlign: "right" }}>
                <div style={{ fontWeight: 900, fontSize: 18, color: netColor, fontFamily: "monospace", letterSpacing: -0.5 }}>
                  {net >= 0 ? "+" : ""}{fmt(net)}
                </div>
                <div style={{ fontSize: 10, color: C.muted }}>net</div>
              </div>
              <div style={{ color: C.muted, fontSize: 12 }}>{isOpen ? "▲" : "▼"}</div>
            </div>

            {/* Expanded breakdown */}
            {isOpen && (
              <div style={{ borderTop: "1px solid " + C.border, padding: "12px 16px" }}>
                {/* Income */}
                {m.incomeItems.length > 0 && (
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: C.green, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>↑ Income</div>
                    {m.incomeItems.map((item, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, paddingBottom: 4, borderBottom: "1px solid " + C.border + "44", marginBottom: 4 }}>
                        <span style={{ color: C.text }}>{item.label}</span>
                        <span style={{ color: C.green, fontFamily: "monospace", fontWeight: 700 }}>{fmt(item.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Costs */}
                {m.costItems.length > 0 && (
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: C.red, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>↓ Outgoings</div>
                    {m.costItems.map((item, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, paddingBottom: 4, borderBottom: "1px solid " + C.border + "44", marginBottom: 4 }}>
                        <span style={{ color: C.text }}>{item.label}{item.notes ? <span style={{ color: C.muted }}> · {item.notes}</span> : ""}</span>
                        <span style={{ color: C.red, fontFamily: "monospace", fontWeight: 700 }}>-{fmt(item.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Movements */}
                {m.movementItems.length > 0 && (
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, color: C.amber, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>⟳ Movements</div>
                    {m.movementItems.map((mv, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, paddingBottom: 6, borderBottom: "1px solid " + C.border + "44", marginBottom: 6 }}>
                        <div>
                          <div style={{ color: mv.repaid ? C.muted : C.text, textDecoration: mv.repaid ? "line-through" : "none" }}>{mv.description}</div>
                          <div style={{ fontSize: 10, color: mv.repaid ? C.green : C.amber }}>{mv.repaid ? "✓ Repaid" : "Outstanding"}</div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ color: mv.repaid ? C.muted : C.amber, fontFamily: "monospace", fontWeight: 700, textDecoration: mv.repaid ? "line-through" : "none" }}>-{fmt(mv.amount)}</span>
                          {!mv.repaid && <button onClick={() => markRepaid(mv.id)} style={{ fontSize: 10, color: C.green, background: C.green + "18", border: `1px solid ${C.green}44`, borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}>✓ Repaid</button>}
                          <button onClick={() => deleteMovement(mv.id)} style={{ background: "none", border: "none", color: C.dim, cursor: "pointer", fontSize: 12 }}>✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Month net summary */}
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, paddingTop: 8, borderTop: "1px solid " + C.border }}>
                  <span style={{ fontSize: 12, color: C.muted, fontWeight: 700 }}>Month net</span>
                  <span style={{ fontSize: 15, fontWeight: 900, color: netColor, fontFamily: "monospace" }}>{net >= 0 ? "+" : ""}{fmt(net)}</span>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Cash Ledger ───────────────────────────────────────────────────────────────
const MOVEMENT_TYPES = ["loan", "transfer", "withdrawal", "other"];
const MOVEMENT_LABELS = { loan: "💰 Loan out", transfer: "🏦 Transfer", withdrawal: "💵 Withdrawal", other: "📦 Other" };

function CashLedger({ weeks, costs, docs, incidents, movements, setMovements, syncing, setSyncing, userId, setView }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ date: today(), description: "", amount: "", type: "withdrawal", notes: "" });
  const [saving, setSaving] = useState(false);

  // ── Totals pulled from other tabs ──
  const totalIn    = weeks.reduce((s, w) => s + receivedOf(w), 0);
  const totalCosts = costs.reduce((s, c) => s + Number(c.amount || 0), 0);
  const totalRepairs = incidents.filter(i => !i.insurance_covered).reduce((s, i) => s + Number(i.repair_amount || i.quotation_amount || 0), 0);
  const totalOut   = totalCosts + totalRepairs;

  // Movements: outstanding loans count against balance until repaid
  const totalMoved = movements.filter(m => !m.repaid).reduce((s, m) => s + Number(m.amount || 0), 0);
  const cashAtHand = totalIn - totalOut - totalMoved;

  // ── Unified transaction list ──
  const transactions = useMemo(() => {
    const list = [];
    weeks.filter(w => receivedOf(w) > 0).forEach(w => list.push({ date: w.week_start, label: "Week income", sub: w.paid ? "" : "part-paid", amount: receivedOf(w), dir: "in", color: C.green, source: "weekly" }));
    costs.forEach(c => list.push({ date: c.date, label: c.category || "Cost", sub: c.notes || "", amount: -Number(c.amount || 0), dir: "out", color: C.red, source: "costs" }));
    incidents.filter(i => !i.insurance_covered && (i.repair_amount || i.quotation_amount)).forEach(i => list.push({ date: i.date, label: "Repair: " + (i.description || "incident"), sub: i.repair_shop || "", amount: -Number(i.repair_amount || i.quotation_amount), dir: "out", color: C.red, source: "incidents" }));
    movements.forEach(m => list.push({ date: m.date, label: MOVEMENT_LABELS[m.type] + ": " + m.description, sub: m.repaid ? "✓ Repaid" + (m.repaid_date ? " " + m.repaid_date : "") : "Outstanding", amount: m.repaid ? 0 : -Number(m.amount), dir: "move", color: m.repaid ? C.green : C.amber, source: "movements", id: m.id, repaid: m.repaid }));
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [weeks, costs, docs, incidents, movements]);

  async function saveMovement() {
    if (!form.description || !form.amount || !form.date) return;
    setSaving(true);
    const row = { user_id: userId, date: form.date, description: form.description, amount: Number(form.amount), type: form.type, notes: form.notes, repaid: false };
    const { data, error } = await supabase.from("movements").insert(row).select().single();
    if (!error) {
      setMovements(m => [data, ...m]);
      setForm({ date: today(), description: "", amount: "", type: "withdrawal", notes: "" });
      setShowForm(false);
    }
    setSaving(false);
  }

  async function markRepaid(id) {
    const { data, error } = await supabase.from("movements").update({ repaid: true, repaid_date: today() }).eq("id", id).select().single();
    if (!error) setMovements(m => m.map(x => x.id === id ? data : x));
  }

  async function deleteMovement(id) {
    const { error } = await supabase.from("movements").delete().eq("id", id);
    if (!error) setMovements(m => m.filter(x => x.id !== id));
  }

  const balColor = cashAtHand >= 0 ? C.green : C.red;

  return (
    <div style={S.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
        <div><div style={S.title}>💵 Cash Position</div><div style={S.sub}>Balance as of today</div></div>
        <button style={S.btn()} onClick={() => setShowForm(v => !v)}>+ Log Movement</button>
      </div>

      {/* Big balance card */}
      <div style={{ ...S.card, marginBottom: 16, textAlign: "center", borderColor: balColor + "44", background: balColor + "08" }}>
        <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 6 }}>Cash at Hand</div>
        <div style={{ fontSize: 40, fontWeight: 900, color: balColor, letterSpacing: -1, fontFamily: "monospace" }}>{cashAtHand < 0 ? "-" : ""}{fmt(Math.abs(cashAtHand))}</div>
        <div style={{ fontSize: 11, color: C.muted, marginTop: 6 }}>All time · paid weeks only</div>
      </div>

      {/* Breakdown row */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 16 }}>
        <div style={{ ...S.card, textAlign: "center", padding: "12px 8px" }}>
          <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>Total In</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.green, fontFamily: "monospace" }}>{fmt(totalIn)}</div>
        </div>
        <div style={{ ...S.card, textAlign: "center", padding: "12px 8px" }}>
          <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>Total Out</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.red, fontFamily: "monospace" }}>{fmt(totalOut)}</div>
          <div style={{ fontSize: 9, color: C.muted, marginTop: 2 }}>costs · docs · repairs</div>
        </div>
        <div style={{ ...S.card, textAlign: "center", padding: "12px 8px" }}>
          <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>Moved Out</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.amber, fontFamily: "monospace" }}>{fmt(totalMoved)}</div>
          <div style={{ fontSize: 9, color: C.muted, marginTop: 2 }}>outstanding only</div>
        </div>
      </div>

      {/* Movement form */}
      {showForm && (
        <div style={{ ...S.card, marginBottom: 16, borderColor: C.amber + "44" }}>
          <div style={{ fontWeight: 700, color: C.amber, marginBottom: 14 }}>Log Money Movement</div>
          <div style={{ ...S.row, marginBottom: 12 }}>
            <div style={{ flex: 1 }}><label style={S.label}>Date</label>
              <input type="date" style={S.input} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
            </div>
            <div style={{ flex: 1 }}><label style={S.label}>Type</label>
              <select style={S.input} value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                {MOVEMENT_TYPES.map(t => <option key={t} value={t}>{MOVEMENT_LABELS[t]}</option>)}
              </select>
            </div>
          </div>
          <div style={{ marginBottom: 12 }}><label style={S.label}>Description</label>
            <input style={S.input} placeholder={form.type === "loan" ? "Loaned to driver / person name" : form.type === "transfer" ? "Transferred to savings / account" : "What was this for?"} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
          </div>
          <div style={{ ...S.row, marginBottom: 12 }}>
            <div style={{ flex: 1 }}><label style={S.label}>Amount (USD)</label>
              <input type="number" min="0" step="0.01" style={S.input} value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
            </div>
            <div style={{ flex: 1 }}><label style={S.label}>Notes (optional)</label>
              <input style={S.input} placeholder="e.g. due back 15 Nov" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
          </div>
          <div style={S.row}>
            <button style={S.btn(C.amber)} onClick={saveMovement} disabled={saving}>{saving ? "Saving..." : "Save"}</button>
            <button style={S.ghost} onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Monthly flow cards */}
      <div style={{ fontWeight: 700, fontSize: 13, color: C.muted, marginBottom: 10, textTransform: "uppercase", letterSpacing: 1 }}>Monthly Flow</div>
      <MonthlyCashFlow weeks={weeks} costs={costs} docs={docs} incidents={incidents} movements={movements} markRepaid={markRepaid} deleteMovement={deleteMovement} />
    </div>
  );
}


function Cars({ cars, weeks, carStats, showAddCar, setShowAddCar, newCar, setNewCar, syncing,
  onAddCar, editingOdoCarId, setEditingOdoCarId, odoForm, setOdoForm, onSaveOdometer, cfg,
}) {
  return (
    <div style={S.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
        <div><div style={S.title}>My {cfg.vehiclesLabel}</div><div style={S.sub}>Manage your fleet</div></div>
        <button style={S.btn()} onClick={() => setShowAddCar(v => !v)}>+ Add {cfg.vehicleLabel}</button>
      </div>

      {showAddCar && (
        <NewCarForm newCar={newCar} setNewCar={setNewCar} syncing={syncing} onSave={onAddCar} onCancel={() => setShowAddCar(false)} vehicleLabel={cfg.vehicleLabel} />
      )}

      {carStats.map(({ car, totalKm, totalReceived, totalCosts, net, perKm, avgWeeklyKm }) => {
        const odo = currentOdometer(car, weeks);
        const isEditingOdo = editingOdoCarId === car.id;
        return (
          <div key={car.id} style={{ marginBottom: 14 }}>
            <div style={{ ...S.card, borderLeft: `4px solid ${car.color}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                <div style={{ fontWeight: 700, color: car.color, fontSize: 15 }}>{car.name}</div>
                <button
                  style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 6, color: C.cyan, fontSize: 11, padding: "4px 10px", cursor: "pointer" }}
                  onClick={() => {
                    setEditingOdoCarId(isEditingOdo ? null : car.id);
                    setOdoForm({ reading: String(odo), date: today() });
                  }}
                >
                  {isEditingOdo ? "Cancel" : "Set Odometer"}
                </button>
              </div>
              <div style={S.row}>
                <Stat label="Odometer" value={fmtKm(odo)} color={C.cyan} small />
                <Stat label="Received" value={fmt(totalReceived)} color={C.green} small />
                <Stat label="Costs" value={fmt(totalCosts)} color={C.red} small />
                <Stat label="Net" value={fmt(net)} color={net >= 0 ? C.green : C.red} small />
                <Stat label="$/km" value={fmtRate(perKm)} color={C.amber} small />
                <Stat label="Avg/wk" value={fmtKm(avgWeeklyKm)} color={C.muted} small />
              </div>
            </div>
            {isEditingOdo && (
              <OdometerEditForm
                car={car} value={odoForm} setValue={setOdoForm} syncing={syncing}
                onSave={() => onSaveOdometer(car.id)}
                onCancel={() => setEditingOdoCarId(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// MAIN APP — owns all state, wires it into the page components above
// ════════════════════════════════════════════════════════════════════════════

function AppInner({ session }) {
  const userId = session.user.id;

  const [cars, setCars]   = useState([]);
  const [weeks, setWeeks] = useState([]);
  const [costs, setCosts] = useState([]);
  const [docs, setDocs]   = useState([]);
  const [serviceRecords, setServiceRecords] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [movements, setMovements] = useState([]);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [view, setView] = useState("dashboard");
  const [filterCar, setFilterCar] = useState("all");
  const [toast, setToast] = useState("");
  const [activeDay, setActiveDay] = useState(null);

  const blankDaily = () => ({ carId: cars[0]?.id || "", weekStart: getMondayStr(), weekEnd: getSundayStr(getMondayStr()), entryMode: "daily", totalKm: "", days: Array(7).fill(""), amount: "", paid: true, notes: "" });
  const blankCost = { carId: cars[0]?.id || "", date: today(), amount: "", category: "Service & Insurance", notes: "", serviceFor: "auto", odometer: "" };
  const blankDoc = { carId: cars[0]?.id || "", type: DOC_TYPES[0], expiry: "", start_date: "", insurer: "", notes: "", amount: "" };

  const [wForm, setWForm] = useState(blankDaily);
  const [editingWeekId, setEditingWeekId] = useState(null);
  const [cForm, setCForm] = useState(blankCost);
  const [editingCostId, setEditingCostId] = useState(null);
  const [docForm, setDocForm] = useState(blankDoc);
  const [showW, setShowW] = useState(false);
  const [showC, setShowC] = useState(false);
  const [showDocForm, setShowDocForm] = useState(false);
  const [editingDocId, setEditingDocId] = useState(null);
  const [showAddCar, setShowAddCar] = useState(false);
  const [newCar, setNewCar] = useState({ name: "", color: C.cyan, weeklyRate: 130, odometerBaseline: "", odometerDate: today() });
  const [editingOdoCarId, setEditingOdoCarId] = useState(null);
  const [odoForm, setOdoForm] = useState({ reading: "", date: today() });
  const [showServiceForm, setShowServiceForm] = useState(null); // holds the car.id currently adding a record, or null
  const [serviceForm, setServiceForm] = useState({ alertId: "", date: today(), odometerKm: "", nextServiceKm: "", itemsDone: [], serviceType: "A", garage: "", notes: "", photoFile: null, photoPreview: null });
  const blankIncident = () => ({ carId: cars[0]?.id || "", date: today(), description: "", repairShop: "", status: "Quoted", quotationAmount: "", repairAmount: "", notes: "", insuranceCovered: false, photoFiles: [] });
  const [incidentForm, setIncidentForm] = useState({ carId: "", date: today(), description: "", repairShop: "", status: "Quoted", quotationAmount: "", repairAmount: "", notes: "", insuranceCovered: false, photoFiles: [] });
  const [showIncidentForm, setShowIncidentForm] = useState(false);
  const [editingIncidentId, setEditingIncidentId] = useState(null);
  // Kombi daily takings form
  const [dailyForm, setDailyForm] = useState({ carId: "", date: today(), route: "", amount: "", trips: "", paid: true, notes: "" });
  const [editingDailyId, setEditingDailyId] = useState(null);
  const [tripForm, setTripForm] = useState({ carId: "", date: today(), origin: "", destination: "", loadType: "", km: "", amount: "", paid: true, notes: "" });
  const [editingTripId, setEditingTripId] = useState(null);
  const [contractForm, setContractForm] = useState({ carId: "", month: today().slice(0,7), school: "", learners: "", amount: "", paid: true, notes: "" });
  const [editingContractId, setEditingContractId] = useState(null);

  function toast_(m) { setToast(m); setTimeout(() => setToast(""), 2500); }
  const carColor = (id) => cars.find(c => c.id === id)?.color || C.muted;
  const carName  = (id) => cars.find(c => c.id === id)?.name || "—";

  // ── Load all data ─────────────────────────────────────────────────────────
  useEffect(() => {
    async function fetchAll() {
      setLoading(true);
      const [carsRes, weeksRes, costsRes, docsRes, serviceRes, incidentRes, movementsRes, profileRes] = await Promise.all([
        supabase.from("cars").select("*").eq("user_id", userId).order("created_at"),
        supabase.from("weeks").select("*").eq("user_id", userId).order("week_start", { ascending: false }),
        supabase.from("costs").select("*").eq("user_id", userId).order("date", { ascending: false }),
        supabase.from("docs").select("*").eq("user_id", userId).order("expiry"),
        supabase.from("service_records").select("*").eq("user_id", userId).order("date", { ascending: false }),
        supabase.from("incidents").select("*").eq("user_id", userId).order("date", { ascending: false }),
        supabase.from("movements").select("*").eq("user_id", userId).order("date", { ascending: false }),
        supabase.from("profiles").select("*").eq("id", userId).single(),
      ]);
      if (carsRes.data)  setCars(carsRes.data);
      if (weeksRes.data) setWeeks(weeksRes.data);
      if (costsRes.data) setCosts(costsRes.data);
      if (docsRes.data)  setDocs(docsRes.data);
      if (serviceRes.data) setServiceRecords(serviceRes.data);
      if (incidentRes.data) setIncidents(incidentRes.data);
      if (movementsRes.data) setMovements(movementsRes.data);
      if (profileRes.data) setProfile(profileRes.data);
      setLoading(false);
    }
    fetchAll();
  }, [userId]);

  useEffect(() => {
    if (cars.length && !wForm.carId) {
      setWForm(f => ({ ...f, carId: cars[0].id }));
      setCForm(f => ({ ...f, carId: cars[0].id }));
      setDocForm(f => ({ ...f, carId: cars[0].id }));
    }
  }, [cars]);

  // Premiums/fees entered in Docs count as costs automatically — enter them once, in Docs.
  const allCosts = useMemo(() => {
    const fromDocs = docs.filter(d => Number(d.amount) > 0).map(d => ({
      id: "doc-" + d.id, derived: true, car_id: d.car_id,
      date: d.start_date || d.created_at?.slice(0, 10) || today(),
      amount: Number(d.amount),
      category: d.type.includes("Insurance") ? "Service & Insurance" : "Other",
      notes: [d.type, d.insurer, d.notes].filter(Boolean).join(" · "),
    }));
    return [...costs, ...fromDocs].sort((a, b) => b.date.localeCompare(a.date));
  }, [costs, docs]);

  // ── Stats ─────────────────────────────────────────────────────────────────
  const carStats = useMemo(() => cars.map(car => {
    const cw = weeks.filter(w => w.car_id === car.id);
    const cc = allCosts.filter(c => c.car_id === car.id);
    const totalKm       = cw.reduce((s, w) => s + Number(w.km || 0), 0);
    const totalReceived = cw.reduce((s, w) => s + receivedOf(w), 0);
    const totalCosts    = cc.reduce((s, c) => s + Number(c.amount || 0), 0);
    const net           = totalReceived - totalCosts;
    const perKm         = totalKm > 0 ? totalReceived / totalKm : 0;
    const avgWeeklyKm   = cw.length > 0 ? totalKm / cw.length : 0;
    const unpaidCount   = cw.filter(w => !w.paid).length;
    const unpaidAmt     = cw.reduce((s, w) => s + owedOf(w), 0);
    return { car, totalKm, totalReceived, totalCosts, net, perKm, avgWeeklyKm, unpaidCount, unpaidAmt };
  }), [cars, weeks, allCosts]);

  const allAlerts = useMemo(() => {
    const out = [];
    cars.forEach(car => {
      const km = currentOdometer(car, weeks);
      (car.alerts || []).forEach(a => {
        const kmSince = km - a.lastDoneKm;
        const remaining = a.intervalKm - kmSince;
        const status = remaining <= 0 ? "due" : remaining <= a.intervalKm * 0.15 ? "soon" : "ok";
        if (status !== "ok") out.push({ car, alert: a, status, remaining, km });
      });
    });
    return out;
  }, [cars, weeks]);

  const docAlerts = useMemo(() => {
    // Group by car + document type, keep only the one with the furthest-out expiry date —
    // that's the active/current one. Older entries of the same type are history, not alerts.
    const latestByKey = {};
    docs.forEach(d => {
      const key = `${d.car_id}::${d.type}`;
      if (!latestByKey[key] || new Date(d.expiry) > new Date(latestByKey[key].expiry)) {
        latestByKey[key] = d;
      }
    });
    return Object.values(latestByKey)
      .map(d => ({ ...d, ...docStatus(d.expiry) }))
      .filter(d => d.level !== "ok")
      .sort((a, b) => new Date(a.expiry) - new Date(b.expiry));
  }, [docs]);

  // Payment overdue alerts — week logged as Pending and week_end was more than 3 days ago
  const paymentAlerts = useMemo(() => {
    const todayStr = today();
    return weeks
      .filter(w => !w.paid)
      .map(w => {
        const endStr = w.week_end || addDaysStr(w.week_start, 6);
        const daysSinceEnd = Math.floor((new Date(todayStr) - new Date(endStr)) / 86400000);
        return { ...w, endStr, daysSinceEnd };
      })
      .filter(w => w.daysSinceEnd > 3) // grace period of 3 days
      .sort((a, b) => b.daysSinceEnd - a.daysSinceEnd);
  }, [weeks]);

  // Missing week alerts — a car has no week logged in the last 10 days
  const missingWeekAlerts = useMemo(() => {
    const todayStr = today();
    return cars.map(car => {
      const carWeeks = weeks.filter(w => w.car_id === car.id);
      if (carWeeks.length === 0) return null; // never logged anything, not an alert yet
      const latestWeek = carWeeks.reduce((latest, w) =>
        (w.week_end || w.week_start) > (latest.week_end || latest.week_start) ? w : latest
      );
      const latestEndStr = latestWeek.week_end || addDaysStr(latestWeek.week_start, 6);
      const daysSinceLastWeek = Math.floor((new Date(todayStr) - new Date(latestEndStr)) / 86400000);
      if (daysSinceLastWeek > 10) return { car, latestEndStr, daysSinceLastWeek };
      return null;
    }).filter(Boolean);
  }, [cars, weeks]);

  async function handleSaveWeek() {
    const totalKm = wForm.entryMode === "total"
      ? Number(wForm.totalKm) || 0
      : wForm.days.reduce((s, d) => s + (Number(d) || 0), 0);
    if (!wForm.carId) { toast_("Please select a car"); return; }
    if (!wForm.weekStart || !wForm.weekEnd) { toast_("Please set a date range"); return; }
    if (totalKm === 0) { toast_("Please enter mileage for this period"); return; }
    if (!wForm.amount) { toast_("Please enter payment amount"); return; }
    setSyncing(true);

    const dailyKmToStore = wForm.entryMode === "total" ? null : wForm.days;

    if (editingWeekId) {
      const updates = { car_id: wForm.carId, week_start: wForm.weekStart, week_end: wForm.weekEnd, km: totalKm, daily_km: dailyKmToStore, amount: Number(wForm.amount), paid: wForm.paid, notes: wForm.notes, paid_on: wForm.paid && wForm.paidOn ? wForm.paidOn : null, paid_amount: !wForm.paid && wForm.paidAmount ? Number(wForm.paidAmount) : null };
      const { data, error } = await supabase.from("weeks").update(updates).eq("id", editingWeekId).select().single();
      if (!error) {
        setWeeks(w => w.map(x => x.id === editingWeekId ? data : x));
        toast_(`✓ Week updated — ${totalKm.toFixed(0)} km`);
        setShowW(false); setWForm(blankDaily()); setActiveDay(null); setEditingWeekId(null);
      } else toast_("Error saving — check connection");
    } else {
      const row = { car_id: wForm.carId, user_id: userId, week_start: wForm.weekStart, week_end: wForm.weekEnd, km: totalKm, daily_km: dailyKmToStore, amount: Number(wForm.amount), paid: wForm.paid, notes: wForm.notes, paid_on: wForm.paid && wForm.paidOn ? wForm.paidOn : null, paid_amount: !wForm.paid && wForm.paidAmount ? Number(wForm.paidAmount) : null };
      const { data, error } = await supabase.from("weeks").insert(row).select().single();
      if (!error) { setWeeks(w => [data, ...w]); toast_(`✓ Week logged — ${totalKm.toFixed(0)} km`); setShowW(false); setWForm(blankDaily()); setActiveDay(null); }
      else toast_("Error saving — check connection");
    }
    setSyncing(false);
  }

  function startEditWeek(week) {
    setEditingWeekId(week.id);
    const hasDailyBreakdown = Array.isArray(week.daily_km) && week.daily_km.length === 7;
    setWForm({
      carId: week.car_id,
      weekStart: week.week_start,
      weekEnd: week.week_end || addDaysStr(week.week_start, 6),
      entryMode: hasDailyBreakdown ? "daily" : "total",
      totalKm: hasDailyBreakdown ? "" : String(week.km),
      days: hasDailyBreakdown ? week.daily_km.map(String) : Array(7).fill(""),
      amount: String(week.amount),
      paid: week.paid,
      paidOn: week.paid_on || "",
      paidAmount: week.paid_amount != null ? String(week.paid_amount) : "",
      notes: week.notes || "",
    });
    setShowW(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelWeekForm() {
    setShowW(false);
    setEditingWeekId(null);
    setWForm(blankDaily());
    setActiveDay(null);
  }

  async function handleSaveDaily() {
    if (!dailyForm.carId || !dailyForm.date || !dailyForm.amount) {
      toast_("Please select a vehicle, date, and enter takings");
      return;
    }
    setSyncing(true);
    // Store kombi daily takings as weeks records with week_start = week_end = date
    if (editingDailyId) {
      const updates = { car_id: dailyForm.carId, week_start: dailyForm.date, week_end: dailyForm.date, km: 0, daily_km: null, amount: Number(dailyForm.amount), paid: dailyForm.paid, notes: [dailyForm.route, dailyForm.trips ? dailyForm.trips + " trips" : "", dailyForm.notes].filter(Boolean).join(" · ") };
      const { data, error } = await supabase.from("weeks").update(updates).eq("id", editingDailyId).select().single();
      if (!error) { setWeeks(w => w.map(x => x.id === editingDailyId ? data : x)); toast_("✓ Updated"); setShowW(false); setEditingDailyId(null); }
      else toast_("Error saving");
    } else {
      const row = { car_id: dailyForm.carId, user_id: userId, week_start: dailyForm.date, week_end: dailyForm.date, km: 0, daily_km: null, amount: Number(dailyForm.amount), paid: dailyForm.paid, notes: [dailyForm.route, dailyForm.trips ? dailyForm.trips + " trips" : "", dailyForm.notes].filter(Boolean).join(" · ") };
      const { data, error } = await supabase.from("weeks").insert(row).select().single();
      if (!error) { setWeeks(w => [data, ...w]); toast_("✓ Day logged — " + fmt(Number(dailyForm.amount))); setShowW(false); setDailyForm({ carId: cars[0]?.id || "", date: today(), route: "", amount: "", trips: "", paid: true, notes: "" }); }
      else toast_("Error saving");
    }
    setSyncing(false);
  }

  async function handleSaveTrip() {
    if (!tripForm.carId || !tripForm.date || !tripForm.amount) {
      toast_("Please select a vehicle, date, and enter income"); return;
    }
    setSyncing(true);
    const notes = [
      tripForm.origin && tripForm.destination ? tripForm.origin + " → " + tripForm.destination : (tripForm.origin || tripForm.destination || ""),
      tripForm.loadType,
      tripForm.km ? tripForm.km + " km" : "",
      tripForm.notes,
    ].filter(Boolean).join(" · ");
    const base = { car_id: tripForm.carId, week_start: tripForm.date, week_end: tripForm.date, km: Number(tripForm.km) || 0, daily_km: null, amount: Number(tripForm.amount), paid: tripForm.paid, notes };
    if (editingTripId) {
      const { data, error } = await supabase.from("weeks").update(base).eq("id", editingTripId).select().single();
      if (!error) { setWeeks(w => w.map(x => x.id === editingTripId ? data : x)); toast_("✓ Trip updated"); setShowW(false); setEditingTripId(null); }
      else toast_("Error saving");
    } else {
      const { data, error } = await supabase.from("weeks").insert({ ...base, user_id: userId }).select().single();
      if (!error) { setWeeks(w => [data, ...w]); toast_("✓ Trip logged — " + fmt(Number(tripForm.amount))); setShowW(false); setTripForm({ carId: cars[0]?.id || "", date: today(), origin: "", destination: "", loadType: "", km: "", amount: "", paid: true, notes: "" }); }
      else toast_("Error saving");
    }
    setSyncing(false);
  }

  function startEditTrip(w) {
    const parts = (w.notes || "").split(" · ");
    const routePart = parts[0] || "";
    const [origin, destination] = routePart.includes(" → ") ? routePart.split(" → ") : [routePart, ""];
    setEditingTripId(w.id);
    setTripForm({ carId: w.car_id, date: w.week_start, origin, destination, loadType: parts[1] || "", km: w.km > 0 ? String(w.km) : "", amount: String(w.amount), paid: w.paid, notes: parts.slice(3).join(" · ") });
    setShowW(true); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSaveContract() {
    if (!contractForm.carId || !contractForm.month || !contractForm.amount) {
      toast_("Please select a vehicle, month, and enter amount"); return;
    }
    setSyncing(true);
    const notes = [contractForm.school, contractForm.learners ? contractForm.learners + " learners" : "", contractForm.notes].filter(Boolean).join(" · ");
    const dateStr = contractForm.month + "-01";
    const base = { car_id: contractForm.carId, week_start: dateStr, week_end: dateStr, km: 0, daily_km: null, amount: Number(contractForm.amount), paid: contractForm.paid, notes };
    if (editingContractId) {
      const { data, error } = await supabase.from("weeks").update(base).eq("id", editingContractId).select().single();
      if (!error) { setWeeks(w => w.map(x => x.id === editingContractId ? data : x)); toast_("✓ Contract updated"); setShowW(false); setEditingContractId(null); }
      else toast_("Error saving");
    } else {
      const { data, error } = await supabase.from("weeks").insert({ ...base, user_id: userId }).select().single();
      if (!error) { setWeeks(w => [data, ...w]); toast_("✓ Contract logged — " + fmt(Number(contractForm.amount))); setShowW(false); setContractForm({ carId: cars[0]?.id || "", month: today().slice(0,7), school: "", learners: "", amount: "", paid: true, notes: "" }); }
      else toast_("Error saving");
    }
    setSyncing(false);
  }

  function startEditContract(w) {
    const parts = (w.notes || "").split(" · ");
    setEditingContractId(w.id);
    setContractForm({ carId: w.car_id, month: w.week_start.slice(0, 7), school: parts[0] || "", learners: (parts[1] || "").replace(" learners", ""), amount: String(w.amount), paid: w.paid, notes: parts.slice(2).join(" · ") });
    setShowW(true); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // A cost marked as a service resets that maintenance counter (and logs a service record).
  async function applyServiceCounter(f) {
    if (!f.serviceFor || f.serviceFor === "none") return null;
    const car = cars.find(c => c.id === f.carId);
    if (!car) return null;
    let alert = null;
    if (f.serviceFor === "auto") {
      if (/oil|routine|mainten|mantain|service/i.test(f.notes || "") && !/align|balanc|tyre|tire/i.test(f.notes || "")) alert = (car.alerts || []).find(a => /oil/i.test(a.label));
    } else alert = (car.alerts || []).find(a => a.id === f.serviceFor);
    if (!alert) return null;
    const odo = Math.round(f.odometer ? Number(f.odometer) : odometerAt(car, weeks, f.date));
    if (odo <= Number(alert.lastDoneKm || 0)) return null; // never move a counter backwards
    const newAlerts = (car.alerts || []).map(a => a.id === alert.id ? { ...a, lastDoneKm: odo } : a);
    const { error } = await supabase.from("cars").update({ alerts: newAlerts }).eq("id", car.id);
    if (error) return null;
    setCars(cs => cs.map(x => x.id === car.id ? { ...x, alerts: newAlerts } : x));
    const { data: rec } = await supabase.from("service_records").insert({
      user_id: userId, car_id: car.id, alert_id: alert.id, alert_label: alert.label, date: f.date, odometer_km: odo,
      notes: "From cost entry: " + (f.notes || "service") + (f.odometer ? "" : " · odometer estimated from weekly km"),
    }).select().single();
    if (rec) setServiceRecords(r => [rec, ...r]);
    return alert.label + " counter reset at " + odo.toLocaleString() + " km";
  }

  async function handleSaveCost() {
    if (!cForm.carId || !cForm.date || !cForm.amount) return;
    setSyncing(true);
    if (editingCostId) {
      const updates = { car_id: cForm.carId, date: cForm.date, amount: Number(cForm.amount), category: cForm.category, notes: cForm.notes };
      const { data, error } = await supabase.from("costs").update(updates).eq("id", editingCostId).select().single();
      if (!error) {
        setCosts(c => c.map(x => x.id === editingCostId ? data : x));
        const resetMsg = await applyServiceCounter(cForm);
        toast_("✓ Cost updated" + (resetMsg ? " · " + resetMsg : ""));
        setShowC(false); setCForm(blankCost); setEditingCostId(null);
      } else toast_("Error saving");
    } else {
      const row = { car_id: cForm.carId, user_id: userId, date: cForm.date, amount: Number(cForm.amount), category: cForm.category, notes: cForm.notes };
      const { data, error } = await supabase.from("costs").insert(row).select().single();
      if (!error) { setCosts(c => [data, ...c]); const resetMsg = await applyServiceCounter(cForm); toast_("✓ Cost saved" + (resetMsg ? " · " + resetMsg : "")); setShowC(false); setCForm(f => ({ ...f, amount: "", notes: "", odometer: "", serviceFor: "auto" })); }
      else toast_("Error saving");
    }
    setSyncing(false);
  }

  function startEditCost(cost) {
    setEditingCostId(cost.id);
    setCForm({ carId: cost.car_id, date: cost.date, amount: String(cost.amount), category: cost.category, notes: cost.notes || "", serviceFor: "none", odometer: "" });
    setShowC(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelCostForm() {
    setShowC(false);
    setEditingCostId(null);
    setCForm(blankCost);
  }

  async function handleAddCar() {
    if (!newCar.name) return;
    setSyncing(true);
    const row = {
      user_id: userId, name: newCar.name, color: newCar.color,
      weekly_rate: Number(newCar.weeklyRate) || 130,
      odometer_baseline: Number(newCar.odometerBaseline) || 0,
      odometer_baseline_date: newCar.odometerDate || today(),
      alerts: DEFAULT_ALERTS(),
    };
    const { data, error } = await supabase.from("cars").insert(row).select().single();
    if (!error) {
      setCars(c => [...c, data]);
      toast_("✓ Car added");
      setShowAddCar(false);
      setNewCar({ name: "", color: C.cyan, weeklyRate: 130, odometerBaseline: "", odometerDate: today() });
    } else toast_("Error saving");
    setSyncing(false);
  }

  async function handleSaveOdometer(carId) {
    const reading = Number(odoForm.reading);
    if (isNaN(reading) || !odoForm.date) return;
    setSyncing(true);
    const { data, error } = await supabase.from("cars")
      .update({ odometer_baseline: reading, odometer_baseline_date: odoForm.date })
      .eq("id", carId).select().single();
    if (!error) {
      setCars(c => c.map(x => x.id === carId ? data : x));
      toast_("✓ Odometer updated");
      setEditingOdoCarId(null);
    } else toast_("Error saving");
    setSyncing(false);
  }

  function startEditDoc(doc) {
    setEditingDocId(doc.id);
    setDocForm({ carId: doc.car_id, type: doc.type, expiry: doc.expiry, start_date: doc.start_date || "", insurer: doc.insurer || "", notes: doc.notes || "", amount: doc.amount || "", photoFile: null, photoPreview: doc.photo_url || null });
    setShowDocForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelDocForm() {
    setShowDocForm(false);
    setEditingDocId(null);
    setDocForm(f => ({ ...f, expiry: "", notes: "", photoFile: null, photoPreview: null }));
  }

  async function handleSaveDoc() {
    if (!docForm.carId || !docForm.type || !docForm.expiry) return;
    setSyncing(true);
    let photoUrl = editingDocId ? (docForm.photoPreview && !docForm.photoFile ? docForm.photoPreview : null) : null;
    if (docForm.photoFile) {
      setUploadingPhoto(true);
      const ext = docForm.photoFile.name.split(".").pop() || "jpg";
      const path = userId + "/" + docForm.carId + "-" + Date.now() + "." + ext;
      const { error: uploadError } = await supabase.storage.from("doc-photos").upload(path, docForm.photoFile);
      setUploadingPhoto(false);
      if (!uploadError) {
        const { data: urlData } = supabase.storage.from("doc-photos").getPublicUrl(path);
        photoUrl = urlData?.publicUrl || null;
      }
    }
    if (editingDocId) {
      const updates = { car_id: docForm.carId, type: docForm.type, expiry: docForm.expiry, start_date: docForm.start_date || null, insurer: docForm.insurer || null, notes: docForm.notes, amount: docForm.amount ? Number(docForm.amount) : null, photo_url: photoUrl };
      const { data, error } = await supabase.from("docs").update(updates).eq("id", editingDocId).select().single();
      if (!error) {
        setDocs(d => d.map(x => x.id === editingDocId ? data : x).sort((a, b) => new Date(a.expiry) - new Date(b.expiry)));
        toast_("✓ Document updated");
        cancelDocForm();
      } else toast_("Error saving");
    } else {
      const row = { car_id: docForm.carId, user_id: userId, type: docForm.type, expiry: docForm.expiry, start_date: docForm.start_date || null, insurer: docForm.insurer || null, notes: docForm.notes, amount: docForm.amount ? Number(docForm.amount) : null, photo_url: photoUrl };
      const { data, error } = await supabase.from("docs").insert(row).select().single();
      if (!error) {
        setDocs(d => [...d, data].sort((a, b) => new Date(a.expiry) - new Date(b.expiry)));
        toast_("✓ Document saved");
        cancelDocForm();
      } else toast_("Error saving");
    }
    setSyncing(false);
  }

  function startEditIncident(inc) {
    if (!inc) { setEditingIncidentId(null); return; }
    setEditingIncidentId(inc.id);
    setIncidentForm({
      carId: inc.car_id,
      date: inc.date,
      description: inc.description || "",
      repairShop: inc.repair_shop || "",
      status: inc.status || "Quoted",
      quotationAmount: inc.quotation_amount ? String(inc.quotation_amount) : "",
      repairAmount: inc.repair_amount ? String(inc.repair_amount) : "",
      notes: inc.notes || "",
      insuranceCovered: !!inc.insurance_covered,
      photoFiles: [], // can't re-edit uploaded photos, only add new ones
    });
  }

  async function handleSaveIncident() {
    if (!incidentForm.carId || !incidentForm.date || !incidentForm.description) {
      toast_("Add a date and description first"); return;
    }
    setSyncing(true);
    const photoUrls = [];
    if (incidentForm.photoFiles?.length) {
      setUploadingPhoto(true);
      for (const { file } of incidentForm.photoFiles) {
        const ext = file.name.split(".").pop() || "jpg";
        const path = `${userId}/${incidentForm.carId}-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("incident-photos").upload(path, file);
        if (!uploadError) {
          const { data: urlData } = supabase.storage.from("incident-photos").getPublicUrl(path);
          if (urlData?.publicUrl) photoUrls.push(urlData.publicUrl);
        }
      }
      setUploadingPhoto(false);
    }

    if (editingIncidentId) {
      // Update — keep existing photos, append any new ones
      const existing = incidents.find(i => i.id === editingIncidentId);
      const existingPhotos = existing?.photo_urls || [];
      const allPhotos = [...existingPhotos, ...photoUrls];
      const updates = {
        car_id: incidentForm.carId, date: incidentForm.date,
        description: incidentForm.description, repair_shop: incidentForm.repairShop,
        status: incidentForm.status,
        quotation_amount: incidentForm.quotationAmount ? Number(incidentForm.quotationAmount) : null,
        repair_amount: incidentForm.repairAmount ? Number(incidentForm.repairAmount) : null,
        photo_urls: allPhotos.length ? allPhotos : null,
        notes: incidentForm.notes,
        insurance_covered: !!incidentForm.insuranceCovered,
      };
      const { data, error } = await supabase.from("incidents").update(updates).eq("id", editingIncidentId).select().single();
      if (!error) {
        setIncidents(i => i.map(x => x.id === editingIncidentId ? data : x));
        toast_("✓ Incident updated");
        setEditingIncidentId(null);
        setIncidentForm({ carId: cars[0]?.id || "", date: today(), description: "", repairShop: "", status: "Quoted", quotationAmount: "", repairAmount: "", notes: "", insuranceCovered: false, photoFiles: [] });
      } else toast_("Error saving");
    } else {
      const row = {
        user_id: userId, car_id: incidentForm.carId, date: incidentForm.date,
        description: incidentForm.description, repair_shop: incidentForm.repairShop,
        status: incidentForm.status,
        quotation_amount: incidentForm.quotationAmount ? Number(incidentForm.quotationAmount) : null,
        repair_amount: incidentForm.repairAmount ? Number(incidentForm.repairAmount) : null,
        photo_urls: photoUrls.length ? photoUrls : null,
        notes: incidentForm.notes,
        insurance_covered: !!incidentForm.insuranceCovered,
      };
      const { data, error } = await supabase.from("incidents").insert(row).select().single();
      if (!error) {
        setIncidents(i => [data, ...i]);
        toast_("✓ Incident logged");
        setShowIncidentForm(false);
        setIncidentForm({ carId: cars[0]?.id || "", date: today(), description: "", repairShop: "", status: "Quoted", quotationAmount: "", repairAmount: "", notes: "", insuranceCovered: false, photoFiles: [] });
      } else toast_("Error saving");
    }
    setSyncing(false);
  }

  async function updateIncidentStatus(id, status) {
    const { error } = await supabase.from("incidents").update({ status }).eq("id", id);
    if (!error) setIncidents(i => i.map(x => x.id === id ? { ...x, status } : x));
  }

  async function togglePaid(id, current) {
    const patch = { paid: !current, paid_amount: null, paid_on: !current ? today() : null };
    const { error } = await supabase.from("weeks").update(patch).eq("id", id);
    if (!error) setWeeks(w => w.map(x => x.id === id ? { ...x, ...patch } : x));
  }

  async function markDone(carId, alertId) {
    const car = cars.find(c => c.id === carId);
    const km = currentOdometer(car, weeks);
    const newAlerts = (car.alerts || []).map(a => a.id === alertId ? { ...a, lastDoneKm: km } : a);
    const { error } = await supabase.from("cars").update({ alerts: newAlerts }).eq("id", carId);
    if (!error) { setCars(c => c.map(x => x.id === carId ? { ...x, alerts: newAlerts } : x)); toast_("✓ Marked done"); }
  }

  async function handleSaveServiceRecord(car) {
    if (!serviceForm.date || !serviceForm.odometerKm) { toast_("Add a date and odometer reading first"); return; }
    setSyncing(true);

    let photoUrl = null;
    if (serviceForm.photoFile) {
      setUploadingPhoto(true);
      const ext = serviceForm.photoFile.name.split(".").pop() || "jpg";
      const path = `${userId}/${car.id}-${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("service-photos").upload(path, serviceForm.photoFile);
      setUploadingPhoto(false);
      if (uploadError) {
        toast_("Photo upload failed — saving record without it");
      } else {
        const { data: urlData } = supabase.storage.from("service-photos").getPublicUrl(path);
        photoUrl = urlData?.publicUrl || null;
      }
    }

    const matchedAlert = (car.alerts || []).find(a => a.id === serviceForm.alertId);

    // Build notes from sticker fields so all the info is preserved
    const stickerDetails = [
      serviceForm.garage && `Garage: ${serviceForm.garage}`,
      serviceForm.serviceType && `Service type: ${serviceForm.serviceType}`,
      serviceForm.itemsDone?.length && `Done: ${serviceForm.itemsDone.join(", ")}`,
      serviceForm.nextServiceKm && `Next service due: ${Number(serviceForm.nextServiceKm).toLocaleString()} km`,
      serviceForm.notes,
    ].filter(Boolean).join(" · ");

    const row = {
      user_id: userId,
      car_id: car.id,
      alert_id: serviceForm.alertId || null,
      alert_label: matchedAlert ? matchedAlert.label : (serviceForm.serviceType ? `Type ${serviceForm.serviceType} Service` : "Service"),
      date: serviceForm.date,
      odometer_km: Number(serviceForm.odometerKm),
      photo_url: photoUrl,
      notes: stickerDetails || null,
    };

    const { data, error } = await supabase.from("service_records").insert(row).select().single();
    if (error) {
      toast_("Error saving service record");
      setSyncing(false);
      return;
    }
    setServiceRecords(r => [data, ...r]);

    // Auto-update the matching maintenance alert
    // If sticker has a "Next Service Due" km, use that to set the interval more accurately
    if (serviceForm.alertId) {
      const currentKm = Number(serviceForm.odometerKm);
      const nextKm = Number(serviceForm.nextServiceKm);
      const newAlerts = (car.alerts || []).map(a => {
        if (a.id !== serviceForm.alertId) return a;
        const updated = { ...a, lastDoneKm: currentKm };
        // If sticker gives next service km, recalculate the interval from it
        if (nextKm && nextKm > currentKm) {
          updated.intervalKm = nextKm - currentKm;
        }
        return updated;
      });
      const { error: alertError } = await supabase.from("cars").update({ alerts: newAlerts }).eq("id", car.id);
      if (!alertError) setCars(c => c.map(x => x.id === car.id ? { ...x, alerts: newAlerts } : x));
    }

    toast_("✓ Service record saved");
    setShowServiceForm(null);
    setServiceForm({ alertId: "", date: today(), odometerKm: "", nextServiceKm: "", itemsDone: [], serviceType: "A", garage: "", notes: "", photoFile: null, photoPreview: null });
    setSyncing(false);
  }

  async function deleteServiceRecord(id) {
    const record = serviceRecords.find(r => r.id === id);
    const { error } = await supabase.from("service_records").delete().eq("id", id);
    if (!error) {
      setServiceRecords(r => r.filter(x => x.id !== id));
      // Best-effort cleanup of the stored photo, ignore failures
      if (record?.photo_url) {
        try {
          const path = record.photo_url.split("/service-photos/")[1];
          if (path) await supabase.storage.from("service-photos").remove([path]);
        } catch { /* non-critical */ }
      }
      toast_("Record deleted");
    }
  }

  async function del(table, id, setter) {
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (!error) setter(prev => prev.filter(x => x.id !== id));
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  async function completeOnboarding(selectedSector, displayName) {
    // First try update (row already exists)
    const { data: updated, error: updateErr } = await supabase
      .from("profiles")
      .update({ sector: selectedSector, display_name: displayName || null, onboarded: true })
      .eq("id", userId)
      .select().single();

    if (!updateErr && updated) {
      setProfile(updated);
      return;
    }

    // Row doesn't exist yet — insert it
    const { data: inserted, error: insertErr } = await supabase
      .from("profiles")
      .insert({ id: userId, sector: selectedSector, display_name: displayName || null, onboarded: true })
      .select().single();

    if (!insertErr && inserted) {
      setProfile(inserted);
      return;
    }

    // DB failed for some reason — set locally so user isn't stuck
    setProfile({ id: userId, sector: selectedSector, onboarded: true, tier: "free" });
  }

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", background: C.bg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
        <div style={{ color: C.cyan, fontSize: 40 }}>⚡</div>
        <div style={{ color: C.muted, fontSize: 13 }}>Loading your fleet...</div>
      </div>
    );
  }

  // Show onboarding only if no profile at all, or onboarded is explicitly false AND no sector set
  if (!profile || (!profile.onboarded && !profile.sector)) {
    return <Onboarding onComplete={completeOnboarding} />;
  }

  const sector = profile.sector || "ridehailing";
  const cfg = getSectorCfg(sector);

  const nav = [
    { id: "dashboard", label: "Home" },
    { id: "weekly", label: cfg.incomeTab },
    { id: "costs", label: "Costs" },
    { id: "cash", label: "Cash" },
    { id: "analytics", label: "Insights" },
    { id: "compliance", label: "Docs" },
    { id: "incidents", label: "Issues" },
    { id: "cars", label: cfg.vehiclesLabel, icon: cfg.icon },
  ];

  return (
    <div style={S.app}>
      {toast && <div style={{ position: "fixed", top: 14, right: 14, background: C.green, color: "#000", padding: "9px 18px", borderRadius: 8, fontWeight: 700, fontSize: 13, zIndex: 999, boxShadow: `0 4px 20px ${C.green}44` }}>{toast}</div>}
      {syncing && <div style={{ position: "fixed", top: 0, left: 0, right: 0, height: 2, background: C.cyan, zIndex: 1000 }} />}

      <header style={S.header}>
        <div style={S.logo}>⚡ FleetMate</div>
        <span style={{ fontSize: 10, color: C.muted, background: C.faint, borderRadius: 6, padding: "3px 8px", marginLeft: 2 }}>{cfg.icon} {cfg.label}</span>
        {(allAlerts.length + docAlerts.length) > 0 && (
          <span onClick={() => setView(docAlerts.length ? "compliance" : "cars")}
            style={{ background: C.amber + "22", color: C.amber, borderRadius: 99, padding: "3px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer", border: "1px solid " + C.amber + "44" }}>
            ⚠ {allAlerts.length + docAlerts.length}
          </span>
        )}
        <button onClick={signOut} style={{ marginLeft: "auto", background: "transparent", color: C.muted, border: "1px solid " + C.border, borderRadius: 8, padding: "5px 12px", cursor: "pointer", fontSize: 11 }}>Sign out</button>
      </header>

      {/* Bottom tab bar — primary navigation */}
      <nav style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: C.surface + "f0", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", borderTop: "1px solid " + C.border, display: "flex", zIndex: 99, height: 58, alignItems: "stretch", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}>
        {nav.map(n => {
          const icons = { dashboard: "◈", weekly: "📅", costs: "💸", cash: "💵", analytics: "📈", compliance: "🛡️", incidents: "🔧" };
          const icon = n.icon || icons[n.id] || "●";
          const active = view === n.id;
          return (
            <button key={n.id} onClick={() => setView(n.id)} style={{ flex: "0 0 auto", minWidth: 56, background: "transparent", border: "none", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, color: active ? C.cyan : C.muted, transition: "color 0.15s", position: "relative", padding: "0 4px" }}>
              {active && <div style={{ position: "absolute", top: 0, left: "20%", right: "20%", height: 2, background: C.cyan, borderRadius: "0 0 3px 3px" }} />}
              <span style={{ fontSize: 16, lineHeight: 1 }}>{icon}</span>
              <span style={{ fontSize: 8, fontWeight: active ? 700 : 500, letterSpacing: "0.02em" }}>{n.label}</span>
            </button>
          );
        })}
      </nav>

      {view === "dashboard" && (
        <Dashboard cars={cars} weeks={weeks} costs={allCosts} incidents={incidents} docs={docs} movements={movements} allAlerts={allAlerts} docAlerts={docAlerts} paymentAlerts={paymentAlerts} missingWeekAlerts={missingWeekAlerts} carName={carName} setView={setView} sector={sector} />
      )}

      {view === "analytics" && (
        <Analytics cars={cars} weeks={weeks} costs={allCosts} incidents={incidents} docs={docs} setView={setView} />
      )}

      {view === "weekly" && (
        <Weekly
          weeks={weeks} cars={cars} filterCar={filterCar} setFilterCar={setFilterCar}
          carColor={carColor} carName={carName} togglePaid={togglePaid} del={del} setWeeks={setWeeks}
          showW={showW} setShowW={setShowW} wForm={wForm} setWForm={setWForm}
          editingWeekId={editingWeekId} setEditingWeekId={setEditingWeekId}
          activeDay={activeDay} setActiveDay={setActiveDay} syncing={syncing} blankDaily={blankDaily}
          onSaveWeek={handleSaveWeek} onCancelWeekForm={cancelWeekForm}
          onStartEditWeek={sector === "haulage" ? startEditTrip : sector === "schoolbus" ? startEditContract : startEditWeek}
          cfg={cfg} sector={sector}
          dailyForm={dailyForm} setDailyForm={setDailyForm} editingDailyId={editingDailyId}
          onSaveDaily={handleSaveDaily} onCancelDaily={() => { setShowW(false); setEditingDailyId(null); }}
          tripForm={tripForm} setTripForm={setTripForm} editingTripId={editingTripId}
          onSaveTrip={handleSaveTrip} onCancelTrip={() => { setShowW(false); setEditingTripId(null); }}
          contractForm={contractForm} setContractForm={setContractForm} editingContractId={editingContractId}
          onSaveContract={handleSaveContract} onCancelContract={() => { setShowW(false); setEditingContractId(null); }}
        />
      )}

      {view === "costs" && (
        <Costs
          costs={allCosts} cars={cars} filterCar={filterCar} setFilterCar={setFilterCar}
          carColor={carColor} carName={carName} del={del} setCosts={setCosts}
          showC={showC} setShowC={setShowC} cForm={cForm} setCForm={setCForm}
          editingCostId={editingCostId} setEditingCostId={setEditingCostId}
          syncing={syncing} blankCost={blankCost}
          onSaveCost={handleSaveCost} onCancelCostForm={cancelCostForm} onStartEditCost={startEditCost}
        />
      )}

      {view === "cash" && (
        <CashLedger
          weeks={weeks} costs={allCosts} docs={docs} incidents={incidents}
          movements={movements} setMovements={setMovements}
          syncing={syncing} setSyncing={setSyncing}
          userId={userId} setView={setView}
        />
      )}

      {view === "compliance" && (
        <Docs
          docs={docs} cars={cars} del={del} setDocs={setDocs}
          showForm={showDocForm} setShowForm={setShowDocForm}
          form={docForm} setForm={setDocForm} syncing={syncing} uploading={uploadingPhoto}
          onSaveDoc={handleSaveDoc} onCancelDoc={cancelDocForm}
          editingDocId={editingDocId} onStartEditDoc={startEditDoc}
          incidents={[]} setIncidents={setIncidents}
          incidentForm={incidentForm} setIncidentForm={setIncidentForm}
          showIncidentForm={false} setShowIncidentForm={() => {}}
          onSaveIncident={handleSaveIncident} updateIncidentStatus={updateIncidentStatus}
          onStartEditIncident={startEditIncident} editingIncidentId={editingIncidentId}
          carName={carName} carColor={carColor}
          cfg={cfg}
          hideIncidents
        />
      )}

      {view === "incidents" && (
        <Docs
          docs={[]} cars={cars} del={del} setDocs={setDocs}
          showForm={false} setShowForm={() => {}}
          form={docForm} setForm={setDocForm} syncing={syncing} uploading={uploadingPhoto}
          onSaveDoc={handleSaveDoc} onCancelDoc={cancelDocForm}
          editingDocId={editingDocId} onStartEditDoc={startEditDoc}
          incidents={incidents} setIncidents={setIncidents}
          incidentForm={incidentForm} setIncidentForm={setIncidentForm}
          showIncidentForm={showIncidentForm} setShowIncidentForm={setShowIncidentForm}
          onSaveIncident={handleSaveIncident} updateIncidentStatus={updateIncidentStatus}
          onStartEditIncident={startEditIncident} editingIncidentId={editingIncidentId}
          carName={carName} carColor={carColor}
          hideCompliance
        />
      )}

      {view === "cars" && (
        <Cars
          cars={cars} weeks={weeks} carStats={carStats}
          showAddCar={showAddCar} setShowAddCar={setShowAddCar}
          newCar={newCar} setNewCar={setNewCar} syncing={syncing}
          onAddCar={handleAddCar}
          editingOdoCarId={editingOdoCarId} setEditingOdoCarId={setEditingOdoCarId}
          odoForm={odoForm} setOdoForm={setOdoForm} onSaveOdometer={handleSaveOdometer}
          cfg={cfg}
        />
      )}
    </div>
  );
}

export default function App(props) {
  return (
    <ErrorBoundary>
      <AppInner {...props} />
    </ErrorBoundary>
  );
}
