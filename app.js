const { CATS, GROUPS, OCC, WX, LIMIT, COL, normalise, addDays, comboKey, pair, lastWornMap, suggest, wearItem, plan, gaps, weatherKind } = Logic;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null)); return e; };
const today = () => new Date().toLocaleDateString("en-CA");
const niceDate = (d) => new Date(d + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const WARM = ["light", "medium", "warm"];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const EXAMPLES = [
  ["White oxford shirt", "top", "White", ["Office", "Casual", "Party"], "medium"],
  ["Olive T-shirt", "top", "Olive", ["Casual", "Gym"], "light"],
  ["Maroon kurta", "top", "Maroon", ["Festive"], "medium"],
  ["Navy chinos", "bottom", "Navy", ["Office", "Casual", "Party"], "medium"],
  ["Beige trousers", "bottom", "Beige", ["Office", "Casual", "Festive"], "medium"],
  ["Black joggers", "bottom", "Black", ["Gym", "Casual"], "light"],
  ["Denim jacket", "layer", "Denim blue", ["Casual", "Party"], "medium"],
  ["White sneakers", "shoes", "White", ["Casual", "Office", "Party", "Gym"], "medium"],
  ["Brown loafers", "shoes", "Brown", ["Office", "Festive", "Party"], "medium"],
].map((a, i) => normalise({ id: "ex" + i, name: a[0], cat: a[1], colour: a[2], occ: a[3], warm: a[4], example: true }));

let db = null, items = [], log = [], prefs = { saved: [], blocked: [], planOcc: {} };
let forecast = null, undoWear = null, toastTimer = 0;
const ui = { tab: "today", occ: null, wx: null, shown: false, page: 0, lock: null, filter: "All", picked: new Set(), planSeed: 0 };

const usingExamples = () => !items.length;
const pool = () => (usingExamples() ? EXAMPLES : items);
const context = (extra) => ({ occ: ui.occ, wx: ui.wx, date: today(), log, saved: prefs.saved, blocked: prefs.blocked, lock: ui.lock, ...extra });

/* ---------- storage (IndexedDB, on this device) ---------- */
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function openStore() {
  const open = indexedDB.open("outfit-suggestor", 2);
  open.onupgradeneeded = () => {
    for (const n of ["items", "wears", "meta"]) if (!open.result.objectStoreNames.contains(n)) open.result.createObjectStore(n, { keyPath: "id" });
  };
  const idb = await req(open);
  idb.onversionchange = () => location.reload();
  return {
    all: (n) => req(idb.transaction(n).objectStore(n).getAll()),
    write: (fn) => new Promise((ok, no) => {
      const t = idb.transaction(["items", "wears", "meta"], "readwrite");
      fn((n) => t.objectStore(n));
      t.oncomplete = ok;
      t.onabort = () => no(t.error);
    }),
  };
}
async function reload() {
  items = (await db.all("items")).map(normalise);
  log = await db.all("wears");
  prefs = { ...prefs, ...(await db.all("meta")).find((m) => m.id === "prefs") };
  render();
}
async function save(fn) {
  try { await db.write(fn); await reload(); return true; }
  catch (err) { toast("Couldn't save. Your device storage may be full."); return false; }
}
const savePrefs = () => save((s) => s("meta").put({ ...prefs, id: "prefs" }));

/* ---------- shared pieces ---------- */
function toast(text, undo) {
  $("toasttext").textContent = text;
  undoWear = undo || null;
  $("undo").hidden = !undo;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 6000);
}
$("undo").onclick = () => { $("toast").hidden = true; undoWear?.(); };

