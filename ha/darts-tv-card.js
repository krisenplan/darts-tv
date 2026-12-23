// Darts TV Card – Vollbild-Darts-Seite für Home Assistant (HomeDarts), bedienbar mit der Fire-TV-Fernbedienung.
const DTV_VERSION = "2.13.0";
const TTS_ENGINE = "tts.home_assistant_cloud";
const DTV_W = 1920, DTV_H = 1080;
const E = {
  game: "select.autodarts_board_ubungsspiel",
  score: "sensor.autodarts_board_ubungsspiel_restpunkte",
  checkout: "sensor.autodarts_board_ubungsspiel_checkout_weg",
  count: "number.autodarts_board_ubungsspiel_spielerzahl",
  profiles: "sensor.autodarts_board_spielerprofile",
  status: "sensor.autodarts_board_erkennungsstatus",
  ring: "switch.grillplatz_led_ring_dartscheibe",
  newMatch: "button.autodarts_board_ubungsspiel_neues_match",
  reset: "button.autodarts_board_erkennung_zurucksetzen",
  detect: "switch.autodarts_board_erkennung",
};
const MODES = [
  ["301", "301", true], ["501", "501", true], ["701", "701", true], ["cricket", "Cricket", false],
  ["cut_throat", "Cut Throat", false], ["tactics", "Tactics", false], ["shanghai", "Shanghai", false],
  ["around_the_clock", "Around the Clock", false], ["killer", "Killer", false], ["bermuda", "Bermuda", false],
  ["halve_it", "Halve It", false], ["golf", "Golf", false], ["count_up", "Count-Up", false],
];
const INOUT = [["straight", "Straight"], ["double", "Double"], ["master", "Master"]];
const BULL = [["25_50", "25 / 50"], ["50_50", "50 / 50"]];
const COLORS = ["#F2A341", "#5AA9E6", "#4CC38A", "#C792EA", "#F27474", "#E6D85A", "#5AD1C8", "#B0B8C4"];
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const STATUS_TXT = { throw: "Wirf!", takeout: "Pfeile ziehen", takeout_in_progress: "Pfeile werden gezogen", starting: "Startet …", stopped: "Erkennung aus", stopping: "Stoppt …", calibrating: "Kalibriert …", error: "Fehler am Board", offline: "Board offline", manual: "Manuelle Eingabe" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, d = 1) => (n == null || isNaN(n) ? "–" : Number(n).toFixed(d).replace(".", ","));

