/*
 * NWS Alerts Card
 * A small tile for the dashboard. Tap it and a popup shows every active National
 * Weather Service alert: what, how long, impacts and what to do, plus the radar loop.
 * Data: the sensor of the "NWS Alerts" integration that has an `Alerts` attribute.
 * The words are always the NWS's own; the card only leaves parts out (see "Full text").
 */

const VERSION = "0.1.1";
const CARD = "nws-alerts-card";

const DEFAULTS = {
  title: "Weather alerts",
};
/** Most serious first. */
const LEVELS = {
  warning: { rank: 0, icon: "mdi:alert-octagon" },
  watch: { rank: 1, icon: "mdi:eye-outline" },
  advisory: { rank: 2, icon: "mdi:alert-circle-outline" },
  other: { rank: 3, icon: "mdi:information-outline" },
};
const SEVERITY = ["Extreme", "Severe", "Moderate", "Minor"];
const ICONS = [
  [/tornado/i, "mdi:weather-tornado"],
  [/hurricane|tropical|storm surge/i, "mdi:weather-hurricane"],
  [/flood/i, "mdi:home-flood"],
  [/thunder/i, "mdi:weather-lightning"],
  [/ice|freezing/i, "mdi:snowflake-alert"],
  [/snow|winter|blizzard/i, "mdi:weather-snowy-heavy"],
  [/cold|freeze|frost|chill/i, "mdi:snowflake-thermometer"],
  [/heat/i, "mdi:weather-sunny-alert"],
  [/wind|gale/i, "mdi:weather-windy"],
  [/fog/i, "mdi:weather-fog"],
  [/rip current|surf|beach|marine|small craft|coastal/i, "mdi:waves"],
  [/fire|red flag/i, "mdi:fire-alert"],
  [/air quality|smoke/i, "mdi:smog"],
];
/** NWS section heading → our label. Sections that aren't listed are only in "Full text". */
const LABELS = { WHAT: "What", HAZARD: "Danger", HAZARDS: "Danger", IMPACT: "Impacts", IMPACTS: "Impacts" };
const AMOUNT = /\d[^.]*\b(inch|inches|mph|knots|feet|foot|degrees|percent|miles)\b/i;

/* ------------------------------------------------------------------ */
/* Helpers (exported for tests)                                       */
/* ------------------------------------------------------------------ */

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function levelOf(event) {
  if (/warning|emergency/i.test(event)) return "warning";
  if (/watch/i.test(event)) return "watch";
  if (/advisory|statement|alert/i.test(event)) return "advisory";
  return "other";
}

export function iconOf(event) {
  return ICONS.find(([re]) => re.test(event))?.[1] || LEVELS[levelOf(event)].icon;
}

/** Join lines that were only wrapped; keep paragraphs and "- " points. */
export function unwrap(text) {
  return String(text ?? "")
    .replace(/\r/g, "")
    .replace(/[ \t]*\n(?!\s*\n|\s*[-*] )[ \t]*/g, (m, i, s) => (s[i - 1] === "\n" ? "\n" : " "))
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Split "* WHAT...text" / "HAZARD...text" into { intro, sections: [[heading, text]] }. */
export function splitSections(description) {
  const re = /(?:^|\n)[ \t]*(?:\* ?)?([A-Z][A-Z /&]{2,40})\.\.\.(?=\s*\S)/g;
  const text = String(description ?? "").replace(/\r/g, "");
  const marks = [...text.matchAll(re)];
  const intro = unwrap(marks.length ? text.slice(0, marks[0].index) : text);
  const sections = marks.map((m, i) => [m[1].trim(), unwrap(text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length))]);
  return { intro, sections };
}

/** What the popup shows for one alert: [[label, text]]. Only whole NWS sentences, never reworded. */
export function summarize(alert) {
  const { intro, sections } = splitSections(alert.Description);
  const rows = [];
  if (!sections.some(([h]) => h === "WHAT") && intro) rows.push(["What", intro]);
  for (const [h, t] of sections) if (LABELS[h]) rows.push([LABELS[h], t]);
  // Numbers (rain, wind, snow...) are often buried in the details: bring those sentences up.
  const details = sections.filter(([h]) => h === "ADDITIONAL DETAILS").map(([, t]) => t).join("\n");
  const amounts = details
    .split(/\n|(?<=[.!?])\s+(?=[A-Z])/)
    .map((x) => x.replace(/^\s*- /, "").trim())
    .filter((x) => AMOUNT.test(x))
    .slice(0, 2);
  if (amounts.length) rows.splice(rows.findIndex(([l]) => l === "What" || l === "Danger") + 1, 0, ["Amounts", amounts.join(" ")]);
  if (!rows.length && alert.Headline) rows.push(["What", alert.Headline]);
  const todo = unwrap(alert.Instruction);
  if (todo && !/^none$/i.test(todo)) rows.push(["What to do", todo]);
  return rows;
}

