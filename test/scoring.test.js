const test = require("node:test");
const assert = require("node:assert/strict");
const { scorePlayer, splitMarket } = require("../scoring");
const it = (type, value) => ({ id: `${type}-${value}`, type, value });
const rec = (ingredients, items, id = 0) => ({ id, name: "R", emoji: "x", ingredients, items });
const P = (recipes, inventory = []) => ({ recipes, inventory });

test("recept od 3 sastojka: zbir + 15", () => {
  const s = scorePlayer(P([rec(["meat","bread","cheese"], [it("meat",5), it("bread",2), it("cheese",3)])]));
  assert.equal(s.total, 10 + 15);
});
test("recept od 4 sastojka: zbir + 20", () => {
  const s = scorePlayer(P([rec(["meat","bread","cheese","carrot"], [it("meat",1), it("bread",1), it("cheese",1), it("carrot",1)])]));
  assert.equal(s.total, 4 + 20);
});
test("tri iste namirnice u receptu: +15 jednom", () => {
  const s = scorePlayer(P([rec(["meat","bread","cheese"], [it("meat",1), it("meat",2), it("meat",3), it("bread",1), it("cheese",1)])]));
  assert.equal(s.setsBonus, 15);
  assert.equal(s.completionBonus, 15);
  assert.equal(s.total, 6 + 1 + 1 + 15 + 15);
});
test("šest istih namirnica: i dalje samo jedan bonus za trojku", () => {
  const items = [1,2,3,4,5,6].map(v => it("meat", v));
  const s = scorePlayer(P([rec(["meat","bread","cheese"], items)]));
  assert.equal(s.setsBonus, 15);
  assert.equal(s.completionBonus, 0);
  assert.equal(s.total, 21 + 15);
});
test("dvije različite grupe od tri: +30", () => {
  const items = [it("meat",1), it("meat",2), it("meat",3), it("bread",1), it("bread",2), it("bread",3)];
  const s = scorePlayer(P([rec(["meat","bread","cheese","carrot"], items)]));
  assert.equal(s.setsBonus, 30);
  assert.equal(s.total, 12 + 30);
});
test("nedovršen recept nosi bodove namirnica, ali ne i bonus", () => {
  const s = scorePlayer(P([rec(["meat","bread","cheese"], [it("meat",7), it("bread",4)])]));
  assert.equal(s.completionBonus, 0);
  assert.equal(s.total, 11);
});
test("neiskorišteni inventar oduzima vrijednosti, rezultat može biti negativan", () => {
  const s = scorePlayer(P([rec(["meat","bread","cheese"], [])], [it("fish",10), it("fish",9)]));
  assert.equal(s.unusedPenalty, 19);
  assert.equal(s.total, -19);
});
test("prazna partija daje 0", () => {
  assert.equal(scorePlayer(P([rec(["meat","bread","cheese"], [])])).total, 0);
});

const fixed = a => [...a];
test("tržnica: 6 otkrivenih + 4 skrivene, skrivene su 2 najmanje i 2 najveće", () => {
  const items = [5,1,9,3,10,2,7,4,8,6].map(v => it("carrot", v));
  const { visible, hidden } = splitMarket(items, fixed);
  assert.equal(visible.length, 6); assert.equal(hidden.length, 4);
  assert.deepEqual(hidden.map(i => i.value).sort((a,b)=>a-b), [1,2,9,10]);
  assert.deepEqual(visible.map(i => i.value).sort((a,b)=>a-b), [3,4,5,6,7,8]);
});
test("tržnica: svaka skrivena niska <= svaka otkrivena <= svaka skrivena visoka (i uz izjednačenja)", () => {
  for (let n = 0; n < 500; n++) {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: "x" + i, type: "fish", value: 1 + Math.floor(Math.random() * 10) }));
    const { visible, hidden } = splitMarket(items, a => [...a].sort(() => Math.random() - .5));
    const lows = hidden.slice(0, 2), highs = hidden.slice(2);
    const vmin = Math.min(...visible.map(i => i.value)), vmax = Math.max(...visible.map(i => i.value));
    assert.ok(Math.max(...lows.map(i => i.value)) <= vmin);
    assert.ok(Math.min(...highs.map(i => i.value)) >= vmax);
  }
});

