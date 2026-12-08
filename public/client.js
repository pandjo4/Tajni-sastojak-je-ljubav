const socket = io();
const $ = id => document.getElementById(id);
const screens = ["home-screen","lobby-screen","game-screen","results-screen"];
const META = {
  carrot:["🥕","Mrkva","#ff8a3d"], bread:["🥖","Hljeb","#e6b160"], cheese:["🧀","Sir","#f2c94c"],
  meat:["🥩","Meso","#e0575b"], fish:["🐟","Riba","#5bb5d6"], mushroom:["🍄","Gljive","#b79a7e"]
};
const PCOL = ["#ffb347","#5ec8ff","#ff86bd"];
const meta = t => META[t] || ["🍽️", t, "#aaa"];
const esc = v => String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const saved = { get: () => { try { return JSON.parse(localStorage.getItem("chefsMarketSession") || "null"); } catch { return null; } },
  set: v => localStorage.setItem("chefsMarketSession", JSON.stringify(v)), clear: () => localStorage.removeItem("chefsMarketSession") };
let state = null, clockOffset = 0, selected = null, toastTimer = null;
let seenPick = null, marketKey = null, prevPlaced = new Set(), prevComplete = null, firstState = true, confettiDone = false;

// lampioni
(function(){ const l = document.querySelector(".lights"); l.style.setProperty("--n", Math.ceil(innerWidth/58)); })();

function showScreen(id){ screens.forEach(s => $(s).classList.toggle("hidden", s !== id)); window.scrollTo(0,0); }
function toast(msg, err){ const el = $("toast"); el.textContent = msg; el.classList.toggle("error", !!err); el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800); }
const playerName = () => $("player-name").value.trim() || localStorage.getItem("chefsMarketName") || "Chef";