const time = (v) => {
  const t = Date.parse(v ?? "");
  return Number.isFinite(t) ? t : null;
};

/** Start, end and progress. `Ends` is when the weather ends; `Expires` only when the message does. */
export function timing(alert, now) {
  const start = time(alert.Onset) ?? time(alert.Sent);
  const ends = time(alert.Ends);
  const end = ends ?? time(alert.Expires);
  const state = start != null && now < start ? "future" : end != null && now >= end ? "over" : "now";
  const pct = start != null && end != null && end > start ? Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100)) : null;
  return { start, end, open: ends == null, state, pct };
}

/** Active alerts, no doubles (the same alert arrives once per zone), most serious first. */
export function prepare(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((a) => {
      if (!a?.Event || a.Type === "Cancel" || /^(test|exercise|draft)$/i.test(a.Status || "")) return false;
      const keys = [a.ID, `${a.Event}|${a.Ends || a.Expires}|${a.Description}`].filter(Boolean);
      const dup = keys.some((k) => seen.has(k));
      keys.forEach((k) => seen.add(k));
      return !dup;
    })
    .sort((a, b) => {
      const sev = (x) => (SEVERITY.indexOf(x.Severity) + 5) % 5;
      return LEVELS[levelOf(a.Event)].rank - LEVELS[levelOf(b.Event)].rank || sev(a) - sev(b) || (time(a.Onset) ?? 0) - (time(b.Onset) ?? 0);
    });
}

/** "Thu 7:00 PM", "7:00 PM" today, "Jan 3, 7:00 PM" when more than 6 days away. */
export function when(t, now, { timeZone, language = "en", hour12 } = {}) {
  const f = (o) => {
    try {
      return new Intl.DateTimeFormat(language, { timeZone, ...o }).format(t);
    } catch {
      return new Intl.DateTimeFormat("en", o).format(t);
    }
  };
  const day = (x) => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone }).format(x);
    } catch {
      return new Intl.DateTimeFormat("en-CA").format(x);
    }
  };
  const clock = f({ hour: "numeric", minute: "2-digit", hour12 });
  if (day(t) === day(now)) return clock;
  if (Math.abs(t - now) < 6 * 864e5) return `${f({ weekday: "short" })} ${clock}`;
  return `${f({ month: "short", day: "numeric" })}, ${clock}`;
}

export function findEntity(states) {
  return Object.keys(states || {}).find((id) => id.startsWith("sensor.") && Array.isArray(states[id].attributes?.Alerts));
}

/* ------------------------------------------------------------------ */
/* Styles                                                             */
/* ------------------------------------------------------------------ */