// --- specijalni kuhari ---
const { chefPoints, chefById, CHEFS, CHEF_VALUES: CV, sortByTypes } = require("../scoring");
const withChefs = (p, chefs, extra = {}) => ({ ...p, chefs, ...extra });
const R3 = ["meat","bread","cheese"];

test("ima 11 kuhara sa jedinstvenim id-evima", () => {
  assert.equal(new Set(CHEFS.map(c => c.id)).size, CHEFS.length);
});
test("Majstor mrkve: bodovi po mrkvi u receptima (ne u inventaru)", () => {
  const p = withChefs(P([rec(["carrot","bread","cheese"], [it("carrot",1), it("carrot",2), it("bread",1)])], [it("carrot",9)]), ["master-carrot"]);
  assert.equal(chefPoints(chefById("master-carrot"), p, []), 2 * CV.master);
});
test("Perfekcionista: bodovi po završenom receptu", () => {
  const done = rec(R3, [it("meat",1), it("bread",1), it("cheese",1)], 1);
  const half = rec(R3, [it("meat",1)], 2);
  assert.equal(chefPoints(chefById("perfectionist"), P([done, half, { ...done, id: 3 }]), []), 2 * CV.perfectionist);
});
test("Kockar: bodovi po otvorenoj gajbi", () => {
  assert.equal(chefPoints(chefById("gambler"), { ...P([]), boxesOpened: 3 }, []), 3 * CV.gambler);
});
test("Kralj trojki: bodovi po trojci u receptu", () => {
  const items = [it("meat",1), it("meat",2), it("meat",3), it("bread",1), it("bread",2), it("bread",3)];
  assert.equal(chefPoints(chefById("triple-king"), P([rec(R3, items)]), []), 2 * CV.triple);
});
test("Sakupljač: bodovi po vrsti, bonus za svih šest", () => {
  const all = ["carrot","bread","cheese","meat","fish","mushroom"].map(t => it(t, 1));
  assert.equal(chefPoints(chefById("collector"), P([rec(R3, all.slice(0,3)), rec(R3, all.slice(3), 1)]), []), 6 * CV.collectorPer + CV.collectorAll);
  assert.equal(chefPoints(chefById("collector"), P([rec(R3, [it("meat",1), it("meat",2)])]), []), CV.collectorPer);
});
test("Inspektor: bodovi po namirnici u inventaru protivnika; tek na kraju", () => {
  const opp = P([], [it("fish",1), it("fish",2), it("meat",5)]);
  assert.equal(chefPoints(chefById("inspector"), P([]), [opp]), 3 * CV.inspector);
  assert.equal(chefPoints(chefById("inspector"), P([]), [opp], { final: false }), null);
});
test("scorePlayer uključuje bonus kuhara u ukupno", () => {
  const p = withChefs(P([rec(R3, [it("meat",5), it("bread",2), it("cheese",3)])]), ["perfectionist", "master-meat"]);
  const s = scorePlayer(p, []);
  assert.equal(s.chefBonus, CV.perfectionist + CV.masterMeat);
  assert.equal(s.total, 10 + 15 + CV.perfectionist + CV.masterMeat);
});
test("sortByTypes: iste vrste zajedno, unutar vrste od najvrjednije", () => {
  const sorted = sortByTypes([it("fish",1), it("carrot",2), it("fish",9), it("carrot",7), it("fish",4)]);
  assert.deepEqual(sorted.map(i => i.type + i.value), ["carrot7","carrot2","fish9","fish4","fish1"]);
});

// --- Michelinov dvoboj ---
const { duelCompare, resolveDuel, starBonus, isDuelRound } = require("../scoring");
const E = (playerId, value) => ({ playerId, item: value == null ? null : it("meat", value) });