// --- početna
$("player-name").value = localStorage.getItem("chefsMarketName") || "";
$("player-name").addEventListener("input", e => localStorage.setItem("chefsMarketName", e.target.value.trim()));
$("create-btn").onclick = () => socket.emit("createRoom", { name: playerName() });
$("join-toggle").onclick = () => { $("join-form").classList.toggle("hidden"); $("room-code-input").focus(); };
$("join-btn").onclick = joinRoom;
$("room-code-input").addEventListener("keydown", e => { if (e.key === "Enter") joinRoom(); });
$("room-code-input").addEventListener("input", e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
function joinRoom(){
  const code = $("room-code-input").value.trim().toUpperCase();
  if (code.length !== 6) return toast("Kod sobe ima šest znakova.", true);
  const s = saved.get();
  socket.emit("joinRoom", { code, name: playerName(), token: s && s.code === code ? s.token : undefined });
}
$("copy-code").onclick = async () => { try { await navigator.clipboard.writeText(state.code); toast("Kod sobe je kopiran."); } catch { toast("Kod sobe: " + state.code); } };
$("ready-btn").onclick = () => { const me = state && state.players.find(p => p.isYou); if (me) socket.emit("ready", { ready: !me.ready }); };
$("start-btn").onclick = () => socket.emit("startGame");
$("lock-btn").onclick = () => { const me = state.players.find(p => p.isYou); socket.emit("lockIn", { locked: !me.locked }); };
$("back-home").onclick = () => { socket.emit("leaveRoom"); saved.clear(); location.reload(); };
const openRules = () => $("rules-modal").classList.remove("hidden"), closeRules = () => $("rules-modal").classList.add("hidden");
$("rules-open").onclick = openRules; $("rules-close").onclick = closeRules; $("rules-got-it").onclick = closeRules;
document.querySelector(".modal-backdrop").onclick = closeRules;
$("reveal").onclick = () => $("reveal").classList.add("hidden");

// --- veza / reconnect
socket.on("connect", () => {
  $("conn").classList.add("hidden");
  const s = saved.get(); if (s && s.code && s.token) socket.emit("resume", s);
});
socket.on("disconnect", () => $("conn").classList.remove("hidden"));
socket.io.on("reconnect_attempt", () => $("conn").classList.remove("hidden"));
socket.on("resumeFailed", () => { saved.clear(); state = null; showScreen("home-screen"); toast("Prethodna soba više ne postoji.", true); });
socket.on("joined", d => { saved.set({ code: d.code, token: d.token, playerId: d.playerId }); });
socket.on("notice", d => toast(d.message, true));
socket.on("state", next => {
  clockOffset = Date.now() - next.serverNow;
  const prev = state; state = next;
  if (next.round !== (prev && prev.round)) { selected = null; }
  if (next.phase === "lobby") { showScreen("lobby-screen"); renderLobby(); }
  else if (next.phase === "finished") { if (!prev || prev.phase !== "finished") showScreen("results-screen"); renderResults(); }
  else { if (!prev || prev.phase === "lobby" || prev.phase === "finished") showScreen("game-screen"); renderGame(prev); }
  firstState = false;
});

// --- lobi
function renderLobby(){
  $("lobby-code").textContent = state.code;
  const me = state.players.find(p => p.isYou);
  $("player-list").innerHTML = state.players.map((p, i) => `
    <div class="player-row"><div class="avatar" style="--k:${PCOL[i]}">${esc(p.name[0].toUpperCase())}</div>
    <div class="player-info"><strong>${esc(p.name)}${p.isYou ? " (ti)" : ""}${p.isHost ? '<span class="host-tag">host</span>' : ""}</strong><small>${p.connected ? "Povezan" : "Veza prekinuta"}</small></div>
    <span class="status ${p.ready || p.isHost ? "ok" : ""}">${p.ready || p.isHost ? "Spreman" : "Čeka"}</span></div>`).join("");
  $("ready-btn").classList.toggle("hidden", !me || me.isHost);
  $("ready-btn").classList.toggle("on", !!(me && me.ready));
  $("ready-btn").textContent = me && me.ready ? "Spreman sam" : "Označi da sam spreman";
  const everyoneReady = state.players.every(p => p.ready || p.isHost), allOn = state.players.every(p => p.connected);
  const canStart = me && me.isHost && state.players.length >= 2;
  $("start-btn").classList.toggle("hidden", !canStart);
  $("start-btn").disabled = !(everyoneReady && allOn);
  $("lobby-hint").textContent = state.players.length < 2 ? "Čekamo još jednog kuhara. Pošalji mu kod sobe."
    : !allOn ? "Neko je izgubio vezu. Čekamo ga nekoliko sekundi."
    : !everyoneReady ? "Čekamo da svi označe da su spremni."
    : me && me.isHost ? "Sve je spremno. Otvori pijacu." : "Čekamo hosta da otvori pijacu.";
}

// --- igra
const tileHTML = (item, extra = "") => { const [em, nm, c] = meta(item.type);
  return `<div class="tile" style="--c:${c}"><span class="em">${em}</span><span class="nm">${nm}</span></div><span class="coin ${item.value >= 8 ? "hi" : item.value <= 3 ? "lo" : ""}">${item.value}</span>${extra}`; };
const tokHTML = (item, from, cls = "") => { const [em, nm, c] = meta(item.type);
  return `<button class="tok ${cls}" style="--c:${c}" draggable="true" data-item="${item.id}" data-from="${from === null ? "" : from}" title="${nm} (${item.value})" aria-label="${nm} ${item.value} bodova">${em}<b>${item.value}</b></button>`; };
// namirnice stižu sortirane sa servera; ovdje ih samo grupišemo po vrsti da se vizualno drže zajedno
const groupHTML = (items, from, clsFn) => { const out = []; let last = null;
  items.forEach(i => { if (!last || last.type !== i.type) { last = { type: i.type, html: "" }; out.push(last); }
    last.html += tokHTML(i, from, clsFn(i)); });
  return out.map(g => `<div class="grp" style="--c:${meta(g.type)[2]}">${g.html}</div>`).join(""); };
const need = (t, met) => `<span class="need ${met ? "met" : ""}">${meta(t)[0]} ${meta(t)[1]}</span>`;

function renderGame(prev){
  const me = state.players.find(p => p.isYou), draft = state.phase === "draft";
  $("game-room-code").textContent = state.code;
  $("round-track").innerHTML = Array.from({ length: 6 }, (_, i) => `<div class="round-step ${i + 1 < state.round ? "done" : i + 1 === state.round ? "active" : ""}">${i + 1 < state.round ? "✓" : i + 1}</div>`).join("");
  $("draft-area").classList.toggle("hidden", !draft);
  $("placement-area").classList.toggle("hidden", draft);
  const picker = state.players.find(p => p.id === state.currentPickerId), myTurn = draft && picker && picker.id === me.id;
  $("phase-title").textContent = draft ? `Runda ${state.round}: pijaca je otvorena` : `Runda ${state.round}: složi meni`;
  $("phase-subtitle").textContent = draft ? "Otkrivene namirnice znaš. U gajbama je rizik: dvije najvrjednije ili dvije najjeftinije." : "Raspoređuj koliko hoćeš. Kad si gotov, pritisni „Gotov sam“.";
  const badge = $("turn-badge");
  badge.className = "turn-badge" + (myTurn ? " you" : "");
  badge.textContent = draft ? (myTurn ? "Tvoj red: biraj!" : `Na redu: ${picker ? picker.name : "…"}`) : (me.locked ? "Čekaš ostale" : "Raspoređuješ");
  $("clock").classList.toggle("hidden", draft);
  if (draft) renderDraft(me, picker, myTurn); else renderPlacement(me);
  renderChefs(me);
  renderMiniRecipes(me); renderOpponents();
  maybeReveal();
}

function renderDraft(me, picker, myTurn){
  const key = state.round; const entering = key !== marketKey; marketKey = key;
  const grid = $("market-grid"); grid.classList.toggle("enter", entering);
  grid.innerHTML = state.market.map((m, i) => {
    const can = myTurn ? "pickable" : "";
    if (m.hidden) return `<button class="slot mystery ${can}" style="--i:${i}" data-pick="${m.id}" ${myTurn ? "" : "disabled"} aria-label="Tajna gajba"><div class="crate"><span>?</span></div><span class="tag">tajna gajba</span></button>`;
    return `<button class="slot ${can}" style="--i:${i}" data-pick="${m.id}" ${myTurn ? "" : "disabled"} aria-label="${meta(m.type)[1]} ${m.value} bodova">${tileHTML(m)}</button>`;
  }).join("");
  grid.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => { socket.emit("pickIngredient", { itemId: b.dataset.pick }); });
  const h = state.hint;
  if (h) {
    const hiddenLeft = state.market.filter(m => m.hidden).length;
    $("risk-scale").innerHTML = `<div class="risk-title">${hiddenLeft ? `U gajbama: dvije vrijede ${h.highAtLeast} ili više, a dvije ${h.lowAtMost} ili manje.` : "Sve gajbe su otvorene."}</div>
      <div class="risk-bar">${Array.from({ length: 10 }, (_, i) => { const v = i + 1; const c = v <= h.lowAtMost ? "lo" : v >= h.highAtLeast ? "hi" : "vis"; return `<i class="${c}"><span>${v}</span></i>`; }).join("")}</div>
      <div class="risk-legend"><em style="--k:#7b79b0">Jeftina gajba</em><em style="--k:#3be0a8">Otkriveno</em><em style="--k:#ffb347">Vrijedna gajba</em></div>`;
  }
  const order = state.draftOrder || [];
  $("draft-queue").innerHTML = order.map((idx, i) => `<span class="q ${i < state.picksMade ? "done" : i === state.picksMade ? "cur" : ""}" style="--k:${PCOL[idx]}" title="${esc(state.players[idx].name)}">${i < state.picksMade ? "" : esc(state.players[idx].name[0].toUpperCase())}</span>`).join("");
  $("taken-list").innerHTML = state.taken.length ? state.taken.map(t => { const pi = state.players.findIndex(p => p.id === t.playerId);
    return `<span class="chip ${t.wasHidden ? "crate-open" : ""}" style="--k:${PCOL[pi]}" title="${esc(t.playerName)}">${t.wasHidden ? "📦" : ""}${meta(t.item.type)[0]} ${t.item.value}</span>`; }).join("") : '<span class="muted">Još nema izbora.</span>';
}

