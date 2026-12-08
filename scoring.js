// Čista logika bodovanja i tržnice (bez mreže) - lako se testira.
const recipeComplete = r => r.ingredients.every(t => r.items.some(i => i.type === t));

function scoreRecipe(recipe) {
  const sum = recipe.items.reduce((n, i) => n + i.value, 0);
  const complete = recipeComplete(recipe);
  const completionBonus = complete ? (recipe.ingredients.length >= 4 ? 20 : 15) : 0;
  const counts = {};
  recipe.items.forEach(i => { counts[i.type] = (counts[i.type] || 0) + 1; });
  const tripleBonus = Object.values(counts).filter(n => n >= 3).length * 15;
  return { id: recipe.id, name: recipe.name, emoji: recipe.emoji, complete,
    ingredientPoints: sum, completionBonus, tripleBonus,
    items: recipe.items.map(i => ({ ...i })) };
}

function scorePlayer(player) {
  const recipeDetails = player.recipes.map(scoreRecipe);
  const ingredientPoints = recipeDetails.reduce((n, r) => n + r.ingredientPoints, 0);
  const completionBonus = recipeDetails.reduce((n, r) => n + r.completionBonus, 0);
  const setsBonus = recipeDetails.reduce((n, r) => n + r.tripleBonus, 0);
  const unusedPenalty = player.inventory.reduce((n, i) => n + i.value, 0);
  return { ingredientPoints, completionBonus, setsBonus, unusedPenalty,
    total: ingredientPoints + completionBonus + setsBonus - unusedPenalty,
    recipeDetails, unused: player.inventory.map(i => ({ ...i })) };
}

// 10 namirnica -> 6 otkrivenih + 4 skrivene (2 najvrijednije + 2 najmanje vrijedne).
// Pri izjednačenju vrijednosti, redoslijed odlučuje slučajnost (shuffle prije stabilnog sortiranja).
function splitMarket(items, shuffle) {
  const sorted = shuffle(items).sort((a, b) => a.value - b.value);
  const low = sorted.slice(0, 2), high = sorted.slice(-2);
  const visible = sorted.slice(2, -2);
  return { visible, hidden: [...low, ...high] };
}

module.exports = { recipeComplete, scoreRecipe, scorePlayer, splitMarket };