function art(it) {
  const box = el("div", { className: "pic " + it.cat });
  if (it.photo) box.append(el("img", { src: it.photo, alt: it.name, loading: "lazy" }));
  else {
    const paths = { top: "M30 14 12 26l8 16 8-4v48h44V38l8 4 8-16-18-12c-4 10-26 10-30 0z", bottom: "M28 12h44l6 76H58l-8-50-8 50H22z", layer: "M34 10 14 22 8 82h14l4-40v48h22V30h4v60h22V42l4 40h14l-6-60-20-12-16 14z", shoes: "M8 58c14 0 22-18 30-18l10 14c14 8 44 8 44 22v6H8z" };
    box.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path fill="${COL[it.colour][0]}" stroke="#7f8794" stroke-width="1.5" d="${paths[it.cat]}"/></svg>`;
  }
  return box;
}
// a tile is a button when onClick is given
function tile(it, onClick, sub) {
  const pic = art(it);
  if (it.dirty) pic.append(el("span", { className: "badge", textContent: "In basket" }));
  const text = el("span", { className: "cap" }, (it.fav ? "★ " : "") + it.name,
    el("small", { textContent: sub ?? it.colour + (it.example ? " · example" : "") }));
  const t = el(onClick ? "button" : "div", { className: "tile" + (it.dirty ? " dirty" : "") }, pic, text);
  if (onClick) { t.type = "button"; t.onclick = onClick; }
  return t;
}
function chips(host, list, isOn, pick) {
  host.replaceChildren(...list.map((v) => {
    const b = el("button", { type: "button", textContent: v });
    b.dataset.v = v;
    b.setAttribute("aria-pressed", isOn(v));
    b.onclick = () => pick(v);
    return b;
  }));
}
const button = (text, onclick, className = "") => el("button", { type: "button", textContent: text, onclick, className });
const empty = (text) => el("p", { className: "note", textContent: text });

/* ---------- wearing ---------- */
async function wear(set, occ) {
  if (usingExamples() || !db) return;
  const ids = set.map((i) => i.id), stamp = Date.now();
  const worn = items.filter((i) => ids.includes(i.id)).map(wearItem);
  const dirtied = worn.filter((i) => i.dirty && !items.find((x) => x.id === i.id).dirty).map((i) => i.id);
  const entry = { id: String(stamp), date: today(), occ, items: ids, names: set.map((i) => i.name), dirtied };
  if (await save((s) => { s("wears").put(entry); worn.forEach((i) => s("items").put(i)); })) {
    Fun.confetti();
    ui.page = 0;
    render();
    toast(dirtied.length ? `Logged. ${dirtied.length} item${dirtied.length > 1 ? "s" : ""} moved to the basket.` : "Logged.", () => unwear(entry.id));
  }
}
async function unwear(id) {
  const entry = log.find((w) => w.id === id);
  if (!entry) return;
  await save((s) => {
    s("wears").delete(id);
    for (const it of items) {
      // washing after this wear already reset the count, so leave those alone
      if (!entry.items.includes(it.id) || it.washed > Number(id)) continue;
      s("items").put({ ...it, worn: Math.max(0, it.worn - 1), dirty: entry.dirtied?.includes(it.id) ? false : it.dirty });
    }
  });
}

/* ---------- today ---------- */
const ICONS = {
  Casual: '<path d="M8 4 3 7l2 4 2-1v10h10V10l2 1 2-4-5-3c-1 3-7 3-8 0z"/>',
  Office: '<rect x="3" y="8" width="18" height="12"/><path d="M9 8V5h6v3M3 13h18"/>',
  Party: '<path d="M5 4h14l-7 8zM12 12v8M8 20h8"/>',
  Festive: '<path d="M3 13h18c-1 4-4.500 6-9 6s-8-2-9-6zM12 4c3 3 2.500 6 0 6s-3-3 0-6z"/>',
  Gym: '<path d="M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12"/>',
  Hot: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  Mild: '<path d="M8 6a4 4 0 0 1 7 2M5 4l1.500 1.500M11 2v2M3 10h2M8 19h9a4 4 0 0 0 0-8 5.500 5.500 0 0 0-10.500 1.500A3.300 3.300 0 0 0 8 19z"/>',
  Cold: '<path d="M12 2v20M3.500 7l17 10M3.500 17l17-10M9 4l3 2 3-2M9 20l3-2 3 2"/>',
  Rainy: '<path d="M7 14h10a4 4 0 0 0 0-8 5.500 5.500 0 0 0-10.500 1.500A3.300 3.300 0 0 0 7 14zM8 17l-1 3M13 17l-1 3M18 17l-1 3"/>',
};
// matches the thresholds in Logic.weatherKind
const RANGE = { Hot: "30°+", Mild: "19–29°", Cold: "≤18°", Rainy: "Wet" };
function picker(host, list, current, pick) {
  chips(host, list, (v) => v === current, pick);
  for (const b of host.children) {
    const v = b.dataset.v;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[v]}</svg>`;
    b.append(el("span", { textContent: v }));
    if (RANGE[v]) b.append(el("small", { textContent: RANGE[v] }));
  }
}
function reason(set) {
  const t = set.find((i) => i.cat === "top"), b = set.find((i) => i.cat === "bottom");
  const p = pair(t, b), low = b.colour.toLowerCase();
  let r = p >= 2 ? `${t.colour} and ${low} pair well.` : p >= 0 ? `${t.colour} with ${low} is a safe, tonal choice.` : `${t.colour} with ${low} is a bold pairing.`;
  const last = lastWornMap(log, today());
  const d = Math.min(last[t.id] ?? 99, last[b.id] ?? 99);
  if (d <= 3) r += ` You wore part of this ${d === 0 ? "today" : d === 1 ? "yesterday" : d + " days ago"}.`;
  else if (log.length && (last[t.id] === undefined || last[b.id] === undefined)) r += " Includes something you haven't worn yet.";
  return r;
}
function renderToday() {
  picker($("occ"), OCC, ui.occ, (v) => { ui.occ = v; ui.page = 0; renderToday(); });
  picker($("wx"), WX, ui.wx, (v) => { ui.wx = v; ui.page = 0; renderToday(); });
  const locked = pool().find((i) => i.id === ui.lock);
  $("lockbar").hidden = !locked;
  if (locked) $("locktext").textContent = `Styling around ${locked.name}`;

  const clean = (c) => items.filter((i) => i.cat === c && !i.dirty).length;
  const low = usingExamples() ? [] : ["top", "bottom"].filter((c) => items.some((i) => i.cat === c && i.dirty) && clean(c) <= 1);
  $("low").hidden = !low.length;
  $("low").textContent = `Laundry day soon: ${low.map((c) => `${clean(c)} clean ${clean(c) === 1 ? c : c + "s"}`).join(" and ")} left.`;

  $("ask").hidden = ui.shown;
  $("chosen").hidden = !ui.shown;
  $("submit").disabled = !(ui.occ && ui.wx);
  const host = $("looks");
  host.replaceChildren();
  $("lookbar").replaceChildren();
  if (!ui.shown) return;
  $("chosentext").textContent = `${ui.occ} · ${ui.wx}`;
  const list = suggest(pool(), context());
  if (!list.length) {
    host.append(empty(`No ${ui.occ.toLowerCase()} outfit for ${ui.wx.toLowerCase()} weather with what's clean. Check the basket, or add clothes marked for this occasion.`));
    return;
  }
  const looks = list.slice(0, 12);
  const at = Math.min(ui.page, looks.length - 1);
  const deck = el("div", { className: "deck", tabIndex: 0, ariaLabel: "Looks. Swipe or use the arrow keys." });
  looks.forEach((o, n) => {
    const isSaved = prefs.saved.includes(o.key);
    const actions = el("div", { className: "row" });
    const wearIt = button("Wear this today", () => { wearIt.disabled = true; wear(o.set, ui.occ); }, "primary");
    const love = button(isSaved ? "★ Saved" : "☆ Save", () => {
      prefs.saved = isSaved ? prefs.saved.filter((k) => k !== o.key) : [...prefs.saved, o.key];
      savePrefs();
    });
    const nope = button("Not this", async (e) => {
      e.target.closest(".card").classList.add("toss");
      await new Promise((done) => setTimeout(done, 320));
      prefs.blocked = [...prefs.blocked, o.key];
      await savePrefs();
      toast("Hidden. That pairing won't be suggested.", () => { prefs.blocked = prefs.blocked.filter((k) => k !== o.key); savePrefs(); });
    });
    wearIt.disabled = love.disabled = nope.disabled = usingExamples() || !db;
    love.classList.toggle("loved", isSaved);
    actions.append(wearIt, love, nope);
    const [top, bottom] = ["top", "bottom"].map((c) => o.set.find((i) => i.cat === c));
    const match = pair(top, bottom);
    const stamp = el("span", { className: "stamp", textContent: isSaved ? "Favourite" : match >= 3 ? "Sharp" : match >= 2 ? "Easy" : match >= 0 ? "Tonal" : "Bold" });
    deck.append(el("article", { className: "card" },
      el("h2", { textContent: `Look ${n + 1}` }), stamp,
      el("div", { className: "lay" }, ...o.set.map((i, k) => { const t = tile(i); t.append(el("span", { className: "no", textContent: "0" + (k + 1) })); return t; })),
      el("ol", { className: "list" }, ...o.set.map((i) => el("li", {}, el("span", { textContent: i.name }), el("span", { textContent: i.colour + (i.example ? " · example" : "") })))),
      el("p", { className: "why quote", textContent: reason(o.set) }), actions));
  });
  const count = el("span", { className: "why" });
  const step = () => deck.firstElementChild.offsetWidth + parseFloat(getComputedStyle(deck).columnGap);
  const move = (by) => deck.scrollTo({ left: (ui.page + by) * step(), behavior: "smooth" });
  const prev = button("←", () => move(-1)), next = button("→", () => move(1));
  prev.ariaLabel = "Previous look";
  next.ariaLabel = "Next look";
  // wide screens show several cards, so the last position is earlier
  const perView = () => Math.max(1, Math.round(deck.clientWidth / step()));
  const last = () => Math.max(0, looks.length - perView());
  const mark = (n) => {
    ui.page = n;
    const end = Math.min(looks.length, n + perView());
    count.textContent = `${end > n + 1 ? `${n + 1}–${end}` : n + 1} of ${looks.length}`;
    prev.disabled = n === 0;
    next.disabled = n >= last();
  };
  deck.onscroll = () => deck.clientWidth && mark(Math.max(0, Math.min(last(), Math.round(deck.scrollLeft / step()))));
  $("lookbar").append(prev, count, next);
  host.append(deck);
  const first = Math.min(at, last());
  mark(first);
  deck.scrollLeft = first * step();
}
$("submit").onclick = () => { ui.shown = true; ui.page = 0; Fun.enter(); render(); window.scrollTo(0, 0); };
$("surprise").onclick = () => {
  const wx = ui.wx || "Mild";
  const options = OCC.filter((occ) => suggest(pool(), context({ occ, wx })).length);
  if (!options.length) return toast("Nothing clean to choose from. Check the basket.");
  const occ = options[Math.floor(Math.random() * options.length)];
  ui.wx = wx;
  renderToday();
  $("surprise").disabled = $("submit").disabled = true;
  Fun.spin([...$("occ").children], OCC.indexOf(occ), () => {
    ui.occ = occ;
    ui.shown = true;
    ui.page = Math.floor(Math.random() * Math.min(12, suggest(pool(), context()).length));
    $("surprise").disabled = false;
    Fun.enter();
    render();
  });
};
$("change").onclick = () => { ui.shown = false; render(); window.scrollTo(0, 0); };
for (const width of ["900px", "1300px"]) matchMedia(`(min-width: ${width})`).addEventListener("change", () => ui.tab === "today" && renderToday());
$("unlock").onclick = () => { ui.lock = null; ui.page = 0; renderToday(); };