const CSS = `
:host { display: block; height: 100%; --na-muted: var(--secondary-text-color); --na-line: var(--divider-color, rgba(127,127,127,.2));
  --na-soft: color-mix(in srgb, var(--primary-text-color) 7%, transparent); --na-card: var(--ha-card-background, var(--card-background-color, #fff)); }
.warning { --lv: var(--red-color, #f44336); }
.watch { --lv: var(--orange-color, #ff9800); }
.advisory { --lv: var(--amber-color, #ffc107); }
.other { --lv: var(--blue-color, #2196f3); }
.none { --lv: var(--green-color, #4caf50); }
.unknown { --lv: var(--disabled-color, #9e9e9e); }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
button:focus-visible, a:focus-visible, summary:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
ha-card { height: 100%; box-sizing: border-box; overflow: hidden; }
.tile { width: 100%; height: 100%; min-height: 56px; box-sizing: border-box; padding: 10px 6px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; text-align: center; color: var(--primary-text-color); }
.tile.h { flex-direction: row; justify-content: flex-start; text-align: left; padding: 10px; gap: 10px; }
.ti { position: relative; flex: none; width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: var(--lv); background: color-mix(in srgb, var(--lv) 20%, transparent); }
.ti ha-icon { --mdc-icon-size: 24px; }
.n { position: absolute; top: -4px; right: -6px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; background: var(--lv); color: #000; font-size: 11px; line-height: 18px; font-weight: 700; }
.warning .n, .other .n { color: #fff; }
.tx { min-width: 0; max-width: 100%; display: flex; flex-direction: column; }
.tn { font-size: 14px; line-height: 18px; font-weight: 500; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.long { padding: 4px 4px; gap: 4px; }
.long .tn { font-size: 13px; line-height: 15px; -webkit-line-clamp: 3; }
.dlg:focus { outline: none; }
.tile.h { padding: 4px 10px; }
.tile.h.long .tn { -webkit-line-clamp: 2; }
.ts { font-size: 12px; line-height: 16px; opacity: .75; }
.back { position: fixed; inset: 0; background: rgba(0,0,0,.45); animation: fade .15s ease; }
.dlg { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); box-sizing: border-box; width: min(680px, calc(100vw - 48px)); max-height: calc(100vh - 48px); overflow: auto;
  background: var(--na-card); color: var(--primary-text-color); border-radius: var(--ha-card-border-radius, 16px); padding: 0 24px 22px; box-shadow: 0 12px 40px rgba(0,0,0,.35);
  font-family: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, Roboto, sans-serif)); font-size: 15px; line-height: 1.45; animation: fade .18s ease; }
.hd { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 10px; padding: 16px 0 10px; background: var(--na-card); }
.hd h2 { flex: 1; min-width: 0; margin: 0; font-size: 1.25rem; font-weight: 600; }
.hd .c { color: var(--na-muted); font-size: .9rem; white-space: nowrap; }
.x { width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: var(--na-muted); }
.x:hover { background: var(--na-soft); }
.al { border-radius: 14px; border-left: 4px solid var(--lv); background: color-mix(in srgb, var(--lv) 8%, transparent); padding: 14px 16px; margin-bottom: 12px; }
.ah { display: flex; align-items: center; gap: 12px; }
.ah h3 { margin: 0; font-size: 1.15rem; line-height: 1.25; font-weight: 600; }
.ah .tx { flex: 1; }
.tm { font-size: .95rem; }
.tg { color: var(--na-muted); font-size: .85rem; }
.bar { height: 5px; border-radius: 3px; margin: 12px 0 2px; background: color-mix(in srgb, var(--lv) 22%, transparent); overflow: hidden; }
.bar i { display: block; height: 100%; border-radius: 3px; background: var(--lv); }
dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px 16px; margin: 12px 0 0; }
dt { color: var(--na-muted); font-size: .88rem; line-height: 1.55; }
dd { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
.do { font-weight: 500; }
details { margin-top: 12px; font-size: .9rem; }
summary { cursor: pointer; color: var(--primary-color); font-weight: 500; padding: 4px 0; }
.full { white-space: pre-line; overflow-wrap: anywhere; color: var(--na-muted); margin-top: 6px; }
.full b { color: var(--primary-text-color); font-weight: 600; }
a { color: var(--primary-color); }
.empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 28px 12px; text-align: center; color: var(--na-muted); }
.empty .ti { width: 56px; height: 56px; }
.empty .ti ha-icon { --mdc-icon-size: 34px; }
.ft { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 4px; }
.pill { height: 40px; padding: 0 16px 0 12px; border-radius: 20px; background: var(--na-soft); font-weight: 600; font-size: .92rem; display: flex; align-items: center; gap: 6px; }
.pill.on { background: color-mix(in srgb, var(--primary-color) 20%, transparent); color: var(--primary-color); }
.pill ha-icon { --mdc-icon-size: 20px; }
.up { margin-left: auto; color: var(--na-muted); font-size: .85rem; }
.up.bad { color: var(--warning-color, #ffa600); }
.rd { margin-top: 12px; }
.rd img { display: block; width: 100%; border-radius: 12px; background: var(--na-soft); min-height: 120px; }
.rd p { margin: 6px 0 0; color: var(--na-muted); font-size: .85rem; }
[hidden] { display: none !important; }
@media (max-width: 600px) {
  .dlg { top: auto; bottom: 0; left: 0; transform: none; width: 100%; max-height: 90vh; border-radius: 18px 18px 0 0; padding: 0 14px calc(16px + env(safe-area-inset-bottom)); animation: sheet .22s ease; }
  dl { grid-template-columns: minmax(0, 1fr); gap: 0; }
  dd { margin-bottom: 9px; }
  .al { padding: 12px 13px; }
}
@media (prefers-reduced-motion: reduce) { .dlg, .back { animation: none; } }
@keyframes fade { from { opacity: 0; } }
@keyframes sheet { from { transform: translateY(40px); opacity: 0; } }
`;

