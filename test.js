// run with: node test.js
const assert = require("node:assert");
const L = require("./logic.js");

const item = (id, cat, colour, extra) => L.normalise({ id, name: id, cat, colour, occ: ["Casual"], warm: "medium", ...extra });
const items = [item("t1", "top", "White"), item("t2", "top", "Olive"), item("b1", "bottom", "Navy"), item("s1", "shoes", "White")];
const ctx = { occ: "Casual", wx: "Mild", date: "2026-12-26", log: [], saved: [], blocked: [] };
const ids = (o) => o.set.map((i) => i.id);

assert.equal(L.suggest(items, ctx).length, 2);
assert.ok(L.suggest(items.map((i) => (i.id === "t1" ? { ...i, dirty: true } : i)), ctx).every((o) => !ids(o).includes("t1")), "dirty items are skipped");
assert.ok(ids(L.suggest(items, { ...ctx, lock: "t2" })[0]).includes("t2"), "locked item is used");
assert.equal(L.suggest(items, { ...ctx, blocked: ["b1+t1"] }).length, 1, "hidden pairing is skipped");
assert.equal(ids(L.suggest(items, { ...ctx, log: [{ date: "2026-12-25", items: ["t1"] }] })[0])[0], "t2", "recent wear drops down");

assert.equal(L.wearItem(items[0]).dirty, true, "a top needs washing after one wear");
assert.equal(L.wearItem(items[2]).dirty, false, "trousers last three wears");
assert.equal(L.wearItem(L.wearItem(L.wearItem(items[2]))).dirty, true);
assert.equal(L.wearItem(items[3]).dirty, false, "shoes never go in the basket");

const days = [0, 1, 2].map((n) => ({ date: L.addDays(ctx.date, n), occ: "Casual", wx: "Mild" }));
const week = L.plan(items, days, ctx);
assert.deepEqual(week.map((d) => !!d.set), [true, true, false], "plan runs out of clean tops");
assert.equal(items[0].worn, 0, "planning does not change the wardrobe");

assert.ok(L.gaps(items).length > 0);
assert.equal(L.weatherKind({ max: 34, rain: false }), "Hot");
assert.equal(L.weatherKind({ max: 34, rain: true }), "Rainy");
const look = (occ, list) => ids(L.suggest(list.map((i) => ({ ...i, occ: [occ] })), { ...ctx, occ })[0]);
const named = (id, cat, colour, name) => item(id, cat, colour, { name });
const shirtOrTee = [named("tee", "top", "White", "White tee"), named("shirt", "top", "White", "White shirt"), named("tr", "bottom", "Navy", "Navy trousers")];
assert.ok(look("Office", shirtOrTee).includes("shirt"), "office prefers a shirt to a tee");
assert.ok(look("Gym", shirtOrTee).includes("tee"), "gym prefers a tee");
assert.ok(look("Casual", [item("t", "top", "Black"), item("navy", "bottom", "Navy"), item("beige", "bottom", "Beige")]).includes("beige"), "contrast beats black with navy");
console.log("All checks passed");