/* ---------- local weather ---------- */
$("locate").onclick = () => {
  const msg = $("wxmsg");
  if (!navigator.geolocation) return (msg.textContent = "This browser can't share your location. Pick the weather above.");
  msg.textContent = "Checking the weather…";
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    try {
      const url = "https://api.open-meteo.com/v1/forecast?timezone=auto&current=temperature_2m,precipitation"
        + "&daily=temperature_2m_max,precipitation_probability_max"
        + `&latitude=${coords.latitude.toFixed(1)}&longitude=${coords.longitude.toFixed(1)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      const d = await res.json();
      forecast = Object.fromEntries(d.daily.time.map((date, i) => [date, weatherKind({
        max: d.daily.temperature_2m_max[i], rain: d.daily.precipitation_probability_max[i] >= 60,
      })]));
      ui.wx = weatherKind({ max: d.current.temperature_2m, rain: d.current.precipitation > 0.2 || forecast[today()] === "Rainy" });
      ui.page = 0;
      msg.textContent = `${Math.round(d.current.temperature_2m)}°C now.`;
      render();
    } catch (err) { msg.textContent = "Couldn't get the weather. Pick it above."; }
  }, () => (msg.textContent = "Location wasn't shared. Pick the weather above."), { timeout: 10000 });
};

/* ---------- closet ---------- */
function renderCloset() {
  chips($("filter"), ["All", ...Object.values(GROUPS), "Favourites"], (v) => v === ui.filter, (v) => { ui.filter = v; renderCloset(); });
  const q = $("search").value.trim().toLowerCase();
  const show = pool().filter((i) => (ui.filter === "All" || (ui.filter === "Favourites" ? i.fav : GROUPS[i.cat] === ui.filter))
    && (i.name + " " + i.colour).toLowerCase().includes(q));
  const host = $("clothes");
  host.replaceChildren();
  if (!show.length) return host.append(empty("Nothing matches."));
  for (const c in GROUPS) {
    const group = show.filter((i) => i.cat === c);
    if (group.length) host.append(el("div", {}, el("p", { className: "label", textContent: `${GROUPS[c]} (${group.length})` }),
      el("div", { className: "grid" }, ...group.map((i) => tile(i, i.example ? null : () => openForm(i))))));
  }
}
$("search").oninput = renderCloset;

/* ---------- laundry ---------- */
function renderLaundry() {
  const dirty = items.filter((i) => i.dirty);
  ui.picked = new Set([...ui.picked].filter((id) => dirty.some((i) => i.id === id)));
  $("bcount").textContent = `Basket: ${dirty.length}`;
  $("washall").disabled = !dirty.length;
  $("washsel").disabled = !ui.picked.size;
  $("basket").replaceChildren(...dirty.map((i) => {
    const t = tile(i, () => { ui.picked.has(i.id) ? ui.picked.delete(i.id) : ui.picked.add(i.id); renderLaundry(); });
    t.setAttribute("aria-pressed", ui.picked.has(i.id));
    return t;
  }));
}
async function wash(list) {
  const before = list.map((i) => ({ ...i }));
  const washed = Date.now();
  if (await save((s) => list.forEach((i) => s("items").put({ ...i, dirty: false, worn: 0, washed })))) {
    Fun.washer();
    toast(`Washed ${list.length} item${list.length > 1 ? "s" : ""}.`, () => save((s) => before.forEach((i) => s("items").put(i))));
  }
}
$("washall").onclick = () => wash(items.filter((i) => i.dirty));
$("washsel").onclick = () => wash(items.filter((i) => ui.picked.has(i.id)));

/* ---------- plan and packing ---------- */
function weekDays() {
  return Array.from({ length: 7 }, (_, n) => {
    const date = addDays(today(), n);
    const weekend = [0, 6].includes(new Date(date + "T12:00").getDay());
    return { date, occ: prefs.planOcc[date] || (weekend ? "Casual" : "Office"), wx: forecast?.[date] || ui.wx || "Mild" };
  });
}
function renderPlan() {
  // "Plan again" rotates which pairings are skipped, so the week changes
  let blocked = prefs.blocked;
  for (let n = 0; n < ui.planSeed; n++) {
    const first = plan(pool(), weekDays().slice(0, 1), context({ blocked }))[0];
    if (first.set) blocked = [...blocked, comboKey(first.set)];
  }
  let week = plan(pool(), weekDays(), context({ blocked }));
  if (ui.planSeed && !week[0].set) { ui.planSeed = 0; week = plan(pool(), weekDays(), context()); }
  $("week").replaceChildren(...week.map((day, n) => {
    const select = el("select", { ariaLabel: "Occasion for " + niceDate(day.date) });
    OCC.forEach((o) => select.add(new Option(o, o, false, o === day.occ)));
    select.onchange = () => { prefs.planOcc = { ...prefs.planOcc, [day.date]: select.value }; db ? savePrefs() : renderPlan(); };
    const head = el("div", { className: "row between" }, el("strong", { textContent: `${n ? niceDate(day.date) : "Today"} · ${day.wx}` }), select);
    const li = el("li", {}, head);
    if (!day.set) li.append(el("p", { className: "why", textContent: "Nothing clean is marked for this day. Plan a wash, or add clothes for this occasion." }));
    else {
      li.append(el("div", { className: "strip" }, ...day.set.map((i) => tile(i, null, ""))));
      if (!n && !usingExamples()) li.append(button("Wear this today", () => wear(day.set, day.occ)));
    }
    return li;
  }));
}
$("replan").onclick = () => { ui.planSeed = (ui.planSeed + 1) % 6; renderPlan(); };
OCC.forEach((o) => $("tripocc").add(new Option(o)));
WX.forEach((w) => $("tripwx").add(new Option(w, w, w === "Mild", w === "Mild")));
$("pack").onclick = () => {
  const n = Math.min(21, Math.max(1, Math.round(Number($("days").value)) || 1));
  const days = Array.from({ length: n }, (_, i) => ({ date: addDays(today(), i), occ: $("tripocc").value, wx: $("tripwx").value }));
  // assume everything is washed before leaving, and trousers can be re-worn on the trip
  const clean = pool().map((i) => ({ ...i, dirty: false, worn: 0 }));
  const trip = plan(clean, days, context({ log: [] }));
  const host = $("bag");
  host.replaceChildren();
  const packed = [...new Map(trip.flatMap((d) => d.set || []).map((i) => [i.id, i])).values()];
  if (!packed.length) return host.append(empty("No clothes are marked for that occasion and weather."));
  const short = trip.filter((d) => !d.set).length;
  if (short) host.append(empty(`You can dress for ${n - short} of ${n} days before running out. Pack extra tops or plan a wash.`));
  host.append(el("p", { className: "why", textContent: `${packed.length} items for ${n - short} day${n - short === 1 ? "" : "s"}.` }),
    el("div", { className: "grid" }, ...packed.map((i) => tile(pool().find((x) => x.id === i.id)))));
};

/* ---------- stats ---------- */
function renderStats() {
  const count = {};
  for (const w of log) for (const id of w.items) count[id] = (count[id] || 0) + 1;
  const unworn = items.filter((i) => !count[i.id]);
  const value = items.reduce((n, i) => n + (i.price || 0), 0);
  const stat = (n, label) => el("div", {}, el("b", { textContent: n }), label);
  $("numbers").replaceChildren(
    stat(items.length, "items in your closet"),
    stat(suggestionCount(), "top and bottom pairings"),
    stat(items.length ? Math.round((100 * (items.length - unworn.length)) / items.length) + "%" : "0%", "of items worn"),
    stat(value ? value.toLocaleString() : "–", "wardrobe value"));
  const host = $("insights");
  host.replaceChildren();
  const block = (title, list, sub) => list.length && host.append(el("div", {}, el("p", { className: "label", textContent: title }),
    el("div", { className: "grid" }, ...list.map((i) => tile(i, () => openForm(i), sub(i))))));
  block("Most worn", items.filter((i) => count[i.id]).sort((a, b) => count[b.id] - count[a.id]).slice(0, 3),
    (i) => `${count[i.id]} wear${count[i.id] > 1 ? "s" : ""}` + (i.price ? ` · ${Math.round(i.price / count[i.id])} per wear` : ""));
  block("Waiting to be worn", unworn.slice(0, 6), () => "Tap to style it");
  const next = items.length ? gaps(items) : [];
  if (next.length) host.append(el("div", { className: "card" }, el("h2", { textContent: "Worth buying next" }),
    ...next.map((g) => el("p", { className: "why", textContent: `${g.colour} ${g.cat}: pairs well with ${g.adds} of your ${g.cat === "top" ? "bottoms" : "tops"}.` }))));

  $("history").replaceChildren(...(log.length ? [...log].sort((a, b) => b.id.localeCompare(a.id)).slice(0, 60).map((w) =>
    el("li", { className: "row between" },
      el("div", { style: "flex:1;min-width:0" }, el("strong", { textContent: `${niceDate(w.date)} · ${w.occ}` }), el("div", { className: "why", textContent: w.names.join(", ") })),
      button("Remove", () => unwear(w.id)))) : [el("li", { textContent: "Nothing logged yet. Tap \"Wear this today\" on an outfit." })]));
  $("unhide").hidden = !prefs.blocked.length;
  $("unhide").textContent = `Show ${prefs.blocked.length} hidden pairing${prefs.blocked.length > 1 ? "s" : ""} again`;
}
function suggestionCount() {
  return items.filter((i) => i.cat === "top").reduce((n, t) => n + items.filter((b) => b.cat === "bottom" && pair(t, b) >= 0).length, 0);
}
$("unhide").onclick = () => { prefs.blocked = []; savePrefs(); };

/* ---------- add and edit ---------- */
let edit = null, draft = null, photo = null, queue = [], total = 0, armed = false, named = false, busy = 0;
for (const k in CATS) $("cat").add(new Option(CATS[k], k));
for (const k in COL) $("colour").add(new Option(k));
const autoName = () => {
  if (!named) $("name").value = `${$("colour").value} ${{ top: "shirt", bottom: "trousers", layer: "jacket", shoes: "shoes" }[$("cat").value]}`;
};
function formChips() {
  chips($("focc"), OCC, (v) => draft.occ.includes(v), (v) => { draft.occ = draft.occ.includes(v) ? draft.occ.filter((x) => x !== v) : [...draft.occ, v]; formChips(); });
  chips($("fwarm"), WARM.map(cap), (v) => cap(draft.warm) === v, (v) => { draft.warm = v.toLowerCase(); formChips(); });
}
function preview() {
  const src = photo || edit?.photo;
  $("preview").replaceChildren(...(src ? [el("div", { className: "pic" }, el("img", { src, alt: "Selected photo" }))] : []));
}
function itemButtons() {
  $("tobasket").textContent = edit?.dirty ? "Mark clean" : "Put in basket";
  $("fav").textContent = edit?.fav ? "★ Favourite" : "☆ Favourite";
}
function openForm(it) {
  if (!db) return toast("Saving is blocked in this browser.");
  edit = it || null; photo = null; armed = false; named = !!it;
  const keep = draft;
  draft = { occ: it ? [...it.occ] : keep && total > 1 ? [...keep.occ] : ["Casual"], warm: it ? it.warm : "medium" };
  $("form").reset();
  if (it) { $("name").value = it.name; $("cat").value = it.cat; $("colour").value = it.colour; }
  else autoName();
  $("limit").value = it ? it.limit : LIMIT[$("cat").value];
  $("price").value = it?.price || "";
  $("dtitle").textContent = it ? "Edit item" : total > 1 ? `Photo ${total - queue.length} of ${total}` : "Add clothing";
  $("itemactions").hidden = !it;
  $("skip").hidden = !(total > 1);
  $("del").textContent = "Delete"; $("ferr").textContent = ""; $("save").disabled = false;
  formChips(); preview(); itemButtons();
  if (!$("dlg").open) $("dlg").showModal();
}
function guessColour(canvas) {
  const s = 40, x = el("canvas", { width: s, height: s }).getContext("2d");
  x.drawImage(canvas, canvas.width * 0.3, canvas.height * 0.3, canvas.width * 0.4, canvas.height * 0.4, 0, 0, s, s);
  const d = x.getImageData(0, 0, s, s).data, votes = {};
  for (let i = 0; i < d.length; i += 4) {
    let best, bd = Infinity;
    for (const n in COL) {
      const h = parseInt(COL[n][0].slice(1), 16), r = d[i] - (h >> 16), g = d[i + 1] - ((h >> 8) & 255), b = d[i + 2] - (h & 255);
      const q = 2 * r * r + 4 * g * g + 3 * b * b;
      if (q < bd) { bd = q; best = n; }
    }
    votes[best] = (votes[best] || 0) + 1;
  }
  return Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
}
async function readPhoto(file) {
  const turn = ++busy;
  const url = URL.createObjectURL(file);
  $("save").disabled = true;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (turn !== busy) return;
    const k = Math.min(1, 800 / Math.max(img.width, img.height));
    const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) }), x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    photo = c.toDataURL("image/jpeg", 0.82);
    $("colour").value = guessColour(c);
    autoName(); preview();
  } catch (err) {
    if (turn === busy) $("ferr").textContent = "That photo couldn't be read. Try a JPEG or PNG.";
  } finally {
    URL.revokeObjectURL(url);
    if (turn === busy) $("save").disabled = false;
  }
}
function nextInQueue() {
  const file = queue.shift();
  if (!file) { total = 0; return $("dlg").close(); }
  openForm();
  readPhoto(file);
}
$("addphotos").onclick = () => $("bulk").click();
$("bulk").onchange = (e) => {
  queue = [...e.target.files]; total = queue.length; e.target.value = "";
  if (total && db) nextInQueue();
};
$("addone").onclick = () => { queue = []; total = 0; openForm(); };
$("photo").onchange = (e) => e.target.files[0] && readPhoto(e.target.files[0]);
$("colour").onchange = autoName;
$("cat").onchange = () => { $("limit").value = LIMIT[$("cat").value]; autoName(); };
$("name").oninput = () => (named = true);
$("skip").onclick = nextInQueue;
$("cancel").onclick = () => $("dlg").close();
$("dlg").onclose = () => { queue = []; total = 0; busy++; };
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if ($("save").disabled) return;
  if (!draft.occ.length) return ($("ferr").textContent = "Pick at least one occasion.");
  if (!$("name").value.trim()) { named = false; autoName(); }
  $("save").disabled = true;
  const record = normalise({
    ...edit, id: edit ? edit.id : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: $("name").value.trim(), cat: $("cat").value, colour: $("colour").value, occ: draft.occ, warm: draft.warm,
    limit: Math.max(0, Number($("limit").value) || 0), price: Math.max(0, Number($("price").value) || 0),
    photo: photo || edit?.photo || null,
  });
  if (await save((s) => s("items").put(record))) nextInQueue();
  else $("save").disabled = false;
};
async function patch(change) {
  const next = { ...edit, ...change };
  if (await save((s) => s("items").put(next))) { edit = next; itemButtons(); }
}
$("tobasket").onclick = () => patch(edit.dirty ? { dirty: false, worn: 0, washed: Date.now() } : { dirty: true });
$("fav").onclick = () => patch({ fav: !edit.fav });
$("stylethis").onclick = () => {
  if (edit.dirty) return ($("ferr").textContent = "It's in the basket. Mark it clean first.");
  ui.lock = edit.id; ui.occ = edit.occ.includes(ui.occ) ? ui.occ : edit.occ[0]; ui.shown = !!ui.wx; ui.page = 0;
  $("dlg").close();
  go("today");
};
$("del").onclick = async () => {
  if (!armed) { armed = true; return ($("del").textContent = "Tap again to delete"); }
  const id = edit.id;
  if (await save((s) => s("items").delete(id))) $("dlg").close();
};

/* ---------- backup ---------- */
$("backup").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ items, wears: log, prefs })], { type: "application/json" }));
  el("a", { href: url, download: `wardrobe-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$("restore").onclick = () => $("restorefile").click();
$("restorefile").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f || !db) return;
  e.target.value = "";
  try {
    const d = JSON.parse(await f.text());
    const okItem = (i) => typeof i.id === "string" && typeof i.name === "string" && Object.hasOwn(CATS, i.cat) && Object.hasOwn(COL, i.colour)
      && Array.isArray(i.occ) && (!i.photo || String(i.photo).startsWith("data:image/"));
    const okWear = (w) => typeof w.id === "string" && typeof w.date === "string" && Array.isArray(w.items) && Array.isArray(w.names);
    if (!d.items.every(okItem) || !d.wears.every(okWear)) throw new Error("bad file");
    await db.write((s) => {
      d.items.forEach((i) => s("items").put(i));
      d.wears.forEach((w) => s("wears").put(w));
      if (d.prefs) s("meta").put({ ...d.prefs, id: "prefs" });
    });
    await reload();
    $("bmsg").textContent = `Restored ${d.items.length} items.`;
  } catch (err) { $("bmsg").textContent = "That file couldn't be restored. Pick a backup downloaded from this app."; }
};