test("dvoboj traje samo u rundama 4, 5 i 6", () => {
  assert.deepEqual([1,2,3,4,5,6,7].map(isDuelRound), [false,false,false,true,true,true,false]);
});
test("duelCompare: veća vrijednost pobjeđuje, izjednačeno je 0", () => {
  assert.equal(duelCompare(7, 3), 1);
  assert.equal(duelCompare(3, 7), -1);
  assert.equal(duelCompare(5, 5), 0);
  assert.equal(duelCompare(10, 9), 1);
  assert.equal(duelCompare(2, 1), 1);
});
test("duelCompare: 1 ruši 10, a 10 i dalje ruši sve ostalo", () => {
  assert.equal(duelCompare(1, 10), 1);
  assert.equal(duelCompare(10, 1), -1);
  for (let v = 2; v <= 9; v++) { assert.equal(duelCompare(10, v), 1); assert.equal(duelCompare(1, v), -1); }
});
test("dvoboj u dvoje: pobjednik dobija zvjezdicu, jedinica ruši desetku", () => {
  const r = resolveDuel([E("a", 6), E("b", 4)]);
  assert.equal(r.winnerId, "a"); assert.equal(r.reason, "winner"); assert.equal(r.oneBeatsTen, false);
  const s = resolveDuel([E("a", 10), E("b", 1)]);
  assert.equal(s.winnerId, "b"); assert.equal(s.oneBeatsTen, true);
});
test("dvoboj u dvoje: iste vrijednosti se poništavaju, niko ne dobija ništa", () => {
  const r = resolveDuel([E("a", 7), E("b", 7)]);
  assert.equal(r.winnerId, null); assert.equal(r.reason, "tie");
});
test("dvoboj u troje: igrač koji pobijedi oba protivnika dobija zvjezdicu", () => {
  assert.equal(resolveDuel([E("a", 9), E("b", 4), E("c", 2)]).winnerId, "a");
  assert.equal(resolveDuel([E("a", 4), E("b", 2), E("c", 9)]).winnerId, "c");
  // 10 protiv 1 i 5: desetku ruši samo jedinica, pa desetka ne pobjeđuje oba
  assert.equal(resolveDuel([E("a", 10), E("b", 1), E("c", 5)]).winnerId, null);
});
test("dvoboj u troje: ciklus (1 > 10 > 9 > 1) nema pobjednika", () => {
  const r = resolveDuel([E("a", 1), E("b", 10), E("c", 9)]);
  assert.equal(r.winnerId, null); assert.equal(r.reason, "cycle");
  assert.equal(r.oneBeatsTen, true);
});
test("dvoboj u troje: dvije iste najveće se poništavaju i niko ne dobija zvjezdicu", () => {
  const r = resolveDuel([E("a", 8), E("b", 8), E("c", 3)]);
  assert.equal(r.winnerId, null); assert.equal(r.reason, "tie");
});
test("dvoboj u troje: jedna ista vrijednost ne blokira onoga ko pobjeđuje oba", () => {
  assert.equal(resolveDuel([E("a", 9), E("b", 3), E("c", 3)]).winnerId, "a");
});
test("igrač bez namirnice gubi od svakoga ko je postavio; ako niko nije postavio, nema pobjednika", () => {
  assert.equal(resolveDuel([E("a", 2), E("b", null)]).winnerId, "a");
  assert.equal(resolveDuel([E("a", 2), E("b", null), E("c", null)]).winnerId, "a");
  assert.equal(resolveDuel([E("a", 5), E("b", 8), E("c", null)]).winnerId, "b");
  const none = resolveDuel([E("a", null), E("b", null)]);
  assert.equal(none.winnerId, null); assert.equal(none.reason, "none");
});
test("pobjednik je uvijek najviše jedan (nasumično, 2 i 3 igrača)", () => {
  for (let n = 0; n < 2000; n++) {
    const k = 2 + (n % 2);
    const entries = Array.from({ length: k }, (_, i) => E("p" + i, Math.random() < .1 ? null : 1 + Math.floor(Math.random() * 10)));
    const r = resolveDuel(entries);
    if (r.winnerId) {
      const w = entries.find(e => e.playerId === r.winnerId);
      assert.ok(w.item);
      entries.filter(o => o !== w).forEach(o => assert.ok(!o.item || duelCompare(w.item.value, o.item.value) === 1));
    }
  }
});
test("zvjezdice: +25 po zvjezdici, tri znače automatsku pobjedu", () => {
  assert.equal(starBonus(0), 0); assert.equal(starBonus(1), 25); assert.equal(starBonus(2), 50);
  const s1 = scorePlayer({ ...P([rec(R3, [it("meat",5)])]), stars: 1 });
  assert.equal(s1.starBonus, 25); assert.equal(s1.autoWin, false); assert.equal(s1.total, 5 + 25);
  const s3 = scorePlayer({ ...P([rec(R3, [])]), stars: 3 });
  assert.equal(s3.autoWin, true);
});