function renderChefs(me){
  const list = me.chefs || [];
  $("chefs-bar").classList.toggle("hidden", !list.length);
  $("chefs-bar").innerHTML = list.map(ch => `<div class="chef"><div class="chef-em">${ch.emoji}</div><div class="chef-txt"><strong>${esc(ch.name)}</strong><small>${esc(ch.desc)}</small></div><div class="chef-pts ${ch.points ? "" : "zero"}">${ch.points === null || ch.points === undefined ? "?" : "+" + ch.points}</div></div>`).join("");
}

function renderMiniRecipes(me){
  $("my-recipes-mini").innerHTML = me.recipes.map(r => { const have = new Set(r.items.map(i => i.type));
    const inv = new Set(me.inventory.map(i => i.type));
    return `<div class="mini-recipe"><strong>${r.emoji} ${esc(r.name)}</strong>${r.ingredients.map(t => need(t, have.has(t) || inv.has(t))).join("")}</div>`; }).join("");
}

function renderOpponents(){
  const opps = state.players.filter(p => !p.isYou);
  $("opponents").innerHTML = opps.map(p => { const idx = state.players.indexOf(p);
    const st = p.abandoned ? ["Odustao", "bad"] : !p.connected ? ["Offline", "bad"] : state.phase === "placement" && p.locked ? ["Gotov", "ok"] : ["", ""];
    return `<div class="opp"><div class="opp-head"><div class="avatar" style="--k:${PCOL[idx]}">${esc(p.name[0].toUpperCase())}</div><strong>${esc(p.name)}${p.isHost ? " (host)" : ""}</strong>${st[0] ? `<span class="status ${st[1]}">${st[0]}</span>` : ""}</div>
      <div class="opp-inv">U inventaru: ${p.inventoryCount}</div>
      ${p.recipes.map(r => `<div class="mini-recipe"><strong>${r.emoji} ${esc(r.name)}${r.complete ? " ✓" : ""}</strong>${r.ingredients.map(t => need(t, r.filled.includes(t))).join("")}</div>`).join("")}</div>`; }).join("");
}