/* ---------- navigation ---------- */
const PAGES = { today: [["Today's", "edit"], renderToday], closet: [["The", "closet"], renderCloset], laundry: [["The", "laundry"], renderLaundry], planner: [["The week", "ahead"], renderPlan], stats: [["In", "numbers"], renderStats] };
function render() {
  document.body.dataset.tab = ui.tab;
  for (const t in PAGES) $(t).hidden = t !== ui.tab;
  document.querySelectorAll("nav button").forEach((b) => {
    b.setAttribute("aria-current", b.dataset.tab === ui.tab ? "page" : "false");
    if (b.dataset.tab === "laundry") {
      const n = items.filter((i) => i.dirty).length;
      b.querySelector("span").textContent = n ? `Laundry (${n})` : "Laundry";
    }
  });
  const [first, second] = ui.tab === "today" && ui.shown ? ["Your", "looks"] : PAGES[ui.tab][0];
  $("heading").replaceChildren(first + " ", el("i", { textContent: second }));
  $("dateline").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  if (db) {
    $("status").hidden = !usingExamples();
    $("status").textContent = "These are example clothes. Add your photos in Closet and the examples go away.";
  }
  const streak = Fun.streak(log, today(), addDays);
  if (streak > 1) $("dateline").textContent += ` · 🔥 ${streak} day streak`;
  PAGES[ui.tab][1]();
}
function go(tab) { ui.tab = tab; Fun.enter(); render(); window.scrollTo(0, 0); }
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => go(b.dataset.tab)));