/* ------------------------------------------------------------------ */
/* Card                                                               */
/* ------------------------------------------------------------------ */

const Base = globalThis.HTMLElement ?? class {};

class NwsAlertsCard extends Base {
  constructor() {
    super();
    this._full = new Set(); // alerts with "Full text" open
    this._radar = false;
    this._onKey = (e) => {
      if (e.key === "Escape") this._close();
    };
  }

  static getStubConfig(hass) {
    const entity = findEntity(hass?.states);
    return entity ? { entity } : {};
  }

  static getConfigElement() {
    return document.createElement(`${CARD}-editor`);
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    if (config.radar && !/^[A-Za-z]{4}$/.test(config.radar)) throw new Error("'radar' must be a 4-letter station, e.g. KFFC");
    this._config = { ...DEFAULTS, ...config };
    this._render();
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!old || this._ids().some((id) => old.states[id] !== hass.states[id])) this._render();
  }

  get hass() {
    return this._hass;
  }

  connectedCallback() {
    this._tick = setInterval(() => this._render(), 60000); // keeps "until" and the bars current
    this._render();
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    this._close();
  }

  getCardSize() {
    return 2;
  }

  getGridOptions() {
    return { columns: 3, rows: 2, min_columns: 3, min_rows: 1 };
  }

  /* ---------------- model ---------------- */

  _entity() {
    return this._config?.entity || findEntity(this._hass?.states);
  }

  _ids() {
    return [this._entity(), this._config?.updated_entity].filter(Boolean);
  }

  _now() {
    return Date.now();
  }

  /** alerts = null when there is no data: never show that as "no alerts". */
  _model() {
    const st = this._hass?.states[this._entity()];
    const ok = st && !["unavailable", "unknown"].includes(st.state);
    const listed = ok ? prepare(st.attributes?.Alerts) : [];
    // A count without details also isn't "no alerts".
    const alerts = !ok || (!listed.length && !Array.isArray(st.attributes?.Alerts) && Number(st.state) > 0) ? null : listed.filter((a) => timing(a, this._now()).state !== "over");
    return { alerts, now: this._now() };
  }

  _when(t, now) {
    const l = this._hass?.locale || {};
    const hour12 = l.time_format === "12" ? true : l.time_format === "24" ? false : undefined;
    return when(t, now, { timeZone: this._hass?.config?.time_zone, language: l.language || "en", hour12 });
  }

  _timeText(a, now) {
    const t = timing(a, now);
    if (t.state === "future") return `${this._when(t.start, now)}${t.end != null ? ` to ${this._when(t.end, now)}` : ""}`;
    if (t.end == null) return "Until further notice";
    return `Until ${this._when(t.end, now)}`;
  }

  /* ---------------- render ---------------- */

  _render() {
    if (!this._hass || !this._config || !this.attachShadow) return;
    const m = this._model();
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" }).innerHTML = `<style>${CSS}</style><ha-card></ha-card>`;
      this.shadowRoot.addEventListener("click", () => this._open());
    }
    this._set(this.shadowRoot.querySelector("ha-card"), this._tileHtml(m));
    if (this._pop) this._drawPopup(m);
  }

  /** Only touch the DOM when something changed (keeps scroll, focus and the radar loop). */
  _set(el, html) {
    if (el._html === html) return;
    el._html = html;
    el.innerHTML = html;
  }

  _tileHtml({ alerts, now }) {
    const c = this._config;
    const top = alerts?.[0];
    const level = !alerts ? "unknown" : top ? levelOf(top.Event) : "none";
    const icon = !alerts ? "mdi:cloud-question-outline" : top ? iconOf(top.Event) : "mdi:shield-check-outline";
    const name = !alerts ? "No alert data" : top ? top.Event : "No alerts";
    const n = alerts?.length > 1 ? `<span class="n">${alerts.length}</span>` : "";
    const sub = top ? this._timeText(top, now) : "";
    return `<button class="tile ${level}${c.horizontal ? " h" : ""}${name.length > 22 ? " long" : ""}" aria-haspopup="dialog" title="${esc(c.title)}">
      <span class="ti"><ha-icon icon="${icon}"></ha-icon>${n}</span>
      <span class="tx"><span class="tn">${esc(name)}</span>${sub ? `<span class="ts">${esc(sub)}</span>` : ""}</span>
    </button>`;
  }

  _alertHtml(a, now) {
    const level = levelOf(a.Event);
    const t = timing(a, now);
    const county = this._config.county;
    const inArea = county && String(a.AreasAffected || "").split(";").some((x) => x.trim().toLowerCase().includes(county.toLowerCase()));
    const tags = [a.Severity, a.Certainty].filter((x) => x && x !== "Unknown").map(esc);
    if (inArea) tags.push(`includes ${esc(county)}`);
    const rows = summarize(a).map(([l, x]) => `<dt>${l}</dt><dd${l === "What to do" ? ' class="do"' : ""}>${esc(x)}</dd>`).join("");
    const key = a.ID || a.Event;
    const { intro, sections } = splitSections(a.Description);
    const link = (x) => esc(x).replace(/https?:\/\/[^\s<]+[^\s<.,)]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
    const full = [a.Headline ? link(a.Headline) : "", link(intro), ...sections.map(([h, x]) => `<b>${esc(h)}</b>\n${link(x)}`), a.AreasAffected ? `<b>AREAS</b>\n${link(a.AreasAffected)}` : ""].filter(Boolean).join("\n\n");
    return `<section class="al ${level}">
      <div class="ah"><span class="ti"><ha-icon icon="${iconOf(a.Event)}"></ha-icon></span>
        <div class="tx"><h3>${esc(a.Event)}</h3><span class="tm">${t.state === "future" ? "Starts " : ""}${esc(this._timeText(a, now))}${t.open && t.end != null ? " (may be extended)" : ""}</span><span class="tg">${tags.join(" · ")}</span></div></div>
      ${t.pct != null && t.state === "now" ? `<div class="bar" title="How much of it is over"><i style="width:${t.pct.toFixed(0)}%"></i></div>` : ""}
      <dl>${rows}</dl>
      <details data-k="${esc(key)}"${this._full.has(key) ? " open" : ""}><summary>Full text and all areas</summary><div class="full">${full}</div></details>
    </section>`;
  }

  _listHtml({ alerts, now }) {
    if (!alerts) return `<div class="empty unknown"><span class="ti"><ha-icon icon="mdi:cloud-question-outline"></ha-icon></span><div>No data from the National Weather Service right now.<br>This doesn't mean there are no alerts. Check <a href="https://www.weather.gov" target="_blank" rel="noopener noreferrer">weather.gov</a>.</div></div>`;
    if (!alerts.length) return `<div class="empty none"><span class="ti"><ha-icon icon="mdi:shield-check-outline"></ha-icon></span><div>No active weather alerts.</div></div>`;
    return alerts.map((a) => this._alertHtml(a, now)).join("");
  }

  _updatedHtml(now) {
    const st = this._hass.states[this._config.updated_entity];
    if (!st) return "";
    const iso = String(st.state);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(iso)) return `<span class="up bad">Last update unknown</span>`;
    // Without an offset the time already is local time: read it as UTC and print it as UTC.
    const naive = !/(Z|[+-]\d\d:?\d\d)$/.test(iso);
    const t = Date.parse(naive ? `${iso.slice(0, 19)}Z` : iso);
    const l = this._hass.locale || {};
    const opts = { timeZone: naive ? "UTC" : this._hass.config?.time_zone, language: l.language || "en", hour12: l.time_format === "12" ? true : l.time_format === "24" ? false : undefined };
    return `<span class="up">Updated ${esc(when(t, naive ? this._localAsUtc(now) : now, opts))}</span>`;
  }

  /** The current wall-clock time in Home Assistant's time zone, written as if it were UTC. */
  _localAsUtc(now) {
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: this._hass.config?.time_zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
      return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    } catch {
      return now;
    }
  }

  _open() {
    if (this._pop) return;
    const c = this._config;
    this._full.clear();
    this._radar = false;
    const host = document.createElement("div");
    host.setAttribute("data-card", CARD);
    host.style.cssText = "position:fixed;inset:0;z-index:1000";
    const sr = host.attachShadow({ mode: "open" });
    sr.innerHTML = `<style>${CSS}</style><div class="back"></div><div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(c.title)}" tabindex="-1">
      <div class="hd"><h2>${esc(c.title)}</h2><span class="c"></span><button class="x" data-act="close" aria-label="Close" title="Close"><ha-icon icon="mdi:close"></ha-icon></button></div>
      <div class="list"></div>
      <div class="ft">${c.radar ? `<button class="pill" data-act="radar" aria-expanded="false"><ha-icon icon="mdi:radar"></ha-icon>Radar loop</button>` : ""}<span class="u" style="margin-left:auto"></span></div>
      <div class="rd" hidden></div></div>`;
    sr.querySelector(".back").addEventListener("click", () => this._close());
    sr.querySelector(".dlg").addEventListener("click", (e) => {
      const act = e.target.closest?.("button[data-act]")?.dataset.act;
      if (act === "close") this._close();
      if (act === "radar") this._toggleRadar();
    });
    sr.addEventListener("toggle", (e) => {
      const k = e.target.dataset?.k;
      if (k) this._full[e.target.open ? "add" : "delete"](k);
    }, true);
    document.body.appendChild(host);
    globalThis.addEventListener("keydown", this._onKey);
    this._pop = host;
    this._drawPopup(this._model());
    sr.querySelector(".dlg").focus({ preventScroll: true });
  }

  _drawPopup(m) {
    const q = (s) => this._pop.shadowRoot.querySelector(s);
    this._set(q(".hd .c"), m.alerts?.length ? `${m.alerts.length} active` : "");
    this._set(q(".list"), this._listHtml(m));
    this._set(q(".u"), this._updatedHtml(m.now));
  }

  _toggleRadar() {
    this._radar = !this._radar;
    const q = (s) => this._pop.shadowRoot.querySelector(s);
    const btn = q("[data-act=radar]");
    btn.classList.toggle("on", this._radar);
    btn.setAttribute("aria-expanded", this._radar);
    const box = q(".rd");
    box.hidden = !this._radar;
    if (!this._radar) return;
    // A new address every 2 minutes, so the browser doesn't show an old loop.
    const src = `https://radar.weather.gov/ridge/standard/${this._config.radar.toUpperCase()}_loop.gif?t=${Math.floor(this._now() / 120000)}`;
    box.innerHTML = `<img alt="Radar loop" src="${esc(src)}"><p>Radar: National Weather Service, station ${esc(this._config.radar.toUpperCase())}</p>`;
    box.querySelector("img").addEventListener("error", () => (box.innerHTML = "<p>The radar picture couldn't be loaded.</p>"));
    box.querySelector("img").addEventListener("load", () => box.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }

  _close() {
    if (!this._pop) return;
    this._pop.remove();
    this._pop = null;
    globalThis.removeEventListener("keydown", this._onKey);
  }
}