function renderPlacement(me){
  const placedNow = new Set(); me.recipes.forEach(r => r.items.forEach(i => placedNow.add(i.id)));
  const doneNow = new Set(me.recipes.filter(r => r.ingredients.every(t => r.items.some(i => i.type === t))).map(r => r.id));
  const justDone = prevComplete ? [...doneNow].filter(id => !prevComplete.has(id)) : [];
  const selItem = selected && (me.inventory.concat(...me.recipes.map(r => r.items)).find(i => i.id === selected.itemId));
  if (selected && !selItem) selected = null;
  $("inventory-count").textContent = me.inventory.length;
  $("inventory-list").innerHTML = me.inventory.length ? groupHTML(me.inventory, null, i => selected && selected.itemId === i.id ? "selected" : "") : '<span class="empty">Inventar je prazan. Odlično!</span>';
  $("recipe-grid").innerHTML = me.recipes.map(r => {
    const complete = doneNow.has(r.id), counts = {}; r.items.forEach(x => counts[x.type] = (counts[x.type] || 0) + 1);
    const triples = Object.values(counts).filter(n => n >= 3).length;
    const accepts = selItem && r.ingredients.includes(selItem.type);
    const sum = r.items.reduce((n, x) => n + x.value, 0);
    return `<article class="recipe ${complete ? "complete" : ""} ${justDone.includes(r.id) ? "just-done" : ""} ${selItem ? (accepts ? "target" : "blocked") : ""}" data-recipe="${r.id}">
      <div class="stamp">Gotovo!</div>
      <div class="recipe-head"><div class="recipe-emoji">${r.emoji}</div><div><strong>${esc(r.name)}</strong><small>${sum} bodova u receptu</small></div></div>
      <div>${r.ingredients.map(t => need(t, r.items.some(x => x.type === t))).join("")}</div>
      <div class="drop">${groupHTML(r.items, r.id, i => !prevPlaced.has(i.id) ? "pop" : (selected && selected.itemId === i.id ? "selected" : "")) || '<span class="empty">Spusti namirnicu ovdje</span>'}</div>
      <div class="bonus">${complete ? `+${r.ingredients.length >= 4 ? 20 : 15} za završen recept` : ""}${triples ? ` +${triples * 15} za trojke` : ""}</div></article>`; }).join("");
  prevPlaced = placedNow; prevComplete = doneNow;
  justDone.forEach(id => { const el = document.querySelector(`[data-recipe="${id}"]`); if (el) { const b = el.getBoundingClientRect(); burst(b.left + b.width * .85, b.top + 30, 36); } });
  const lock = $("lock-btn"); lock.textContent = me.locked ? "Čekam ostale (dodirni za izmjenu)" : "Gotov sam"; lock.classList.toggle("on", me.locked);
  wirePlacement();
}
function wirePlacement(){
  document.querySelectorAll(".tok").forEach(t => {
    t.onclick = () => { const from = t.dataset.from;
      if (from !== "") { socket.emit("moveIngredient", { itemId: t.dataset.item, fromRecipeId: Number(from), toRecipeId: null }); selected = null; }
      else { selected = selected && selected.itemId === t.dataset.item ? null : { itemId: t.dataset.item, from: null }; renderPlacement(state.players.find(p => p.isYou)); } };
    t.ondragstart = e => { e.dataTransfer.setData("text/plain", JSON.stringify({ itemId: t.dataset.item, from: t.dataset.from })); e.dataTransfer.effectAllowed = "move"; };
  });
  document.querySelectorAll(".recipe").forEach(card => {
    card.onclick = e => { if (e.target.closest(".tok") || !selected) return; socket.emit("moveIngredient", { itemId: selected.itemId, fromRecipeId: selected.from, toRecipeId: Number(card.dataset.recipe) }); selected = null; };
    card.ondragover = e => { e.preventDefault(); card.classList.add("drag-over"); };
    card.ondragleave = () => card.classList.remove("drag-over");
    card.ondrop = e => { e.preventDefault(); card.classList.remove("drag-over"); const d = safeParse(e.dataTransfer.getData("text/plain")); if (d) socket.emit("moveIngredient", { itemId: d.itemId, fromRecipeId: d.from === "" ? null : Number(d.from), toRecipeId: Number(card.dataset.recipe) }); };
  });
  const inv = $("inventory-panel");
  inv.ondragover = e => { e.preventDefault(); inv.classList.add("drag-over"); }; inv.ondragleave = () => inv.classList.remove("drag-over");
  inv.ondrop = e => { e.preventDefault(); inv.classList.remove("drag-over"); const d = safeParse(e.dataTransfer.getData("text/plain")); if (d && d.from !== "") socket.emit("moveIngredient", { itemId: d.itemId, fromRecipeId: Number(d.from), toRecipeId: null }); };
}
const safeParse = s => { try { return JSON.parse(s); } catch { return null; } };

