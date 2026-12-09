// Čista logika bodovanja i tržnice (bez mreže) - lako se testira.
const INGREDIENT_ORDER = ["carrot", "bread", "cheese", "meat", "fish", "mushroom"];

const recipeComplete = r => r.ingredients.every(t => r.items.some(i => i.type === t));

// Namirnice iste vrste idu zajedno (redoslijed vrsta zadaje `order`), unutar vrste od najvrjednije ka najmanje vrijednoj.
function sortByTypes(items, order = INGREDIENT_ORDER) {
  const rank = t => { const k = order.indexOf(t); return k < 0 ? order.length : k; };
  return [...items].sort((a, b) => rank(a.type) - rank(b.type) || b.value - a.value || String(a.id).localeCompare(String(b.id)));
}

// --- Specijalni kuhari ---
// Vrijednosti na jednom mjestu (balans je podešen simulacijom desetina hiljada partija).
const CHEF_VALUES = {
  master: 6,            // Majstor: bodova po namirnici svoje vrste u receptima
  masterFish: 7,        // riba se traži u samo 6 od 20 recepata, pa Majstor ribe dobija malo više po komadu
  masterMeat: 7,        // meso je u 9 od 20 recepata
  perfectionist: 20,    // po potpuno završenom receptu
  gambler: 3,           // po otvorenoj tajnoj gajbi
  triple: 7,            // po trojki iste vrste u jednom receptu (povrh osnovnih +15)
  collectorPer: 4,      // po različitoj vrsti u receptima
  collectorAll: 12,     // dodatno kad su pokrivene svih šest vrsta
  inspector: 13         // po namirnici koju je protivnik ostavio u inventaru
};
const CV = CHEF_VALUES;
const masterPts = type => type === "fish" ? CV.masterFish : type === "meat" ? CV.masterMeat : CV.master;

const MASTERS = [
  ["carrot", "🥕", "Majstor mrkve", "mrkvu"], ["bread", "🥖", "Majstor hljeba", "hljeb"],
  ["cheese", "🧀", "Majstor sira", "sir"], ["meat", "🥩", "Majstor mesa", "meso"],
  ["fish", "🐟", "Majstor ribe", "ribu"], ["mushroom", "🍄", "Majstor gljiva", "gljive"]
].map(([type, emoji, name, acc]) => ({ id: "master-" + type, type, emoji, name,
  desc: `+${masterPts(type)} bodova za svaku ${acc} u receptima.` }));

const CHEFS = [
  ...MASTERS,
  { id: "perfectionist", emoji: "✨", name: "Perfekcionista", desc: `+${CV.perfectionist} bodova za svaki potpuno završen recept.` },
  { id: "gambler", emoji: "🎲", name: "Kockar", desc: `+${CV.gambler} boda svaki put kada otvoriš tajnu gajbu.` },
  { id: "triple-king", emoji: "👑", name: "Kralj trojki", desc: `+${CV.triple} bodova za svaku trojku iste vrste u jednom receptu.` },
  { id: "collector", emoji: "🧺", name: "Sakupljač", desc: `+${CV.collectorPer} bodova za svaku različitu vrstu u tvojim receptima. Svih šest vrsta: +${6 * CV.collectorPer + CV.collectorAll}.` },
  { id: "inspector", emoji: "🕵️", name: "Inspektor", desc: `Na kraju: +${CV.inspector} bodova za svaku namirnicu koju je protivnik ostavio u inventaru.` }
];
const chefById = id => CHEFS.find(c => c.id === id);

// Bodovi jednog kuhara. `opponents` treba samo Inspektoru. Vraća null ako se još ne može znati.
function chefPoints(chef, player, opponents, { final = true } = {}) {
  const recipes = player.recipes || [];
  if (chef.type) return masterPts(chef.type) * recipes.reduce((n, r) => n + r.items.filter(i => i.type === chef.type).length, 0);
  switch (chef.id) {
    case "perfectionist": return CV.perfectionist * recipes.filter(recipeComplete).length;
    case "gambler": return CV.gambler * (player.boxesOpened || 0);
    case "triple-king": return CV.triple * recipes.reduce((n, r) => {
      const c = {}; r.items.forEach(i => { c[i.type] = (c[i.type] || 0) + 1; });
      return n + Object.values(c).filter(k => k >= 3).length; }, 0);
    case "collector": {
      const kinds = new Set(recipes.flatMap(r => r.items.map(i => i.type))).size;
      return CV.collectorPer * kinds + (kinds >= 6 ? CV.collectorAll : 0);
    }
    case "inspector": return final ? CV.inspector * (opponents || []).reduce((n, o) => n + (o.inventory || []).length, 0) : null;
  }
  return 0;
}