// ---------- Töne (Web Audio, keine Dateien nötig) ----------
class DtvSound {
  constructor() { this.ctx = null; }
  _c() {
    if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; this.ctx = new AC(); }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  unlock() { this._c(); }
  tone(freq, t0, dur, type = "sine", vol = 0.25, slide = 0) {
    const c = this._c(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + t0;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  thud(t0 = 0, vol = 0.5) {
    const c = this._c(); if (!c) return;
    const n = Math.floor(c.sampleRate * 0.09), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + t0;
    src.buffer = b; f.type = "lowpass"; f.frequency.value = 1400; g.gain.value = vol;
    src.connect(f).connect(g).connect(c.destination); src.start(t);
    this.tone(140, t0, 0.12, "sine", vol * 0.6, -60);
  }
  hit() { this.thud(); }
  miss() { this.tone(220, 0, 0.35, "sawtooth", 0.08, -120); this.tone(165, 0.05, 0.35, "sawtooth", 0.06, -90); }
  double() { this.thud(); this.tone(660, 0.06, 0.16, "triangle", 0.22); this.tone(880, 0.2, 0.22, "triangle", 0.22); }
  triple() { this.thud(); [660, 880, 1175].forEach((f, i) => this.tone(f, 0.06 + i * 0.12, 0.2, "triangle", 0.24)); }
  bull() { this.thud(); [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.05 + i * 0.09, 0.22, "square", 0.08)); }
  next() { this.tone(988, 0, 0.18, "sine", 0.2); this.tone(740, 0.16, 0.28, "sine", 0.2); }
  bust() { this.tone(300, 0, 0.25, "square", 0.08, -80); this.tone(200, 0.25, 0.45, "square", 0.08, -80); }
  win() {
    const seq = [[523, 0], [659, 0.14], [784, 0.28], [1047, 0.42], [784, 0.62], [1047, 0.76]];
    seq.forEach(([f, t]) => { this.tone(f, t, 0.3, "triangle", 0.25); this.tone(f / 2, t, 0.3, "sine", 0.12); });
    this.tone(1319, 0.95, 0.9, "triangle", 0.25);
  }
}


// ---------- Eigener Checkout-Rechner für Straight Out und Master Out ----------
const DTV_SEGS = (() => {
  const out = [];
  for (let n = 1; n <= 20; n++) {
    out.push({ n: "S" + n, v: n, c: 1 + (20 - n) * 0.01, fin: "s" });
    out.push({ n: "D" + n, v: 2 * n, c: [20, 16].includes(n) ? 2.5 : [8, 10, 12].includes(n) ? 2.6 : [18, 4].includes(n) ? 2.7 : 2.8, fin: "d" });
    out.push({ n: "T" + n, v: 3 * n, c: n === 20 ? 2 : n === 19 ? 2.1 : n === 18 ? 2.2 : 2.4 + (20 - n) * 0.01, fin: "t" });
  }
  out.push({ n: "S25", v: 25, c: 2.5, fin: "s" });
  out.push({ n: "Bull", v: 50, c: 3.4, fin: "d" });
  return out;
})();
const DTV_CO_CACHE = {};
function dtvCheckout(rest, dartsLeft, outMode) {
  rest = Number(rest); dartsLeft = Math.max(0, Math.min(3, Number(dartsLeft)));
  if (!(rest > 0) || !dartsLeft || rest > 60 * dartsLeft) return null;
  const key = rest + "|" + dartsLeft + "|" + outMode;
  if (key in DTV_CO_CACHE) return DTV_CO_CACHE[key];
  const okLast = (g) => outMode === "master" ? g.fin !== "s" : outMode === "double" ? g.fin === "d" : true;
  let best = null;
  const consider = (route) => {
    const cost = route.reduce((t, g) => t + g.c, 0);
    if (!best || route.length < best.len || (route.length === best.len && cost < best.cost)) best = { len: route.length, cost, route };
  };
  for (const a of DTV_SEGS) if (a.v === rest && okLast(a)) consider([a]);
  if (!best && dartsLeft >= 2) for (const a of DTV_SEGS) for (const b of DTV_SEGS) if (a.v + b.v === rest && okLast(b)) consider([a, b]);
  if (!best && dartsLeft >= 3) for (const a of DTV_SEGS) { if (a.v >= rest) continue; for (const b of DTV_SEGS) { const r = rest - a.v - b.v; if (r <= 0) continue; for (const c of DTV_SEGS) if (c.v === r && okLast(c)) consider([a, b, c]); } }
  let res = null;
  if (best) {
    const rank = (g) => (g.n === "T20" ? 1000 : 0) + g.v;
    const r = best.route.slice();
    const last = outMode === "master" || outMode === "double" ? r.pop() : null;
    r.sort((x, y) => rank(y) - rank(x));
    if (last) r.push(last);
    res = r.map((g) => g.n);
  }
  DTV_CO_CACHE[key] = res;
  return res;
}
function dtvSayDart(d) {
  if (d === "Bull") return "Bull";
  if (d === "S25") return "Single Bull";
  const m = /^([SDT])(\d+)$/.exec(d);
  if (!m) return d;
  return ({ S: "Single ", D: "Doppel ", T: "Triple " })[m[1]] + m[2];
}

class DartsTvCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._focusId = "resume";
    this._sig = "";
    this._menu = false;
    // In der Fire-TV-App startet die Karte im Hauptmenü, im Browser und in der Home-Assistant-App direkt im laufenden Spiel
    this._home = !!window.DartsTV;
    this._editing = null;
    this._busy = false;
    this._setup = this._loadSetup();
    this._snd = new DtvSound();
    this._prev = null;
    this._onKey = this._onKey.bind(this);
    this._onResize = () => this._scale();
  }
  setConfig(c) { this._config = c || {}; }
  getCardSize() { return 12; }
  connectedCallback() {
    window.addEventListener("keydown", this._onKey, true);
    window.addEventListener("resize", this._onResize);
    clearInterval(this._watchT);
    this._watchT = setInterval(() => this._watchdog(), 1000);
  }
  disconnectedCallback() {
    clearInterval(this._watchT);
    window.removeEventListener("keydown", this._onKey, true);
    window.removeEventListener("resize", this._onResize);
  }
  set hass(h) {
    this._hass = h;
    const ids = [E.game, E.score, E.checkout, E.profiles, E.status, E.ring];
    const sig = ids.map((i) => { const s = h.states[i]; return s ? s.last_updated + s.state : ""; }).join("|");
    const ds = (h.states[E.status] || {}).state;
    const tk = ds === "takeout" || ds === "takeout_in_progress";
    if (tk && !this._tkSince) {
      this._tkSince = Date.now();
      clearTimeout(this._tkTimer);
      this._tkTimer = setTimeout(() => this._render(), 6500);
    } else if (!tk && this._tkSince) { this._tkSince = 0; clearTimeout(this._tkTimer); }
    if (sig !== this._sig) { this._sig = sig; this._sounds(); this._render(); }
  }

  // ---------- Selbstheilung: Erkennung hängt nach dem Spielerwechsel in der Entnahme ----------
  // HomeDarts hat die Entnahme schon abgeschlossen (neue Aufnahme ist leer), die Erkennung meldet aber weiter
  // "Pfeile ziehen" bzw. "Pfeile werden gezogen" und nimmt keine Würfe an. Nach 8 s wird sie zurückgesetzt.
  _watchdog() {
    if (!this._hass) return;
    const game = (this._st(E.game) || {}).state || "off";
    const st = (this._st(E.status) || {}).state;
    const a = (this._st(E.score) || {}).attributes || {};
    const hang = game !== "off" && !(a.won || a.winner) && (st === "takeout" || st === "takeout_in_progress") && !(a.visit || []).length;
    const now = Date.now();
    if (!hang) {
      if (this._hangSince) { this._hangSince = 0; this._hangResets = 0; this._render(); }
      return;
    }
    if (!this._hangSince) { this._hangSince = now; this._hangResets = 0; this._hangLast = 0; }
    const age = now - this._hangSince;
    if (age >= 8000 && (this._hangResets || 0) < 3 && now - (this._hangLast || 0) > 10000) {
      this._hangResets = (this._hangResets || 0) + 1;
      this._hangLast = now;
      this._call("button", "press", { entity_id: E.reset });
    }
    if (age >= 3000) this._render();
  }
  _hangHtml() {
    if (!this._hangSince) return "";
    const age = Date.now() - this._hangSince;
    if (age < 3000) return "";
    if (!this._hangResets) return `<section class="card hang">Die Erkennung hängt noch beim Pfeile-Ziehen.<br><small>Sie wird in ${Math.max(1, Math.ceil((8000 - age) / 1000))} s automatisch zurückgesetzt – bitte nicht weiterschalten.</small></section>`;
    if (this._hangResets < 3) return `<section class="card hang">Erkennung wird zurückgesetzt …<br><small>Gleich geht es weiter. Steckt noch ein Pfeil oder steht jemand vor der Scheibe?</small></section>`;
    return `<section class="card hang">Die Erkennung hängt weiter.<br><small>Bitte prüfen, ob noch ein Pfeil steckt, und oben auf den Status-Knopf drücken.</small></section>`;
  }

  // ---------- Töne bei Ereignissen ----------
  _sounds() {
    const game = (this._st(E.game) || {}).state || "off";
    const a = (this._st(E.score) || {}).attributes || {};
    const now = { game, player: a.player, visit: (a.visit || []).slice(), win: !!(a.won || a.winner), bust: !!a.bust, round: a.round, leg: ((a.legs || [])[0] || {}).ended || null, sum: (a.summary || {}).ended || null };
    const prev = this._prev;
    this._prev = now;
    this._trackLast(prev, now, a);
    if (!prev || game === "off" || prev.game !== game || this._setup.mute) return;
    if (now.win && !prev.win) {
      this._snd.win();
      // HomeDarts setzt "won" bei jedem gewonnenen Leg; das Spiel ist erst gewonnen, wenn die nötigen Legs erreicht sind
      const wn = this._winnerName(a);
      const wp = (a.scores || []).find((x) => x.player === a.player) || {};
      const need = Number(a.legs_to_win) || 1, sets = Number(a.sets_to_win) || 1;
      const match = a.winner != null || (now.sum && now.sum !== prev.sum) || (sets > 1 ? Number(wp.sets) >= sets : Number(wp.legs) >= need) || (need === 1 && sets === 1);
      this._legSaidAt = Date.now();
      this._afterWin = true;
      if (match) this._sayLater(`Herzlichen Glückwunsch${wn ? ", " + wn : ""}! Du hast das Spiel gewonnen`, 1500);
      else this._sayLater(`Glückwunsch${wn ? ", " + wn : ""}! Spiel gewonnen${a.darts ? " mit " + a.darts + " Darts" : ""}`, 1500);
      return;
    }
    if (now.leg && prev.leg && now.leg !== prev.leg && !(this._legSaidAt && Date.now() - this._legSaidAt < 30000)) {
      const l = (a.legs || [])[0] || {};
      this._snd.win();
      this._legSaidAt = Date.now();
      this._sayLater(`Glückwunsch${l.name ? ", " + l.name : ""}! Spiel gewonnen${l.darts ? " mit " + l.darts + " Darts" : ""}`, 1500);
      return;
    }
    if (now.bust && !prev.bust) { this._snd.bust(); this._visitSaid = true; this._sayLater("Überworfen"); return; }
    // Nach einem Sieg: sind die Pfeile gezogen und das neue Spiel beginnt, "Nächstes Spiel" ansagen
    if (prev.win && !now.win && this._afterWin) {
      this._afterWin = false;
      this._visitSaid = false;
      this._snd.next();
      this._sayRoute(a, now.player, "Nächstes Spiel. ");
      return;
    }
    if (now.player !== prev.player) {
      this._snd.next();
      // Aufnahme mit weniger als 3 erkannten Darts: Summe jetzt nachholen
      const l = (this._last || {})[prev.player];
      const missed = !this._visitSaid && l && l.darts.length && !l.bust;
      this._visitSaid = false;
      this._sayRoute(a, now.player, missed ? (l.sum === 0 ? "Keine Punkte. " : l.sum + " Punkte. ") : "");
      return;
    }
    // Allein spielen: kein Spielerwechsel, aber neue Runde = nächste Aufnahme
    if ((a.scores || []).length === 1 && Number(now.round) > Number(prev.round)) {
      this._snd.next();
      const l = (this._lastSolo || null);
      const missed = !this._visitSaid && l && l.darts.length && !l.bust;
      this._visitSaid = false;
      this._sayRoute(a, now.player, missed ? (l.sum === 0 ? "Keine Punkte. " : l.sum + " Punkte. ") : "");
      return;
    }
    if (!now.visit.length) this._visitSaid = false;
    if (now.visit.length) this._lastSolo = { darts: now.visit.slice(), sum: now.visit.reduce((t, x) => t + this._pts(x), 0), bust: now.bust };
    if (now.visit.length > prev.visit.length) {
      const d = String(now.visit[now.visit.length - 1] || "").toUpperCase();
      if (!d || d === "MISS" || d === "M" || d === "0" || d === "S0") this._snd.miss();
      else if (/^(BULL|DB|D25|50)$/.test(d)) this._snd.bull();
      else if (d.startsWith("T")) this._snd.triple();
      else if (d.startsWith("D")) this._snd.double();
      else this._snd.hit();
      if (now.visit.length === 3 && prev.visit.length < 3 && !now.bust) {
        const sum = now.visit.reduce((t, x) => t + this._pts(x), 0);
        this._visitSaid = true;
        this._sayLater(sum === 180 ? "Einhundertachtzig!" : sum === 0 ? "Keine Punkte" : String(sum));
      }
    }
  }

  // ---------- Ansage (über die App, sonst über den Browser) ----------
  _hasUpdater() { try { return !!(window.DartsTV && window.DartsTV.checkUpdate); } catch (e) { return false; } }
  _winnerName(a) {
    const w = a.winner, sc = a.scores || [];
    let p = null;
    if (w && typeof w === "object") p = sc.find((x) => x.player === w.player) || w;
    else if (/^\d+$/.test(String(w))) p = sc.find((x) => x.player === Number(w));
    else if (w) return String(w);
    if (!p) p = sc.find((x) => Number(x.remaining) === 0) || sc.find((x) => x.player === a.player);
    if (!p) return "";
    return p.name || this._setup.players[(p.player || 1) - 1] || "";
  }
  _sayRoute(a, pl, prefix) {
    const p = (a.scores || []).find((x) => x.player === pl) || {};
    const name = p.name || this._setup.players[pl - 1] || "Spieler " + pl;
    const solo = (a.scores || []).length === 1;
    let text = solo ? (prefix || "").trim() : `${prefix || ""}${name}, du bist dran`;
    if (this._isX01(a.game ?? (this._st(E.game) || {}).state)) {
      const coSt = (this._st(E.checkout) || {}).state;
      const hd = a.checkout || (coSt && !["unknown", "unavailable", ""].includes(coSt) ? coSt : null);
      const route = this._route(a, pl, hd);
      if (route) {
        const parts = (Array.isArray(route) ? route : String(route).split(/\s+/)).filter(Boolean).map(dtvSayDart);
        const rest = Number(p.remaining) === 1 ? "einen Punkt" : `${p.remaining} Punkte`;
        text += `${text ? (text.endsWith(".") ? " " : ". ") : ""}Du brauchst noch ${rest}: ${parts.join(", ")}`;
      }
    }
    if (text) this._sayLater(text, 900);
  }

  // Ansagen laufen nacheinander, keine schneidet die vorige ab
  _sayLater(text, wait) { setTimeout(() => this._say(text), wait || 650); }
  _say(text, force) {
    if ((this._setup.mute || this._setup.speech === false) && !force) return;
    const job = () => this._sayHa(text, true).catch((e) => {
      this._ttsErr = String((e && (e.message || e.body && e.body.message)) || e);
      this._sayLocal(text);
    });
    this._sayQ = (this._sayQ || Promise.resolve()).then(job, job);
  }
  // Ansage über Home Assistant Cloud (deutsche Stimme), abgespielt in der Seite
  async _sayHa(text, waitEnd) {
    if (!this._hass || !this._hass.callApi) throw new Error("kein Home Assistant");
    if (!this._ttsCache) this._ttsCache = new Map();
    const fresh = async () => {
      const r = await this._hass.callApi("POST", "tts_get_url", { engine_id: TTS_ENGINE, message: text, language: "de-DE" });
      const src = r.path || r.url;
      if (!src) throw new Error("keine Audio-Adresse");
      this._ttsCache.set(text, { src, t: Date.now() });
      return src;
    };
    const play = async (src) => {
      if (this._audio) { try { this._audio.pause(); } catch (e) { /* egal */ } }
      const au = new Audio(src);
      this._audio = au;
      await au.play();
      return au;
    };
    // Home Assistant gibt nur kurz gültige Audio-Adressen aus: gemerkte Adressen höchstens 2 Minuten nutzen,
    // und wenn das Abspielen scheitert, einmal frisch anfragen
    const c = this._ttsCache.get(text);
    let au;
    try {
      au = await play(c && Date.now() - c.t < 120000 ? c.src : await fresh());
    } catch (e1) {
      this._ttsCache.delete(text);
      await new Promise((r) => setTimeout(r, 300));
      au = await play(await fresh());
    }
    if (waitEnd) await new Promise((res) => { au.onended = au.onerror = au.onpause = res; setTimeout(res, 8000); });
    this._ttsErr = null;
  }

  _sayLocal(text) {
    try {
      if (window.DartsTV && window.DartsTV.speak && (!window.DartsTV.ready || window.DartsTV.ready())) { window.DartsTV.speak(text); return; }
      if (window.speechSynthesis) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "de-DE";
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      }
    } catch (e) { /* keine Sprachausgabe */ }
  }


  // ---------- Letzten Zug je Spieler merken ----------
  _trackLast(prev, now, a) {
    if (!this._last) this._last = {};
    const sc = a.scores || [];
    const fresh = sc.length && sc.every((p) => p.start != null && Number(p.remaining) === Number(p.start));
    if (now.game === "off" || (prev && prev.game !== now.game) || fresh) { this._last = {}; this._vbuf = null; return; }
    if (now.visit.length) this._vbuf = { player: now.player, darts: now.visit.slice(), bust: now.bust };
    else if (now.bust && this._vbuf) this._vbuf.bust = true;
    if (prev && prev.player !== now.player && this._vbuf && this._vbuf.player === prev.player) {
      const b = this._vbuf;
      this._last[prev.player] = { darts: b.darts, sum: b.darts.reduce((t, d) => t + this._pts(d), 0), bust: b.bust || prev.bust };
      this._vbuf = null;
    }
  }

  // ---------- Einstellungen merken ----------
  _loadSetup() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem("darts-tv-setup") || "null"); } catch (e) { s = null; }
    if (s && !s.sv) { s.in = "straight"; s.out = "straight"; }
    if (s && (s.sv || 0) < 3) { s.mute = false; s.speech = true; }
    return Object.assign({ mute: false, speech: true, players: ["Kris"], mode: "501", legs: 3, sets: 1, in: "straight", out: "straight", bull: "25_50", rounds: 0, bot: 0, bullOff: false }, s || {}, { sv: 3 });
  }
  _saveSetup() { try { localStorage.setItem("darts-tv-setup", JSON.stringify(this._setup)); } catch (e) { /* egal */ } }

  // ---------- Daten ----------
  _st(id) { return this._hass && this._hass.states[id]; }
  _isX01(mode) { return /^\d+$/.test(String(mode)); }
  _profiles() {
    const a = (this._st(E.profiles) || {}).attributes || {};
    return (a.players || []).map((p) => (typeof p === "string" ? p : p.name)).filter(Boolean);
  }

  // ---------- Darstellung ----------
  _render() {
    if (!this._hass) return;
    const game = (this._st(E.game) || {}).state || "off";
    const running = game !== "off" && game !== "unavailable" && game !== "unknown";
    const pending = this._startPending && Date.now() - this._startPending < 15000;
    if (running) this._startPending = 0;
    if (!running && !pending) this._home = !!window.DartsTV;
    const onBoard = running && !this._home;
    const body = onBoard ? this._board(game) : this._setupView(running);
    this.shadowRoot.innerHTML = `<style>${this._css()}</style><div class="wrap"><div class="stage">${body}${this._menu && onBoard ? this._menuView() : ""}</div></div>`;
    this._wire();
    this._scale();
    this._restoreFocus();
  }
  _scale() {
    const st = this.shadowRoot.querySelector(".stage");
    if (!st) return;
    const s = Math.min(window.innerWidth / DTV_W, window.innerHeight / DTV_H);
    st.style.transform = `scale(${s})`;
    st.style.left = `${(window.innerWidth - DTV_W * s) / 2}px`;
    st.style.top = `${(window.innerHeight - DTV_H * s) / 2}px`;
  }
  _head(title, sub) {
    const stS = (this._st(E.status) || {}).state;
    const ok = stS === "throw";
    const ring = (this._st(E.ring) || {}).state === "on";
    return `<div class="head"><div class="title"><svg width="48" height="48" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" fill="none" stroke="#F2A341" stroke-width="2.5"/><circle cx="18" cy="18" r="9" fill="none" stroke="#5AA9E6" stroke-width="2.5"/><circle cx="18" cy="18" r="2.5" fill="#F2A341"/></svg><h1>${esc(title)}</h1>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</div>
      <div class="hright"><button class="pill" data-nav="status" data-act="statusfix" aria-label="Erkennung zurücksetzen"><i style="background:${ok ? "#4CC38A" : stS === "error" ? "#F27474" : "#E6A23C"}"></i>${esc(this._fixing && Date.now() - this._fixing < 4000 ? "Setze zurück …" : STATUS_TXT[stS] || stS || "–")}<b>↻</b></button>
      <button class="btn small" data-nav="reload" data-act="reload" aria-label="Seite neu laden">↻ Neu laden</button>
      <button class="btn small" data-nav="snd" data-act="speech">Sprache ${this._setup.speech === false ? "an" : "aus"}</button>
      <button class="btn small" data-nav="ring" data-act="ring">LED-Ring ${ring ? "aus" : "an"}</button></div></div>`;
  }

  _setupView(running) {
    const s = this._setup;
    const x01 = this._isX01(s.mode);
    const players = s.players.map((n, i) => `
      <div class="prow">
        <span class="nr">${i + 1}</span><span class="dot" style="background:${COLORS[i % 8]}">${esc((n || "?").slice(0, 1).toUpperCase())}</span>
        ${this._editing === i
          ? `<input class="pinput" data-nav="pin${i}" data-input="${i}" value="${esc(n)}" maxlength="20" placeholder="Name">`
          : `<button class="pname" data-nav="pn${i}" data-act="edit" data-i="${i}">${esc(n || "Spieler " + (i + 1))}</button>`}
        <button class="btn icon" data-nav="pu${i}" data-act="up" data-i="${i}" aria-label="Nach oben">▲</button>
        <button class="btn icon" data-nav="pd${i}" data-act="del" data-i="${i}" aria-label="Entfernen">✕</button>
      </div>`).join("");
    const prof = this._profiles().filter((p) => !s.players.includes(p));
    const profBtns = prof.slice(0, 6).map((p, i) => `<button class="chip" data-nav="pf${i}" data-act="addp" data-name="${esc(p)}">+ ${esc(p)}</button>`).join("");
    const modes = MODES.map(([k, l]) => `<button class="chip${s.mode === k ? " on" : ""}" data-nav="m_${k}" data-act="mode" data-v="${k}">${l}</button>`).join("");
    const lbl = (arr, v) => (arr.find((a) => a[0] === v) || [v, v])[1];
    const rows = [
      ["legs", "Legs pro Satz", s.legs, true],
      ["sets", "Sätze zum Sieg", s.sets, true],
      ["in", "In", lbl(INOUT, s.in), x01],
      ["out", "Out", lbl(INOUT, s.out), x01],
      ["bull", "Bull", lbl(BULL, s.bull), x01],
      ["rounds", "Runden-Limit", s.rounds ? s.rounds : "aus", x01],
      ["bot", "Bot", s.bot ? "Ø " + s.bot : "kein Bot", true],
      ["bullOff", "Ausbullen", s.bullOff ? "an" : "aus", true],
    ].filter((r) => r[3]).map(([k, l, v]) => `<div class="srow${this._editAdj === k ? " editing" : ""}" data-nav="s_${k}" data-adj="${k}" tabindex="0"><span>${l}</span><span class="val"><b>‹</b><em>${esc(v)}</em><b>›</b></span></div>`).join("");
    const mlabel = (MODES.find((m) => m[0] === s.mode) || [s.mode, s.mode])[1];
    const sum = `${mlabel}${x01 ? " · " + lbl(INOUT, s.out) + " Out" : ""} · First to ${s.legs} Legs${s.sets > 1 ? " · " + s.sets + " Sätze" : ""}`;
    return `${this._head("Neues Spiel")}
      <div class="grid">
        <section class="card left"><h2>Spieler</h2><p class="hint">OK auf einen Namen: umbenennen. ▲ schiebt nach vorn.</p>
          <div class="plist">${players}</div>
          <div class="addrow">${s.players.length < 8 ? `<button class="btn dashed" data-nav="addp" data-act="addp">+ Spieler hinzufügen</button>` : ""}</div>
          ${profBtns ? `<div class="chips">${profBtns}</div>` : ""}
        </section>
        <section class="card right"><h2>Spielmodus</h2><div class="chips">${modes}</div>
          <h2 style="margin-top:28px">Einstellungen <span class="hint">OK zum Ändern, dann ◀ ▶, nochmal OK zum Übernehmen</span><button class="chip saytest" data-nav="saytest" data-act="saytest">🔊 Ansage testen</button>${this._hasUpdater() ? `<button class="chip saytest" data-nav="appupd" data-act="appupd">⬇ App-Update</button>` : ""}</h2>${this._sayStatus ? `<p class="hint saystat">${esc(this._sayStatus)}</p>` : ""}<div class="sgrid">${rows}</div>
          ${running ? `<button class="btn resume" data-nav="resume" data-act="resume">▶ Laufendes Spiel fortsetzen</button>` : ""}
          <button class="btn start" data-nav="start" data-act="start">${esc(sum)} – ${running ? "neu starten" : "starten"}</button>
        </section>
      </div>`;
  }

  _board(game) {
    const a = (this._st(E.score) || {}).attributes || {};
    const scores = a.scores || [];
    const cur = a.player || 1;
    const names = scores.map((p, i) => p.name || this._setup.players[i] || "Spieler " + p.player);
    const x01 = this._isX01(game);
    const mlabel = (MODES.find((m) => m[0] === String(game)) || [game, String(game)])[1];
    const sub = `Runde ${a.round || 1}${a.legs_to_win ? " · First to " + a.legs_to_win + " Legs" : ""}${a.sets_to_win > 1 ? " · " + a.sets_to_win + " Sätze" : ""}`;
    const two = scores.length > 4;
    const cards = scores.map((p, i) => {
      const act = p.player === cur;
      return `<div class="pcard${act ? " act" : ""}">
        <div class="ptop"><span><i style="background:${COLORS[i % 8]}"></i>${esc(names[i])}</span><span class="muted">Legs ${p.legs ?? 0}${a.sets_to_win > 1 ? " · Sätze " + (p.sets ?? 0) : ""}</span></div>
        <div class="rest">${esc(p.remaining ?? p.score ?? "–")}</div>
        <div class="pstats"><span>Ø ${fmt(p.average)}</span><span><b>${this._dartCount(p, a, cur)}</b> Darts</span></div>
        ${this._lastHtml(p.player)}</div>`;
    }).join("");
    const visit = a.visit || [];
    const dartsHtml = [0, 1, 2].map((i) => {
      const d = visit[i];
      return `<div class="dart${d ? "" : " empty"}"><b>${esc(d || "–")}</b><span>${d ? this._pts(d) + " Punkte" : "Dart " + (i + 1)}</span></div>`;
    }).join("");
    const vsum = visit.reduce((t, d) => t + this._pts(d), 0);
    const coSt = (this._st(E.checkout) || {}).state;
    const hdCo = a.checkout || (coSt && !["unknown", "unavailable", ""].includes(coSt) ? coSt : null);
    const co = this._route(a, cur, hdCo);
    const w = a.winner;
    let winnerIdx = -1;
    if (w != null && w !== "") {
      if (typeof w === "object") winnerIdx = scores.findIndex((p) => p.player === w.player || (w.name && p.name === w.name));
      else if (/^\d+$/.test(String(w))) winnerIdx = scores.findIndex((p) => p.player === Number(w));
      else winnerIdx = scores.findIndex((p, i) => p.name === w || names[i] === w);
    }
    if (winnerIdx < 0 && (a.won || w)) winnerIdx = scores.findIndex((p) => Number(p.remaining) === 0);
    if (winnerIdx < 0 && a.won) winnerIdx = cur - 1;
    const win = !!(a.won || w);
    let winInfo = "";
    if (win && winnerIdx >= 0) {
      const wp = scores[winnerIdx];
      const legs = (a.legs || []).filter((l) => l.player === wp.player || (l.name && l.name === names[winnerIdx]));
      const last = legs.sort((x, y) => String(y.ended || "").localeCompare(String(x.ended || "")))[0];
      const legDarts = last && last.darts ? last.darts : this._dartCount(wp, a, cur);
      const sp = ((a.summary || {}).players || []).find((x) => x.player === wp.player);
      const multi = (a.legs_to_win || 1) > 1 || (a.sets_to_win || 1) > 1;
      const sumPl = (a.summary || {}).players || [];
      const legsPlayed = (sumPl.length ? sumPl : scores).reduce((t, x) => t + (Number(x.legs) || 0), 0);
      const perLeg = multi && sp && sp.darts && legsPlayed > 0 ? Math.round(sp.darts / legsPlayed) : null;
      winInfo = `Letztes Leg in <b>${legDarts}</b> Darts${last && last.average ? ` · Ø ${fmt(last.average)}` : ""}${perLeg ? ` · im Schnitt <b>${perLeg}</b> Darts pro Leg` : ""}`;
    }
    const winName = winnerIdx >= 0 ? names[winnerIdx] : (typeof w === "string" && !/^\d+$/.test(w) ? w : "Spieler " + (w || cur));
    const banner = win
      ? `<section class="card win"><h2>🏆 ${esc(winName)} gewinnt!</h2>${winInfo ? `<p class="winfo">${winInfo}</p>` : ""}
          <div class="ctrl"><button class="btn primary" data-nav="newm" data-act="newmatch">Revanche</button><button class="btn" data-nav="setup" data-act="end">Zur Einrichtung</button></div></section>`
      : `${a.bust ? `<section class="card bust">Überworfen!</section>` : ""}
         ${x01 && co ? `<section class="card co"><span>Checkout für ${esc(scores[cur - 1] ? scores[cur - 1].remaining : "")}</span><b>${esc(Array.isArray(co) ? co.join(" · ") : co)}</b></section>` : ""}`;
    return `${this._head(mlabel + (x01 ? " · " + (a.out_mode === "straight" ? "Straight Out" : a.out_mode === "master" ? "Master Out" : "Double Out") : ""), sub)}
      <div class="pgrid${two ? " two" : ""}" style="grid-template-columns:repeat(${Math.min(scores.length || 1, two ? Math.ceil(scores.length / 2) : 4)},1fr)">${cards}</div>
      <div class="lower${two ? " two" : ""}">
        <div class="lcol">
          <section class="card"><div class="vhead"><h2>Aufnahme von ${esc(names[cur - 1] || "")}</h2><span class="muted">bisher <b class="big">${vsum}</b></span></div><div class="darts">${dartsHtml}</div></section>
          ${banner}
          ${this._hangHtml()}
          ${this._tkSince && Date.now() - this._tkSince > 6000 && !win && !this._hangSince
            ? `<button class="btn takeout" data-nav="takeout" data-act="takeout">✓ Pfeile gezogen – weiter</button>` : ""}
          <div class="ctrl bottom">
            <button class="btn" data-nav="undo" data-act="undo">↶ Aufnahme zurück</button>
            <button class="btn" data-nav="menu" data-act="menu">☰ Menü</button>
            <button class="btn primary" data-nav="next" data-act="next">Nächster Spieler ⏯</button>
          </div>
        </div>
        <section class="card boardcard">${this._svgBoard(visit)}</section>
      </div>`;
  }
  _menuView() {
    return `<div class="overlay"><div class="menu"><h2>Menü</h2>
      <button class="btn" data-nav="mx1" data-act="resetdet">Erkennung zurücksetzen</button>
      <button class="btn" data-nav="mx2" data-act="newmatch">Neues Match, gleiche Einstellungen</button>
      <button class="btn danger" data-nav="mx3" data-act="end">Spiel beenden</button>
      <button class="btn primary" data-nav="mx4" data-act="closemenu">Zurück zum Spiel</button></div></div>`;
  }
  _lastHtml(pl) {
    const l = (this._last || {})[pl];
    if (!l) return `<div class="plast empty">Letzter Zug <b>–</b></div>`;
    return `<div class="plast${l.bust ? " lbust" : ""}">Letzter Zug <b>${l.bust ? "Bust" : l.sum}</b><span>${esc(l.darts.join(" · "))}</span></div>`;
  }

  // Darts im laufenden Leg: der Spieler am Wurf aus HomeDarts ("darts"), die anderen aus Runde und Wurfreihenfolge.
  // HomeDarts wechselt den Anwerfer jedes Leg, deshalb beginnt Spieler (gespielte Legs % Spielerzahl).
  _dartCount(p, a, cur) {
    const round = Number(a.round) || 1;
    if (p.player === cur) {
      if (a.darts != null && !isNaN(Number(a.darts))) return Number(a.darts);
      return (round - 1) * 3 + (a.visit || []).length;
    }
    const sc = a.scores || [];
    const n = sc.length || 1;
    const played = sc.reduce((t, x) => t + (Number(x.match_legs ?? x.legs) || 0), 0);
    const starter = played % n;
    const idx = sc.findIndex((x) => x.player === p.player), ci = sc.findIndex((x) => x.player === cur);
    if (idx < 0 || ci < 0) return (round - 1) * 3;
    const rel = (idx - starter + n) % n, crel = (ci - starter + n) % n;
    return (rel < crel ? round : round - 1) * 3;
  }

  // Checkout-Weg: bei Straight/Master Out selbst gerechnet, sonst der von HomeDarts
  _route(a, pl, fallback) {
    const om = a.out_mode || (a.double_out ? "double" : "straight");
    if (om !== "straight" && om !== "master" && om !== "double") return fallback;
    const p = (a.scores || []).find((x) => x.player === pl);
    if (!p) return null;
    const left = pl === a.player ? 3 - (a.visit || []).length : 3;
    if (a.bust) return null;
    if (p.opened === false) return null;
    const r = dtvCheckout(p.remaining, left, om);
    return r ? r.join(" ") : null;
  }

  _pts(d) {
    const m = /^([SDT])(\d+)$/.exec(d || "");
    if (m) return ({ S: 1, D: 2, T: 3 }[m[1]]) * Number(m[2]);
    if (/^(BULL|DB|D25|50)$/.test(d)) return 50;
    if (/^(25|S25|SB|OB)$/.test(d)) return 25;
    return 0;
  }
  _svgBoard(visit) {
    const p = (r, a) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
    const arc = (r1, r2, a1, a2) => `M${p(r1, a1)} L${p(r2, a1)} A${r2} ${r2} 0 0 1 ${p(r2, a2)} L${p(r1, a2)} A${r1} ${r1} 0 0 0 ${p(r1, a1)} Z`;
    const st = Math.PI / 10;
    let segs = "";
    for (let i = 0; i < 20; i++) {
      const a1 = (i - 0.5) * st, a2 = (i + 0.5) * st, ev = i % 2 === 0;
      segs += `<path d="${arc(6.4, 58, a1, a2)}" fill="${ev ? "#1C1F24" : "#E9DFC6"}"/><path d="${arc(58, 64, a1, a2)}" fill="${ev ? "#C8322A" : "#2E9A4A"}"/><path d="${arc(64, 94, a1, a2)}" fill="${ev ? "#1C1F24" : "#E9DFC6"}"/><path d="${arc(94, 100, a1, a2)}" fill="${ev ? "#C8322A" : "#2E9A4A"}"/>`;
    }
    const nums = ORDER.map((t, i) => `<text x="${(106 * Math.sin(i * st)).toFixed(1)}" y="${(-106 * Math.cos(i * st)).toFixed(1)}" fill="#C9D1DB" font-size="8" text-anchor="middle" dominant-baseline="central">${t}</text>`).join("");
    const hits = (visit || []).map((d, k) => {
      let r, a;
      const m = /^([SDT])(\d+)$/.exec(d || "");
      if (m) { const idx = ORDER.indexOf(Number(m[2])); if (idx < 0) return ""; a = idx * st + (k - 1) * 0.05; r = m[1] === "T" ? 61 : m[1] === "D" ? 97 : 40 + k * 6; }
      else if (/^(BULL|DB|D25|50)$/.test(d)) { r = 1.5 * k; a = k; }
      else if (/^(25|S25|SB|OB)$/.test(d)) { r = 4.5; a = k * 2; }
      else return "";
      const x = (r * Math.sin(a)).toFixed(1), y = (-r * Math.cos(a)).toFixed(1);
      return `<g transform="translate(${x} ${y}) scale(1.5)" class="dartpin"><circle r="2.2" fill="#11151B" opacity=".5"/>
        <path d="M0 0 L5 -5" stroke="#D9DEE5" stroke-width="1.1" stroke-linecap="round"/>
        <path d="M4.2 -4.2 L11.5 -11.5" stroke="#3A3F47" stroke-width="2.8" stroke-linecap="round"/>
        <path d="M4.2 -4.2 L11.5 -11.5" stroke="#9AA3AE" stroke-width="1" stroke-dasharray="1 1.2"/>
        <path d="M11.5 -11.5 L15.5 -15.5" stroke="#E8ECF1" stroke-width="0.9"/>
        <path d="M15 -15 L23.5 -17 L21 -21 L17 -23.5 Z" fill="${["#F2A341", "#5AA9E6", "#4CC38A"][k % 3]}" stroke="#11151B" stroke-width=".7"/></g>`;
    }).join("");
    return `<svg viewBox="-115 -115 230 230" width="560" height="560" role="img" aria-label="Live-Scheibe"><circle r="112" fill="#0B0E12"/>${segs}<circle r="6.4" fill="#2E9A4A"/><circle r="2.6" fill="#C8322A"/>${nums}${hits}</svg>`;
  }

  // ---------- Bedienung ----------
  _wire() {
    const root = this.shadowRoot;
    root.querySelectorAll("[data-act]").forEach((el) => el.addEventListener("click", () => this._act(el)));
    root.querySelectorAll("[data-nav]").forEach((el) => el.addEventListener("focus", () => { this._focusId = el.dataset.nav; }));
    root.querySelectorAll("[data-input]").forEach((el) => {
      el.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === "Escape" || ev.key === "GoBack") { ev.preventDefault(); ev.stopPropagation(); this._finishEdit(el); }
      });
      el.addEventListener("blur", () => { if (this._editing !== null) this._finishEdit(el); });
    });
  }
  _finishEdit(el) {
    const i = Number(el.dataset.input);
    const v = el.value.trim();
    this._setup.players[i] = v || "Spieler " + (i + 1);
    this._editing = null;
    this._focusId = "pn" + i;
    this._saveSetup();
    this._render();
  }
  _restoreFocus() {
    const root = this.shadowRoot;
    let el = this._focusId && root.querySelector(`[data-nav="${this._focusId}"]`);
    const tk = !this._menu && root.querySelector('[data-nav="takeout"]');
    if (tk && !this._takeoutShown) { el = tk; }
    this._takeoutShown = !!tk;
    if (!el) el = root.querySelector(this._menu ? '.overlay [data-nav]' : '[data-nav="start"], [data-nav="next"], [data-nav="newm"]') || root.querySelector("[data-nav]");
    if (el) { el.focus({ preventScroll: true }); this._focusId = el.dataset.nav; }
  }
  _call(domain, service, data) { return this._hass.callService(domain, service, data || {}).catch((e) => console.warn("darts-tv", e)); }

  async _act(el) {
    this._snd.unlock();
    const s = this._setup;
    let act = el.dataset.act;
    const i = Number(el.dataset.i);
    if (act === "edit") { this._editing = i; this._focusId = "pin" + i; this._render(); const inp = this.shadowRoot.querySelector(`[data-input="${i}"]`); if (inp) { inp.focus(); inp.select(); } return; }
    if (act === "up" && i > 0) { [s.players[i - 1], s.players[i]] = [s.players[i], s.players[i - 1]]; this._focusId = "pu" + (i - 1); }
    if (act === "del") { s.players.splice(i, 1); if (!s.players.length) s.players.push("Spieler 1"); this._focusId = s.players.length > i ? "pd" + i : "addp"; }
    if (act === "addp" && s.players.length < 8) { s.players.push(el.dataset.name || "Spieler " + (s.players.length + 1)); this._focusId = el.dataset.name ? "addp" : "pn" + (s.players.length - 1); }
    if (act === "mode") { s.mode = el.dataset.v; this._focusId = "m_" + s.mode; }
    if (act === "reload") { window.location.reload(); return; }
    if (act === "speech") { this._setup.speech = this._setup.speech === false; this._focusId = "snd"; if (this._setup.speech) this._say("Sprache an"); }
    if (act === "ring") { this._call("switch", "toggle", { entity_id: E.ring }); return; }
    if (act === "start") { await this._start(); return; }
    if (act === "appupd") {
      this._focusId = "appupd";
      try { window.DartsTV.checkUpdate(); } catch (e) { /* egal */ }
      let b = ""; try { b = " · installiert: Build " + window.DartsTV.appBuild(); } catch (e) { /* egal */ }
      this._sayStatus = "Suche App-Update …" + b;
      this._render();
      setTimeout(() => { try { this._sayStatus = window.DartsTV.updateStatus() + b; } catch (e) { /* egal */ } this._render(); }, 3000);
      return;
    }
    if (act === "saytest") {
      this._focusId = "saytest";
      this._sayStatus = "Teste Ansage über Home Assistant Cloud …";
      this._render();
      this._sayHa("Ansage-Test. Einhundertachtzig!").then(() => {
        this._sayStatus = "Ansage läuft über Home Assistant Cloud (Deutsch)" + (this._setup.speech === false ? " · Sprache ist aus, im Spiel bleibt es still" : "");
      }).catch((e) => {
        let app = "";
        try { app = window.DartsTV && window.DartsTV.status ? " · App: " + window.DartsTV.status() : ""; } catch (x) { /* egal */ }
        this._sayStatus = "Home Assistant Cloud: " + String((e && (e.message || e.body && e.body.message)) || e) + app;
        this._sayLocal("Ansage-Test. Einhundertachtzig!");
      }).finally(() => this._render());
      return;
    }
    if (act === "resume") { this._home = false; this._menu = false; this._focusId = "next"; this._render(); return; }
    if (act === "statusfix") {
      const stS = (this._st(E.status) || {}).state;
      this._focusId = "status";
      this._fixing = Date.now();
      setTimeout(() => this._render(), 4100);
      if (stS === "stopped") { this._call("switch", "turn_on", { entity_id: E.detect }); this._render(); return; }
      if (stS === "takeout" || stS === "takeout_in_progress") { act = "takeout"; }
      else { this._call("button", "press", { entity_id: E.reset }); this._render(); return; }
    }
    if (act === "takeout") {
      const fromStatus = this._focusId === "status";
      const before = (this._st(E.score) || {}).attributes || {};
      const p0 = before.player, v0 = (before.visit || []).length;
      if (!fromStatus) this._focusId = "next";
      this._render();
      await this._call("button", "press", { entity_id: E.reset });
      setTimeout(() => {
        const a = (this._st(E.score) || {}).attributes || {};
        if (a.player === p0 && (a.visit || []).length === v0 && v0 >= 3 && !(a.won || a.winner)) this._call("homedarts", "next_player");
      }, 2000);
      return;
    }
    if (act === "next") { this._call("homedarts", "next_player"); return; }
    if (act === "undo") { this._call("homedarts", "undo_visit"); return; }
    if (act === "menu") { this._menu = true; this._focusId = "mx4"; }
    if (act === "closemenu") { this._menu = false; this._focusId = "next"; }
    if (act === "resetdet") { this._menu = false; this._focusId = "next"; this._call("button", "press", { entity_id: E.reset }); }
    if (act === "newmatch") { this._menu = false; this._focusId = "next"; this._call("button", "press", { entity_id: E.newMatch }); }
    if (act === "end") { this._menu = false; this._focusId = "start"; this._call("select", "select_option", { entity_id: E.game, option: "off" }); }
    this._saveSetup();
    this._render();
  }
  _adjust(key, dir) {
    const s = this._setup;
    const cyc = (arr, v) => arr[(arr.findIndex((a) => a[0] === v) + dir + arr.length) % arr.length][0];
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    if (key === "legs") s.legs = clamp(s.legs + dir, 1, 11);
    if (key === "sets") s.sets = clamp(s.sets + dir, 1, 7);
    if (key === "in") s.in = cyc(INOUT, s.in);
    if (key === "out") s.out = cyc(INOUT, s.out);
    if (key === "bull") s.bull = cyc(BULL, s.bull);
    if (key === "rounds") s.rounds = clamp(s.rounds + dir * 5, 0, 50);
    if (key === "bot") s.bot = s.bot === 0 && dir > 0 ? 30 : clamp(s.bot + dir * 5, 0, 120) < 30 ? 0 : clamp(s.bot + dir * 5, 0, 120);
    if (key === "bullOff") s.bullOff = !s.bullOff;
    this._focusId = "s_" + key;
    this._saveSetup();
    this._render();
  }
  async _start() {
    if (this._busy) return;
    this._busy = true;
    const s = this._setup;
    const n = Math.min(s.players.length, 8);
    try {
      for (let k = 1; k <= 8; k++) {
        await this._call("text", "set_value", { entity_id: `text.autodarts_board_ubungsspiel_spieler_${k}`, value: k <= n ? s.players[k - 1] : "" });
      }
      await this._call("number", "set_value", { entity_id: E.count, value: n });
      const data = { game: s.mode, legs: s.legs, sets: s.sets, bot_level: s.bot, bull_off: s.bullOff };
      if (this._isX01(s.mode)) Object.assign(data, { in_mode: s.in, out_mode: s.out, bull_mode: s.bull, max_rounds: s.rounds });
      await this._call("homedarts", "start_game", data);
      this._home = false;
      this._startPending = Date.now(); // bis Home Assistant das Spiel meldet, nicht zurück ins Hauptmenü springen
      this._focusId = "next";
      this._render();
    } finally { this._busy = false; }
  }

  _onKey(ev) {
    if (!this.isConnected || !this._hass) return;
    this._snd.unlock();
    if (this._editing !== null) return;
    const k = ev.key;
    const root = this.shadowRoot;
    const active = root.activeElement;
    const game = (this._st(E.game) || {}).state || "off";
    const running = game !== "off" && !this._home;
    const handled = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (k === "MediaPlayPause" || k === "MediaPlay" || k === "MediaPause") { if (running) { handled(); this._call("homedarts", "next_player"); } return; }
    if (k === "ContextMenu" || k === "Menu" || k === "F1") { if (running) { handled(); this._menu = !this._menu; this._focusId = this._menu ? "mx4" : "next"; this._render(); } return; }
    if (k === "Escape" || k === "GoBack" || k === "BrowserBack" || k === "Backspace") {
      handled();
      if (this._editAdj) { this._focusId = "s_" + this._editAdj; this._editAdj = null; this._render(); return; }
      if (this._menu) { this._menu = false; this._focusId = "next"; this._render(); }
      else if (running) { this._home = true; this._focusId = "resume"; this._render(); }
      return;
    }
    if (k === "Enter" || k === "Select") {
      if (active && active.dataset && active.dataset.adj) {
        handled();
        const key = active.dataset.adj;
        this._editAdj = this._editAdj === key ? null : key;
        this._focusId = "s_" + key;
        this._render();
      }
      return; // Buttons lösen selbst per Enter aus
    }
    const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (!dirs[k]) return;
    handled();
    // Werte nur im Bearbeiten-Modus ändern (OK auf das Feld); sonst bewegen die Pfeile nur zwischen den Feldern
    if (this._editAdj && active && active.dataset && active.dataset.adj === this._editAdj && (k === "ArrowLeft" || k === "ArrowRight")) { this._adjust(this._editAdj, k === "ArrowLeft" ? -1 : 1); return; }
    if (this._editAdj) { this._editAdj = null; this._render(); }
    this._move(dirs[k]);
  }
  _move([dx, dy]) {
    const root = this.shadowRoot;
    const scope = this._menu ? root.querySelector(".overlay") : root;
    const els = [...scope.querySelectorAll("[data-nav]")];
    const cur = root.activeElement && els.includes(root.activeElement) ? root.activeElement : null;
    if (!cur) { if (els[0]) els[0].focus(); return; }
    const r0 = cur.getBoundingClientRect();
    const c0 = [r0.left + r0.width / 2, r0.top + r0.height / 2];
    let best = null, bestD = Infinity;
    for (const el of els) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const c = [r.left + r.width / 2, r.top + r.height / 2];
      const vx = c[0] - c0[0], vy = c[1] - c0[1];
      const along = vx * dx + vy * dy;
      if (along <= 4) continue;
      const across = Math.abs(dx ? vy : vx);
      const d = along + across * 2.5;
      if (d < bestD) { bestD = d; best = el; }
    }
    if (best) { best.focus({ preventScroll: true }); this._focusId = best.dataset.nav; }
  }

  _css() {
    return `
:host{position:fixed;inset:0;z-index:9;background:#11151B;display:block}
.wrap{position:fixed;inset:0;background:#11151B;overflow:hidden}
.stage{position:absolute;width:${DTV_W}px;height:${DTV_H}px;transform-origin:0 0;box-sizing:border-box;padding:40px 56px;display:flex;flex-direction:column;gap:28px;color:#E8ECF1;font-family:Inter,"Segoe UI",Roboto,sans-serif}
h1{margin:0;font-size:44px;font-weight:700;letter-spacing:.3px}
h2{margin:0 0 14px;font-size:30px;font-weight:700}
.head{display:flex;align-items:center;justify-content:space-between}
.title{display:flex;align-items:center;gap:20px}.sub{font-size:24px;color:#9AA5B3}
.hright{display:flex;align-items:center;gap:16px}
.pill{display:flex;align-items:center;gap:12px;background:#1B2129;border:1px solid #2A323D;border-radius:999px;padding:12px 22px;font-size:22px;color:#C9D1DB;font-family:inherit;cursor:pointer}.pill b{font-size:22px;color:#7F8A98;margin-left:4px}.pill i{width:14px;height:14px;border-radius:50%;display:inline-block}
.muted{color:#9AA5B3;font-size:22px}.hint{font-size:20px;color:#9AA5B3;font-weight:400;margin:0 0 16px}
.card{background:#171C23;border:1px solid #242B35;border-radius:28px;padding:28px}
button,.srow,input{font-family:inherit;outline:none}
[data-nav]:focus{box-shadow:0 0 0 5px #F2A341,0 0 28px rgba(242,163,65,.55);transform:scale(1.03);position:relative;z-index:2}
.btn{height:72px;padding:0 28px;border-radius:18px;border:1px solid #2A323D;background:#1D232C;color:#E8ECF1;font-size:24px;font-weight:600;transition:transform .12s}
.btn.small{height:56px;font-size:20px}.btn.icon{width:64px;padding:0;font-size:22px}
.btn.primary{background:#5AA9E6;border-color:#5AA9E6;color:#0D1620;font-weight:700}
.btn.danger{background:#5A1F22;border-color:#8A2E33}
.btn.takeout{width:100%;height:84px;background:#4CC38A;border-color:#4CC38A;color:#0D1A12;font-size:28px;font-weight:800}
.btn.dashed{width:100%;background:transparent;border:2px dashed #3A4452}
.chip.saytest{margin-left:20px;font-size:20px;padding:8px 18px;vertical-align:middle}.saystat{margin:6px 0 0;color:#F2A341}
.btn.resume{height:80px;margin-top:auto;margin-bottom:16px;background:#5AA9E6;border:none;color:#0D1620;font-size:28px;font-weight:800}
.btn.resume + .btn.start{margin-top:0}
.btn.start{margin-top:auto;height:92px;background:#F2A341;border:none;color:#11151B;font-size:30px;font-weight:800}
.grid{display:grid;grid-template-columns:5fr 7fr;gap:32px;flex:1;min-height:0}
.left,.right{display:flex;flex-direction:column;min-height:0}
.plist{display:flex;flex-direction:column;gap:12px;overflow:hidden}
.prow{display:flex;align-items:center;gap:14px}
.nr{width:28px;color:#7F8A98;font-size:22px}
.dot{width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;color:#11151B;font-size:24px;flex:none}
.pname,.pinput{flex:1;height:64px;border-radius:16px;border:1px solid #2A323D;background:#1D232C;color:#E8ECF1;font-size:26px;font-weight:600;text-align:left;padding:0 20px}
.pinput{border-color:#F2A341}
.addrow{margin-top:14px}
.chips{display:flex;flex-wrap:wrap;gap:12px;margin-top:4px}
.chip{height:64px;padding:0 24px;border-radius:16px;border:1px solid #2A323D;background:#1D232C;color:#E8ECF1;font-size:23px;font-weight:600}
.chip.on{background:#F2A341;border-color:#F2A341;color:#11151B}
.sgrid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:24px}
.srow{display:flex;justify-content:space-between;align-items:center;background:#1D232C;border-radius:16px;padding:0 22px;height:72px;font-size:23px;color:#C9D1DB}
.val{display:flex;align-items:center;gap:16px}.val b{color:#4A5361;font-size:28px}
.srow.editing{background:#2A2216;box-shadow:0 0 0 5px #F2A341,0 0 28px rgba(242,163,65,.55)}.srow.editing .val b{color:#F2A341}.srow.editing .val em{color:#F2A341}.val em{font-style:normal;font-weight:700;color:#E8ECF1;min-width:120px;text-align:center}
.pgrid{display:grid;gap:20px}
.pcard{background:#171C23;border:3px solid #242B35;border-radius:26px;padding:20px 26px;display:flex;flex-direction:column;gap:6px}
.pstats{display:flex;gap:28px;font-size:26px;color:#9AA5B3}.pstats b{color:#E8ECF1;font-size:30px}
.pgrid.two .pstats{font-size:20px}.pgrid.two .pstats b{font-size:22px}
.pcard.act{background:#1F2630;border-color:#F2A341}
.plast{display:flex;align-items:baseline;gap:14px;font-size:24px;color:#9AA5B3;border-top:2px solid #262E39;padding-top:8px;margin-top:4px;white-space:nowrap;overflow:hidden}
.plast b{font-size:34px;color:#F2A341}.plast span{font-size:22px;color:#7F8A98;overflow:hidden;text-overflow:ellipsis}
.plast.lbust b{color:#F27474}.plast.empty b{color:#5C6673}
.pgrid.two .plast{font-size:18px;padding-top:4px}.pgrid.two .plast b{font-size:24px}.pgrid.two .plast span{font-size:16px}
.ptop{display:flex;justify-content:space-between;align-items:center;font-size:42px;font-weight:700}.ptop .muted{font-size:24px;font-weight:500}.ptop i{width:22px;height:22px;border-radius:50%;display:inline-block;margin-right:16px;vertical-align:middle}
.rest{font-size:112px;font-weight:800;line-height:1;color:#B9C2CE}.pcard.act .rest{color:#fff}
.pgrid.two .rest{font-size:72px}.pgrid.two .ptop{font-size:32px}.pgrid.two .pcard{padding:14px 22px}
.lower{display:grid;grid-template-columns:7fr 5fr;grid-template-rows:minmax(0,1fr);gap:28px;flex:1;min-height:0}
.lcol{display:flex;flex-direction:column;gap:20px;min-height:0}
.lower.two .lcol{gap:14px}.lower.two .dart{height:96px}.lower.two .dart b{font-size:42px}.lower.two .dart span{font-size:18px}.lower.two .card{padding-top:14px;padding-bottom:14px}.lower.two .co b{font-size:34px}.lower.two .big{font-size:32px}
.vhead{display:flex;justify-content:space-between;align-items:baseline}.big{font-size:40px;color:#E8ECF1}
.darts{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.dart{height:140px;border-radius:20px;background:#1D232C;border:1px solid #2A323D;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
.dart b{font-size:56px;font-weight:800}.dart span{font-size:22px;color:#9AA5B3}.dart.empty{background:#14181E}.dart.empty b{color:#5C6673}
.co{display:flex;justify-content:space-between;align-items:center;border-color:#F2A341;background:#1F2630;font-size:24px;color:#C9D1DB}.co b{font-size:44px;color:#F2A341;letter-spacing:1px}
.hang{background:#3A2E1A;border-color:#E6A23C;font-size:30px;font-weight:800;text-align:center;color:#F5D7A1}.hang small{font-size:22px;font-weight:500;color:#C9D1DB}
.bust{background:#3A1E22;border-color:#8A2E33;font-size:34px;font-weight:800;text-align:center}
.win{background:#1F2A22;border-color:#4CC38A}.win h2{font-size:44px;margin-bottom:6px}
.winfo{margin:0 0 18px;font-size:28px;color:#C9D1DB}.winfo b{color:#fff;font-size:34px}
.ctrl{display:flex;gap:16px}.ctrl .btn{flex:1}.ctrl.bottom{margin-top:auto}
.boardcard{display:flex;align-items:center;justify-content:center;min-height:0;overflow:hidden}.boardcard svg{height:100%;width:auto;max-width:100%}
.overlay{position:absolute;inset:0;background:rgba(5,7,10,.72);display:flex;align-items:center;justify-content:center;z-index:5}
.menu{background:#171C23;border:1px solid #2A323D;border-radius:28px;padding:36px;width:640px;display:flex;flex-direction:column;gap:16px}
`;
  }
}
if (!customElements.get("darts-tv-card")) customElements.define("darts-tv-card", DartsTvCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: "darts-tv-card", name: "Darts TV", description: "Vollbild-Darts für die Fernbedienung (HomeDarts)" });
console.info("darts-tv-card " + DTV_VERSION);
