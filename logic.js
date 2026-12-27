// Pure outfit rules: no DOM, no storage. Shared by the app and test.js.
(function (root) {
  const CATS = { top: "Shirt / T-shirt / kurta", bottom: "Trousers / jeans / shorts", layer: "Jacket / sweater", shoes: "Shoes" };
  const GROUPS = { top: "Tops", bottom: "Bottoms", layer: "Layers", shoes: "Shoes" };
  const OCC = ["Casual", "Office", "Party", "Festive", "Gym"];
  const WX = ["Hot", "Mild", "Cold", "Rainy"];
  // wears before an item goes to the basket; 0 means it never does
  const LIMIT = { top: 1, bottom: 3, layer: 5, shoes: 0 };
  // name: [hex, family]
  const COL = {
    Black: ["#1b1b1d", "neutral"], White: ["#f6f6f3", "neutral"], Grey: ["#8b8e93", "neutral"], Navy: ["#1f2d55", "neutral"],
    Beige: ["#cdb995", "neutral"], Cream: ["#eee5ce", "neutral"], Brown: ["#6b4a32", "earth"], Olive: ["#66703a", "earth"],
    "Denim blue": ["#4a6f9c", "neutral"], "Light blue": ["#a9c8e8", "neutral"], Blue: ["#2d62c9", "blue"], Green: ["#2f7d4f", "green"],
    Maroon: ["#76202f", "red"], Red: ["#c33232", "red"], Pink: ["#e29cae", "pink"], Orange: ["#d9742c", "orange"],
    Yellow: ["#e0b92f", "yellow"], Purple: ["#6d4a92", "purple"],
  };
  const PAIRS = ["blue+earth", "blue+orange", "blue+pink", "blue+yellow", "green+earth", "red+blue", "pink+earth",
    "orange+earth", "yellow+earth", "red+earth", "green+yellow", "pink+purple", "purple+blue"];

  // fills in fields that items saved by the first version do not have
  const normalise = (i) => ({ worn: 0, dirty: false, fav: false, price: 0, limit: LIMIT[i.cat], ...i });

  const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
  const addDays = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10);
  const comboKey = (set) => set.filter((i) => i.cat === "top" || i.cat === "bottom").map((i) => i.id).sort().join("+");

  function pair(a, b) {
    const x = COL[a.colour][1], y = COL[b.colour][1];
    if (a.colour === b.colour) return ["Black", "White", "Navy", "Grey"].includes(a.colour) ? 0 : -2;
    if (x === "neutral" && y === "neutral") return 2;
    if (x === "neutral" || y === "neutral") return 3;
    if (x === y) return 1;
    return PAIRS.includes(x + "+" + y) || PAIRS.includes(y + "+" + x) ? 2 : -4;
  }

  // the kind of garment, read from its name ("Olive cargos" -> cargo)
  const KINDS = [["tee", /\btee\b|t-?shirt/], ["polo", /polo/], ["kurta", /kurta/], ["shirt", /shirt/],
    ["jeans", /jean|denim/], ["cargo", /cargo/], ["joggers", /jogger|track/], ["shorts", /short/], ["trousers", /trouser|chino|pant/]];
  const kind = (i) => KINDS.find(([, re]) => re.test(i.name.toLowerCase()))?.[0];
  // points for wearing that kind to that occasion
  const DRESS = {
    Casual: { tee: 0.8, polo: 0.6, jeans: 0.6, cargo: 0.5, shorts: 0.4, kurta: -0.5 },
    Office: { shirt: 1.2, polo: 0.3, tee: -1.5, trousers: 1.2, cargo: -2, joggers: -3, shorts: -3 },
    Party: { shirt: 0.8, polo: 0.3, jeans: 0.5, trousers: 0.4, cargo: -1, joggers: -2, shorts: -1.5 },
    Festive: { kurta: 2.5, shirt: 0.8, tee: -2, polo: -0.8, trousers: 1, cargo: -2, joggers: -3, shorts: -3 },
    Gym: { tee: 1, joggers: 2, shorts: 2, shirt: -3, jeans: -3, trousers: -2, cargo: -2 },
  };
  // 0 is black, 1 is white
  const light = (i) => {
    const n = parseInt(COL[i.colour][0].slice(1), 16);
    return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  };
  const CLASH = { "Black+Navy": -2, "Black+Brown": -1, "Cream+White": -1.5, "Denim blue+Light blue": -1.5 };
  const PATTERN = /strip|check|plaid|print|slogan|floral/i;

  // how the whole look works, beyond colour families
  function style(set, occ) {
    const top = set.find((i) => i.cat === "top"), bottom = set.find((i) => i.cat === "bottom");
    const layer = set.find((i) => i.cat === "layer");
    let s = 0;
    for (const i of set) s += DRESS[occ]?.[kind(i)] ?? 0;
    if (top && bottom) {
      // light against dark reads as deliberate; two near-identical shades look flat
      const gap = Math.abs(light(top) - light(bottom));
      s += gap >= 0.35 ? 1.2 : gap >= 0.18 ? 0.5 : -0.8;
      s += CLASH[[top.colour, bottom.colour].sort().join("+")] ?? 0;
      if (kind(top) === "kurta" && ["cargo", "joggers", "shorts"].includes(kind(bottom))) s -= 2;
    }
    if (layer && top) {
      if (layer.colour === top.colour) s -= 1;
      if (PATTERN.test(layer.name) && PATTERN.test(top.name)) s -= 1.5;
    }
    return s;
  }

  function lastWornMap(log, date) {
    const map = {};
    for (const w of log) {
      const d = dayDiff(date, w.date);
      if (d < 0) continue;
      for (const id of w.items) if (!(map[id] <= d)) map[id] = d;
    }
    return map;
  }

  function fits(it, occ, wx) {
    if (!it.occ.includes(occ)) return false;
    return !(wx === "Hot" && (it.warm === "warm" || it.cat === "layer"));
  }

  function score(set, ctx, last) {
    let s = 0;
    for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) {
      s += (set[i].cat === "shoes" || set[j].cat === "shoes" ? 0.4 : 1) * pair(set[i], set[j]);
    }
    s /= Math.max(1, set.length - 1);
    if (set.filter((i) => i.cat !== "shoes" && COL[i.colour][1] !== "neutral").length > 1) s -= 1;
    s += style(set, ctx.occ);
    for (const i of set) {
      const d = last[i.id];
      const minor = i.cat === "shoes" || i.cat === "layer";
      if (d <= 3) s -= (4 - d) * (minor ? 0.3 : 1.2);
      else if (d === undefined && ctx.log.length) s += 0.3; // bring out unworn clothes
      if (i.fav) s += 0.4;
      if (ctx.wx === "Cold") s += i.warm === "warm" ? 1 : i.warm === "light" ? -1 : 0;
      if (ctx.wx === "Hot" && i.warm === "light") s += 0.8;
      if (ctx.wx === "Rainy" && i.cat !== "top" && ["White", "Cream", "Beige"].includes(i.colour)) s -= 2;
    }
    if (ctx.saved?.includes(comboKey(set))) s += 1.5;
    return s;
  }

  // ctx: {occ, wx, date, log, saved, blocked, lock, includeDirty}
  function suggest(items, ctx) {
    const lock = ctx.lock && items.find((i) => i.id === ctx.lock);
    const by = (cat) => {
      if (lock && lock.cat === cat) return ctx.includeDirty || !lock.dirty ? [lock] : [];
      return items.filter((i) => i.cat === cat && (ctx.includeDirty || !i.dirty) && fits(i, ctx.occ, ctx.wx));
    };
    const tops = by("top"), bottoms = by("bottom"), shoes = by("shoes");
    let layers = by("layer");
    const needLayer = (lock && lock.cat === "layer") || (ctx.wx === "Cold" && layers.length);
    if (!needLayer) layers = [null, ...layers];
    const last = lastWornMap(ctx.log, ctx.date);
    const best = new Map();
    for (const t of tops) for (const b of bottoms) {
      const key = comboKey([t, b]);
      if (ctx.blocked?.includes(key)) continue;
      for (const s of shoes.length ? shoes : [null]) for (const l of layers) {
        const set = [l, t, b, s].filter(Boolean);
        let v = score(set, ctx, last);
        if (l && (ctx.wx === "Mild" || ctx.wx === "Rainy")) v -= l.warm === "warm" ? 1.2 : 0.3;
        if (!best.has(key) || v > best.get(key).v) best.set(key, { set, v, key });
      }
    }
    return diversify([...best.values()].sort((a, b) => b.v - a.v));
  }

  // keeps neighbouring options from repeating the same shirt or trousers
  function diversify(sorted) {
    const head = sorted.slice(0, 60), out = [], used = {};
    while (head.length) {
      let at = 0, top = -Infinity;
      head.forEach((o, i) => {
        const v = o.v - o.set.reduce((n, it) => n + (it.cat === "shoes" ? 0.1 : 0.9) * (used[it.id] || 0), 0);
        if (v > top) { top = v; at = i; }
      });
      const [o] = head.splice(at, 1);
      out.push(o);
      for (const it of o.set) used[it.id] = (used[it.id] || 0) + 1;
    }
    return out.concat(sorted.slice(60));
  }

  // one wear: count it and send to the basket when the limit is reached
  function wearItem(it) {
    const worn = it.worn + 1;
    return { ...it, worn, dirty: it.dirty || (it.limit > 0 && worn >= it.limit) };
  }

  // days: [{date, occ, wx}] -> [{...day, set|null}], tracking laundry as it goes
  function plan(items, days, ctx) {
    let pool = items.map((i) => ({ ...i }));
    const log = [...ctx.log];
    return days.map((day) => {
      const pick = suggest(pool, { ...ctx, ...day, log, lock: null })[0];
      if (!pick) return { ...day, set: null };
      const ids = pick.set.map((i) => i.id);
      pool = pool.map((i) => (ids.includes(i.id) ? wearItem(i) : i));
      log.push({ date: day.date, items: ids });
      return { ...day, set: pick.set.map((i) => items.find((x) => x.id === i.id)) };
    });
  }

  // things that are worth owning: [name, type, colour, occasions]
  const BUY = [
    ["White sneakers", "shoes", "White", ["Casual", "Office", "Party", "Gym"]],
    ["Brown loafers", "shoes", "Brown", ["Office", "Party", "Festive"]],
    ["Black joggers", "bottom", "Black", ["Gym", "Casual"]],
    ["Beige chino trousers", "bottom", "Beige", ["Casual", "Office", "Party", "Festive"]],
    ["Black trousers", "bottom", "Black", ["Office", "Party", "Festive"]],
    ["Grey trousers", "bottom", "Grey", ["Office", "Party", "Festive"]],
    ["White shirt", "top", "White", ["Casual", "Office", "Party", "Festive"]],
    ["Light blue shirt", "top", "Light blue", ["Casual", "Office", "Party"]],
    ["Maroon kurta", "top", "Maroon", ["Festive"]],
    ["Denim jacket", "layer", "Denim blue", ["Casual", "Party"]],
    ["Navy sweater", "layer", "Navy", ["Casual", "Office"]],
  ];

  // what to buy next, most useful first: [{name, cat, colour, why}]
  function gaps(items) {
    const list = (words) => (words.length > 1 ? words.slice(0, -1).join(", ") + " and " + words.at(-1) : words[0]);
    const found = [];
    for (const [name, cat, colour, occ] of BUY) {
      const it = { name, cat, colour, occ };
      if (items.some((i) => i.cat === cat && i.colour === colour && kind(i) === kind(it))) continue;
      const has = (c, o) => items.some((i) => i.cat === c && i.occ.includes(o));
      const unlocks = cat === "top" || cat === "bottom" ? occ.filter((o) => !has(cat, o) && has(cat === "top" ? "bottom" : "top", o)) : [];
      let why = "", rank = 0;
      if (cat === "shoes") {
        const without = occ.filter((o) => !has("shoes", o));
        if (without.length) { why = `You have no shoes for ${list(without)}.`; rank = 50 + without.length; }
      } else if (cat === "layer") {
        const layers = items.filter((i) => i.cat === "layer").length;
        if (layers < 2) { why = layers ? "You only have one layer for cooler days." : "You have nothing to layer on cold days."; rank = 10; }
      } else {
        const others = items.filter((i) => i.cat === (cat === "top" ? "bottom" : "top") && i.occ.some((o) => occ.includes(o)));
        const good = others.filter((i) => pair(it, i) >= 2 && Math.abs(light(it) - light(i)) >= 0.18).length;
        const word = cat === "top" ? "bottoms" : "tops";
        if (unlocks.length) { why = `Gives you ${list(unlocks)} outfits, which you can't make now.`; rank = 100; }
        else if (kind(it) === "kurta") { if (!items.some((i) => kind(i) === "kurta")) why = "You have no kurta for festive days."; rank = 40; }
        else if (good) { why = `Goes well with ${good} of your ${word}.`; rank = good; }
      }
      if (why) found.push({ name, cat, colour, why, rank });
    }
    // no more than two of one type, so the list stays varied
    const used = {};
    return found.sort((a, b) => b.rank - a.rank).filter((g) => (used[g.cat] = (used[g.cat] || 0) + 1) <= 2).slice(0, 5);
  }

  function weatherKind({ max, rain }) {
    if (rain) return "Rainy";
    return max >= 30 ? "Hot" : max <= 18 ? "Cold" : "Mild";
  }

  const api = { CATS, GROUPS, OCC, WX, LIMIT, COL, normalise, dayDiff, addDays, comboKey, pair, lastWornMap, suggest, wearItem, plan, gaps, weatherKind };
  if (typeof module !== "undefined") module.exports = api;
  else root.Logic = api;
})(this);
