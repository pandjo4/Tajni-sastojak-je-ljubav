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