// --- tajna gajba: otkrivanje
function maybeReveal(){
  const lp = state.lastPick; if (!lp) { return; }
  const k = lp.round + ":" + lp.seq;
  if (seenPick === k) return;
  const init = seenPick === null && firstState; seenPick = k;
  if (!lp.wasHidden || init) return;
  const [em, nm, c] = meta(lp.item.type), who = state.players.find(p => p.id === lp.playerId);
  const front = $("reveal-front"); front.style.setProperty("--c", c);
  front.innerHTML = `<span class="em">${em}</span><span class="big">${lp.item.value}</span>`;
  const verdict = lp.item.value >= 8 ? "Jackpot!" : lp.item.value <= 3 ? "Eh, jeftina gajba." : "Solidan ulov.";
  $("reveal-text").innerHTML = `${esc(who ? who.name : "Kuhar")} otvara gajbu<small>${nm}, ${lp.item.value} bodova. ${verdict}</small>`;
  const r = $("reveal"); r.classList.remove("hidden");
  const clone = r.querySelector(".reveal-inner"); clone.style.animation = "none"; void clone.offsetWidth; clone.style.animation = "";
  if (lp.item.value >= 8) setTimeout(() => burst(innerWidth / 2, innerHeight / 2, 60), 900);
  clearTimeout(maybeReveal.t); maybeReveal.t = setTimeout(() => r.classList.add("hidden"), 2600);
}