/* ------------------------------------------------------------------ */
/* Editor                                                             */
/* ------------------------------------------------------------------ */

const SCHEMA = [
  { name: "entity", selector: { entity: { domain: "sensor" } } },
  { name: "title", selector: { text: {} } },
  { name: "county", selector: { text: {} } },
  { name: "radar", selector: { text: {} } },
  { name: "updated_entity", selector: { entity: { domain: "sensor" } } },
  { name: "horizontal", selector: { boolean: {} } },
];
const EDITOR_LABELS = {
  entity: "Alerts sensor (found automatically when empty)",
  title: "Title of the popup",
  county: "Your county (the popup says when an alert names it)",
  radar: "Radar station, 4 letters, e.g. KFFC (see radar.weather.gov)",
  updated_entity: "Sensor with the time of the last update (optional)",
  horizontal: "Icon beside the text instead of above",
};

class NwsAlertsCardEditor extends Base {
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _render() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => EDITOR_LABELS[s.name] || s.name;
      this._form.schema = SCHEMA;
      this._form.addEventListener("value-changed", (e) => {
        const config = { ...e.detail.value };
        for (const k of Object.keys(config)) if (config[k] === "" || config[k] == null) delete config[k];
        this._config = config;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
      });
      const note = document.createElement("p");
      note.style.cssText = "color:var(--secondary-text-color);font-size:.85rem;margin:12px 0 0";
      note.textContent = `NWS Alerts Card v${VERSION}. Needs the NWS Alerts integration.`;
      this.append(this._form, note);
    }
    this._form.hass = this._hass;
    this._form.data = { title: DEFAULTS.title, horizontal: false, ...this._config };
  }
}

if (globalThis.customElements && !customElements.get(CARD)) {
  customElements.define(CARD, NwsAlertsCard);
  customElements.define(`${CARD}-editor`, NwsAlertsCardEditor);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: CARD, name: "NWS Alerts Card", description: "Weather alerts as a tile, with a readable popup and radar", preview: true });
}

export { NwsAlertsCard };