function scoreRecipe(recipe) {
  const sum = recipe.items.reduce((n, i) => n + i.value, 0);
  const complete = recipeComplete(recipe);
  const completionBonus = complete ? (recipe.ingredients.length >= 4 ? 20 : 15) : 0;
  const counts = {};
  recipe.items.forEach(i => { counts[i.type] = (counts[i.type] || 0) + 1; });
  const tripleBonus = Object.values(counts).filter(n => n >= 3).length * 15;
  return { id: recipe.id, name: recipe.name, emoji: recipe.emoji, complete,
    ingredientPoints: sum, completionBonus, tripleBonus,
    items: sortByTypes(recipe.items, recipe.ingredients) };
}

function scorePlayer(player, opponents = []) {
  const recipeDetails = player.recipes.map(scoreRecipe);
  const ingredientPoints = recipeDetails.reduce((n, r) => n + r.ingredientPoints, 0);
  const completionBonus = recipeDetails.reduce((n, r) => n + r.completionBonus, 0);
  const setsBonus = recipeDetails.reduce((n, r) => n + r.tripleBonus, 0);
  const unusedPenalty = player.inventory.reduce((n, i) => n + i.value, 0);
  const chefDetails = (player.chefs || []).map(chefById).filter(Boolean)
    .map(c => ({ id: c.id, name: c.name, emoji: c.emoji, desc: c.desc, points: chefPoints(c, player, opponents) }));
  const chefBonus = chefDetails.reduce((n, c) => n + c.points, 0);
  const stars = player.stars || 0, bonusStars = starBonus(stars), autoWin = stars >= AUTO_WIN_STARS;
  return { ingredientPoints, completionBonus, setsBonus, chefBonus, chefDetails, unusedPenalty,
    stars, starBonus: bonusStars, autoWin,
    total: ingredientPoints + completionBonus + setsBonus + chefBonus + bonusStars - unusedPenalty,
    recipeDetails, unused: sortByTypes(player.inventory) };
}


// --- Michelinov dvoboj (runde 4-6) ---
const DUEL_START_ROUND = 4, MAX_ROUNDS = 6, AUTO_WIN_STARS = 3, STAR_POINTS = 25;
const isDuelRound = r => r >= DUEL_START_ROUND && r <= MAX_ROUNDS;
const starBonus = stars => STAR_POINTS * (stars || 0); // 1 zvjezdica +25, 2 zvjezdice +50 (3 = automatska pobjeda)

// Veća vrijednost pobjeđuje, uz jedan izuzetak: 1 ruši 10. Vraća 1 (a pobjeđuje), -1 (a gubi) ili 0 (izjednačeno).
function duelCompare(a, b) {
  if (a === b) return 0;
  if (a === 1 && b === 10) return 1;
  if (a === 10 && b === 1) return -1;
  return a > b ? 1 : -1;
}

// entries: [{ playerId, item | null }]. Igrač bez namirnice (null) gubi od svakoga ko je postavio namirnicu.
// Zvjezdicu dobija samo igrač koji strogo pobijedi SVE protivnike. Iste vrijednosti se poništavaju,
// a ciklus od tri igrača (A>B>C>A) nema pobjednika.
function resolveDuel(entries) {
  const val = e => (e.item ? e.item.value : null);
  const cmp = (x, y) => {
    const a = val(x), b = val(y);
    if (a === null && b === null) return 0;
    if (a === null) return -1;
    if (b === null) return 1;
    return duelCompare(a, b);
  };
  const pairs = [];
  for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
    const a = val(entries[i]), b = val(entries[j]);
    pairs.push({ a: entries[i].playerId, b: entries[j].playerId, result: cmp(entries[i], entries[j]),
      oneBeatsTen: (a === 1 && b === 10) || (a === 10 && b === 1) });
  }
  const winners = entries.filter(e => val(e) !== null && entries.every(o => o === e || cmp(e, o) === 1));
  const winnerId = winners.length === 1 ? winners[0].playerId : null;
  const entrants = entries.filter(e => e.item);
  const hasTie = entrants.some((e, i) => entrants.some((o, j) => j > i && cmp(e, o) === 0));
  const reason = winnerId ? "winner" : !entrants.length ? "none" : hasTie ? "tie" : "cycle";
  return { winnerId, reason, pairs, oneBeatsTen: pairs.some(p => p.oneBeatsTen) };
}

// 10 namirnica -> 6 otkrivenih + 4 skrivene (2 najvrijednije + 2 najmanje vrijedne).
// Pri izjednačenju vrijednosti, redoslijed odlučuje slučajnost (shuffle prije stabilnog sortiranja).
function splitMarket(items, shuffle) {
  const sorted = shuffle(items).sort((a, b) => a.value - b.value);
  const low = sorted.slice(0, 2), high = sorted.slice(-2);
  const visible = sorted.slice(2, -2);
  return { visible, hidden: [...low, ...high] };
}

module.exports = { DUEL_START_ROUND, MAX_ROUNDS, AUTO_WIN_STARS, STAR_POINTS, isDuelRound, starBonus, duelCompare, resolveDuel,
  INGREDIENT_ORDER, CHEF_VALUES, CHEFS, chefById, chefPoints, sortByTypes, recipeComplete, scoreRecipe, scorePlayer, splitMarket };