// --- tajmer (sinhroniziran sa serverskim satom, otporan na reconnect)
setInterval(() => {
  if (!state || state.phase !== "placement" || !state.deadlineAt) return;
  const ms = Math.max(0, state.deadlineAt + clockOffset - Date.now()), s = Math.ceil(ms / 1000);
  $("clock-num").textContent = s; $("clock").classList.toggle("low", s <= 8);
  $("clock-ring").style.strokeDashoffset = String(119.4 * (1 - ms / 30000));
}, 200);

// --- rezultati
function renderResults(){
  const res = state.results || []; const w = res[0]; if (!w) return;
  $("winner-card").innerHTML = `<div class="crown">👑</div><small>${w.tied ? "Neriješeno, odlučuje prioritet" : "Najbolji kuhar večeri"}</small><h3>${esc(w.name)}</h3><strong>${w.total} bodova</strong>`;
  $("leaderboard").innerHTML = res.map((p, i) => `<div class="leader" style="animation-delay:${i * 120}ms"><div class="leader-top">
    <div class="rank">${i + 1}</div><div class="leader-name">${esc(p.name)}${p.abandoned ? " (odustao)" : ""}<small>${p.recipeDetails.filter(r => r.complete).length} od 3 recepta završena</small></div>
    <div class="stat"><small>Namirnice</small>${p.ingredientPoints}</div><div class="stat"><small>Bonusi</small>+${p.completionBonus + p.setsBonus}</div><div class="stat"><small>Kuhari</small>+${p.chefBonus || 0}</div><div class="stat"><small>Inventar</small>−${p.unusedPenalty}</div><div class="stat total"><small>Ukupno</small>${p.total}</div></div>
    <details><summary>Obračun po receptima</summary><div class="breakdown">
      ${p.recipeDetails.map(r => `<div class="brow"><b>${r.emoji} ${esc(r.name)}</b><span class="pts">${r.items.map(x => meta(x.type)[0] + x.value).join(" ") || "prazno"}<br>${r.ingredientPoints} + ${r.completionBonus} završetak + ${r.tripleBonus} trojke</span></div>`).join("")}
      ${(p.chefDetails || []).map(ch => `<div class="brow"><b>${ch.emoji} ${esc(ch.name)}</b><span class="pts">${esc(ch.desc)}<br>+${ch.points}</span></div>`).join("")}
      <div class="brow"><b>Neraspoređeno</b><span class="pts">${p.unused.map(x => meta(x.type)[0] + x.value).join(" ") || "ništa"}<br>−${p.unusedPenalty}</span></div></div></details></div>`).join("");
  if (!confettiDone) { confettiDone = true; setTimeout(() => { for (let k = 0; k < 4; k++) setTimeout(() => burst(innerWidth * (.2 + .2 * k), innerHeight * .3, 50), k * 260); }, 350); }
}

// --- konfeti
const cv = $("confetti"), cx = cv.getContext("2d"); let parts = [], raf = null;
function fit(){ cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; cx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); }
addEventListener("resize", fit); fit();
function burst(x, y, n){
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cols = ["#ffb347", "#ff5a4d", "#3be0a8", "#5ec8ff", "#fff3dc", "#ff86bd"];
  for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 7;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, s: 5 + Math.random() * 6, c: cols[i % cols.length], r: Math.random() * 6, vr: (Math.random() - .5) * .4, life: 90 + Math.random() * 40 }); }
  if (!raf) raf = requestAnimationFrame(tick);
}
function tick(){
  cx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter(p => p.life-- > 0);
  parts.forEach(p => { p.vy += .22; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.globalAlpha = Math.min(1, p.life / 30); cx.fillStyle = p.c; cx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .6); cx.restore(); });
  raf = parts.length ? requestAnimationFrame(tick) : null;
}