async function applyUpdates(updates) {
  for (const u of updates.filter((u) => !prefs.applied?.includes(u.key))) {
    const changed = items.filter((i) => u.ids.includes(i.id) && !i.occ.includes(u.addOcc)).map((i) => ({ ...i, occ: [...i.occ, u.addOcc] }));
    prefs.applied = [...(prefs.applied || []), u.key];
    await save((s) => { changed.forEach((i) => s("items").put(i)); s("meta").put({ ...prefs, id: "prefs" }); });
  }
}

// loads my-photos/my-wardrobe.json once; later edits and deletions are not overwritten
async function importWardrobe() {
  try {
    const res = await fetch("my-photos/my-wardrobe.json", { cache: "no-cache" });
    if (!res.ok) return;
    const file = await res.json();
    await applyUpdates(file.updates || []);
    const fresh = file.items.filter((i) => !prefs.imported?.includes(i.id) && !items.some((x) => x.id === i.id));
    if (!fresh.length) return;
    prefs.imported = [...(prefs.imported || []), ...fresh.map((i) => i.id)];
    await save((s) => { fresh.forEach((i) => s("items").put(i)); s("meta").put({ ...prefs, id: "prefs" }); });
    toast(`Added ${fresh.length} of your clothes.`);
  } catch (err) { /* no wardrobe file, so there is nothing to add */ }
}

(async function start() {
  Fun.enter();
  render();
  try {
    db = await openStore();
    await reload();
    await importWardrobe();
    navigator.storage?.persist?.();
  } catch (err) {
    db = null;
    render();
    $("status").hidden = false;
    $("status").textContent = "This browser is blocking storage, so only example clothes are shown. Leave private browsing and reload.";
  }
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
