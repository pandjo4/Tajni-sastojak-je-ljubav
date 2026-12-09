const socket = io();
const $ = id => document.getElementById(id);
const screens = ["home-screen","lobby-screen","game-screen","results-screen"];
const META = {
  carrot:["🥕","Mrkva","#ff8a3d"], bread:["🥖","Hljeb","#e6b160"], cheese:["🧀","Sir","#f2c94c"],
  meat:["🥩","Meso","#e0575b"], fish:["🐟","Riba","#5bb5d6"], mushroom:["🍄","Gljive","#b79a7e"]
};
const PCOL = ["#ffb347","#5ec8ff","#ff86bd"];
const DUEL_FIRST = 4, DUEL_LAST = 6;
const isDuel = r => r >= DUEL_FIRST && r <= DUEL_LAST;
const meta = t => META[t] || ["🍽️", t, "#aaa"];
const esc = v => String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

// --- slike (assets/ingredients/<vrsta>.png i assets/chefs/<id>.png); emoji je rezerva ako slika ne stigne
const IMG = t => `assets/ingredients/${t}.png`;
const CHEF_IMG = id => `assets/chefs/${id}.png`;
const pic = (t, cls = "") => `<img class="ing ${cls}" src="${IMG(t)}" alt="" draggable="false" decoding="async" onerror="this.replaceWith(document.createTextNode('${meta(t)[0]}'))">`;
const chefPic = (c, cls = "") => `<img class="${cls}" src="${CHEF_IMG(c.id)}" alt="" draggable="false" decoding="async" onerror="this.replaceWith(document.createTextNode('${esc(c.emoji || "👨‍🍳")}'))">`;
const star = (on, cls = "") => `<svg class="mstar ${on ? "on" : ""} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#mstar"/></svg>`;
const stars3 = n => [0, 1, 2].map(k => star(k < n)).join("");
Object.keys(META).forEach(t => { new Image().src = IMG(t); }); // da slike ne "iskoče" kad se tržnica otvori

const saved = { get: () => { try { return JSON.parse(localStorage.getItem("tajniReceptSession") || "null"); } catch { return null; } },
  set: v => { try { localStorage.setItem("tajniReceptSession", JSON.stringify(v)); } catch {} }, clear: () => { try { localStorage.removeItem("tajniReceptSession"); } catch {} } };
let state = null, clockOffset = 0, selected = null, toastTimer = null, skipArmed = false, skipTimer = null;
let seenPick = null, seenDuel = null, marketKey = null, prevPlaced = new Set(), prevComplete = null, firstState = true, confettiDone = false;
let chefHTML = "", chefPop = "", chefPts = {}, chefSeenAt = 0;
let pendingMoves = 0, pendingSince = 0, slotOrder = [], prevMarketIds = new Set();

// lampioni
(function(){ const l = document.querySelector(".lights"); l.style.setProperty("--n", Math.ceil(innerWidth/58)); })();

const myPlayer = () => state && state.players.find(p => p.isYou);
function showScreen(id){ screens.forEach(s => $(s).classList.toggle("hidden", s !== id)); window.scrollTo(0,0); }
const resync = () => { const s = saved.get(); if (s && s.code && s.token) socket.emit("resume", s); };
function toast(msg, err){ const el = $("toast"); el.textContent = msg; el.classList.toggle("error", !!err); el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800); }
const playerName = () => $("player-name").value.trim() || localStorage.getItem("tajniReceptName") || "Kuhar";

// --- početna
$("player-name").value = localStorage.getItem("tajniReceptName") || "";
$("player-name").addEventListener("input", e => localStorage.setItem("tajniReceptName", e.target.value.trim()));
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
$("ready-btn").onclick = () => { const me = myPlayer(); if (me) socket.emit("ready", { ready: !me.ready }); };
$("start-btn").onclick = () => socket.emit("startGame");
$("lock-btn").onclick = () => {
  const me = myPlayer();
  // ako možeš u dvoboj, a nisi ništa odabrao, traži potvrdu (drugi dodir) da slučajno ne preskočiš
  if (!me.locked && state.phase === "placement" && isDuel(state.round) && !me.duelStaged && me.inventory.length && !skipArmed) {
    skipArmed = true; clearTimeout(skipTimer);
    skipTimer = setTimeout(() => { skipArmed = false; if (state && state.phase === "placement") renderPlacement(myPlayer()); }, 3500);
    return renderPlacement(me);
  }
  skipArmed = false; clearTimeout(skipTimer);
  socket.emit("lockIn", { locked: !me.locked });
};
// Izlazak iz sobe: server briše igrača iz lobija (ili ga u toku partije označi kao napustio), pa se vraćamo na početni ekran.
// Čekamo potvrdu servera (ack) da se poruka ne izgubi pri osvježavanju; ako veze nema, osvježava se nakon 1,2 s.
function leaveRoom(confirmMsg){
  if (confirmMsg && !confirm(confirmMsg)) return;
  let done = false;
  const finish = () => { if (done) return; done = true; saved.clear(); location.reload(); };
  try { socket.emit("leaveRoom", {}, finish); } catch { finish(); }
  setTimeout(finish, 1200);
}
$("back-home").onclick = () => leaveRoom();
$("leave-lobby").onclick = () => leaveRoom();
$("leave-game").onclick = () => leaveRoom("Sigurno želiš napustiti partiju? Ne možeš se vratiti u nju, a ostali igrači nastavljaju bez tebe.");
const openRules = () => $("rules-modal").classList.remove("hidden"), closeRules = () => $("rules-modal").classList.add("hidden");
$("rules-open").onclick = openRules; $("rules-close").onclick = closeRules; $("rules-got-it").onclick = closeRules;
document.querySelector(".modal-backdrop").onclick = closeRules;
$("reveal").onclick = () => $("reveal").classList.add("hidden");
$("duel-reveal").onclick = () => $("duel-reveal").classList.add("hidden");

// --- veza / reconnect
socket.on("connect", () => {
  $("conn").classList.add("hidden");
  const s = saved.get(); if (s && s.code && s.token) socket.emit("resume", s);
});
socket.on("disconnect", () => { pendingMoves = 0; $("conn").classList.remove("hidden"); });
socket.io.on("reconnect_attempt", () => $("conn").classList.remove("hidden"));
socket.on("resumeFailed", () => { saved.clear(); state = null; showScreen("home-screen"); toast("Prethodna soba više ne postoji.", true); });
socket.on("joined", d => { saved.set({ code: d.code, token: d.token, playerId: d.playerId }); });
socket.on("notice", d => {
  toast(d.message, d.type !== "info");
  const g = $("market-grid"); if (g) { g.classList.remove("busy"); g.querySelectorAll(".taking").forEach(e => e.classList.remove("taking")); }
  if (d.type === "info") return;
  pendingMoves = 0;
  if (state && (state.phase === "placement" || state.phase === "draft")) resync();
});
socket.on("state", next => {
  clockOffset = Date.now() - next.serverNow;
  const prev = state; state = next;
  if (next.round !== (prev && prev.round)) { selected = null; skipArmed = false; }
  // dok su potezi u letu, ekran već pokazuje novi raspored; nema vraćanja unazad i ponovnog iscrtavanja
  if (pendingMoves > 0 && Date.now() - pendingSince < 2500 && prev && prev.phase === "placement" && next.phase === "placement" && prev.round === next.round) return;
  if (prev && prev.phase !== next.phase && prev.phase !== "lobby" && (next.phase === "placement" || next.phase === "draft")) window.scrollTo({ top: 0, behavior: "smooth" });
  if (next.phase === "lobby") { showScreen("lobby-screen"); renderLobby(); }
  else if (next.phase === "finished") { if (!prev || prev.phase !== "finished") showScreen("results-screen"); renderResults(); }
  else { if (!prev || prev.phase === "lobby" || prev.phase === "finished") { showScreen("game-screen"); chefSeenAt = Date.now(); } renderGame(prev); }
  firstState = false;
});

// --- lobi
function renderLobby(){
  $("lobby-code").textContent = state.code;
  const me = myPlayer();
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
const tileHTML = item => { const [, nm, c] = meta(item.type);
  return `<div class="tile" style="--c:${c}"><div class="tile-art">${pic(item.type)}</div><span class="nm">${nm}</span></div><span class="coin ${item.value >= 8 ? "hi" : item.value <= 3 ? "lo" : ""}">${item.value}</span>`; };
const tokHTML = (item, from, cls = "") => { const [, nm, c] = meta(item.type), fixed = cls.includes("tok-locked");
  return `<button class="tok ${cls}" style="--c:${c}" ${fixed ? "disabled" : 'draggable="true"'} data-item="${item.id}" data-from="${from === null ? "" : from}" title="${nm} (${item.value})" aria-label="${nm} ${item.value} bodova">${pic(item.type)}<b>${item.value}</b></button>`; };
// namirnice stižu sortirane sa servera; ovdje ih samo grupišemo po vrsti da se vizualno drže zajedno
const groupHTML = (items, from, clsFn) => { const out = []; let last = null;
  items.forEach(i => { if (!last || last.type !== i.type) { last = { type: i.type, html: "" }; out.push(last); }
    last.html += tokHTML(i, from, clsFn(i)); });
  return out.map(g => `<div class="grp" style="--c:${meta(g.type)[2]}">${g.html}</div>`).join(""); };
const need = (t, met) => `<span class="need ${met ? "met" : ""}">${pic(t, "mini")} ${meta(t)[1]}</span>`;

function renderGame(prev){
  const me = myPlayer(), draft = state.phase === "draft", reveal = state.phase === "duelReveal";
  $("game-room-code").textContent = state.code;
  $("round-track").innerHTML = Array.from({ length: 6 }, (_, i) => { const r = i + 1;
    return `<div class="round-step ${isDuel(r) ? "has-duel" : ""} ${r < state.round ? "done" : r === state.round ? "active" : ""}" title="${isDuel(r) ? "Runda " + r + ": Michelinov dvoboj" : "Runda " + r}">${r < state.round ? "✓" : r}</div>`; }).join("");
  $("draft-area").classList.toggle("hidden", !draft);
  $("placement-area").classList.toggle("hidden", draft);
  $("placement-area").classList.toggle("frozen", reveal);
  const picker = state.players.find(p => p.id === state.currentPickerId), myTurn = draft && picker && picker.id === me.id;
  const duelOn = isDuel(state.round);
  $("phase-title").textContent = draft ? `Runda ${state.round}: pijaca je otvorena`
    : reveal ? `Runda ${state.round}: Michelinov dvoboj` : `Runda ${state.round}: složi meni${duelOn ? " i izaberi borca" : ""}`;
  $("phase-subtitle").textContent = draft
    ? (duelOn ? "Otkrivene namirnice znaš, u gajbama je rizik. Sačuvaj jaku namirnicu za dvoboj." : "Otkrivene namirnice znaš. U gajbama je rizik: dvije najvrjednije ili dvije najjeftinije.")
    : reveal ? "Sve namirnice se otkrivaju istovremeno." : "Raspoređuj koliko hoćeš. Kad si gotov, pritisni „Gotov sam“.";
  const badge = $("turn-badge");
  badge.className = "turn-badge" + (myTurn ? " you" : "");
  badge.textContent = draft ? (myTurn ? "Tvoj red: biraj!" : `Na redu: ${picker ? picker.name : "…"}`) : reveal ? "Otkrivanje dvoboja" : (me.locked ? "Čekaš ostale" : "Raspoređuješ");
  $("clock").classList.toggle("hidden", !(state.phase === "placement" || (draft && state.pickDeadlineAt)));
  if (draft) renderDraft(me, picker, myTurn); else renderPlacement(me);
  renderMichelin();
  renderChefs(me);
  renderMiniRecipes(me); renderOpponents();
  maybeReveal(); maybeDuelReveal();
}

function renderDraft(me, picker, myTurn){
  const key = state.round; const entering = key !== marketKey; marketKey = key;
  const grid = $("market-grid"); grid.classList.toggle("enter", entering); grid.classList.remove("busy");
  // mjesta ostaju gdje jesu: uzeta namirnica ostavlja prazno mjesto, pa se ništa ne pomjera
  if (entering) { slotOrder = state.market.map(m => m.id); prevMarketIds = new Set(slotOrder); }
  state.market.forEach(m => { if (!slotOrder.includes(m.id)) slotOrder.push(m.id); });
  const byId = new Map(state.market.map(m => [m.id, m]));
  const nowIds = new Set(state.market.map(m => m.id));
  grid.innerHTML = slotOrder.map((id, i) => {
    const m = byId.get(id);
    if (!m) return `<div class="slot gone ${prevMarketIds.has(id) ? "fresh" : ""}" style="--i:${i}" aria-hidden="true"></div>`;
    const can = myTurn ? "pickable" : "";
    if (m.hidden) return `<button class="slot mystery ${can}" style="--i:${i}" data-pick="${m.id}" ${myTurn ? "" : "disabled"} aria-label="Tajna gajba"><div class="crate"><span>?</span></div><span class="tag">tajna gajba</span></button>`;
    return `<button class="slot ${can}" style="--i:${i}" data-pick="${m.id}" ${myTurn ? "" : "disabled"} aria-label="${meta(m.type)[1]} ${m.value} bodova">${tileHTML(m)}</button>`;
  }).join("");
  prevMarketIds = nowIds;
  grid.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => {
    if (grid.classList.contains("busy")) return;       // zaštita od dvostrukog dodira
    grid.classList.add("busy"); b.classList.add("taking"); // odmah pokaži da je izbor primljen
    socket.emit("pickIngredient", { itemId: b.dataset.pick });
  });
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
    return `<span class="chip ${t.wasHidden ? "crate-open" : ""}" style="--k:${PCOL[pi]}" title="${esc(t.playerName)}">${t.wasHidden ? "📦" : ""}${pic(t.item.type, "mini")} ${t.item.value}</span>`; }).join("") : '<span class="muted">Još nema izbora.</span>';
}

// --- Michelin traka: zvjezdice svih igrača i ko je zaključao izbor
function renderMichelin(){
  const r = state.round, started = isDuel(r), placing = state.phase === "placement";
  $("michelin-bar").innerHTML = `<div class="mich-label">${star(true, "lg")}<div><b>Michelin</b><small>${started ? `dvoboj ${r - DUEL_FIRST + 1} od 3` : `počinje u ${DUEL_FIRST}. rundi`}</small></div></div>` +
    state.players.map((p, i) => { const st = started && placing && !p.abandoned ? (p.duelLocked ? '<span class="mich-st ok">zaključao</span>' : '<span class="mich-st">bira…</span>') : "";
      return `<div class="mich-p ${p.isYou ? "you" : ""}" style="--k:${PCOL[i]}"><span class="dot"></span><span class="mich-name">${esc(p.name)}${p.isYou ? " (ti)" : ""}</span><span class="mich-stars">${stars3(p.stars)}</span>${st}</div>`; }).join("");
}

// --- tajni kuhari: sličice u gornjoj traci (ne zauzimaju mjesto), detalji na dodir
const fmtPts = p => p === null || p === undefined ? "?" : "+" + p;
function renderChefs(me){
  const list = me.chefs || [], box = $("chef-stickers");
  box.classList.toggle("hidden", !list.length);
  const fresh = Date.now() - chefSeenAt < 7000;
  const html = list.map((ch, i) => { const up = chefPts[ch.id] !== undefined && ch.points > chefPts[ch.id]; chefPts[ch.id] = ch.points;
    return `<button class="sticker ${up ? "bump" : ""} ${fresh ? "hello" : ""}" style="--r:${i ? 5 : -5}deg" data-chef="${i}" aria-label="Kuhar ${esc(ch.name)}, ${fmtPts(ch.points)} bodova">${chefPic(ch)}<span class="sticker-pts ${ch.points ? "" : "zero"}">${fmtPts(ch.points)}</span></button>`; }).join("")
    + (list.length ? '<span class="sticker-label">Tvoji kuhari</span>' : "");
  if (html !== chefHTML) { chefHTML = html; box.innerHTML = html; }
  const pop = list.length ? `<div class="cp-title">Tvoji tajni kuhari</div>` + list.map(ch => `<div class="cp-row">${chefPic(ch)}<div><strong>${esc(ch.name)}</strong><small>${esc(ch.desc)}</small></div><b class="${ch.points ? "" : "zero"}">${fmtPts(ch.points)}</b></div>`).join("")
    + `<p class="cp-note">Protivnici ih vide tek na kraju partije.</p>` : "";
  if (pop !== chefPop) { chefPop = pop; $("chef-pop").innerHTML = pop; }
}
$("chef-stickers").addEventListener("click", e => { if (e.target.closest(".sticker")) $("chef-pop").classList.toggle("hidden"); });
document.addEventListener("click", e => { if (!e.target.closest("#chef-pop, #chef-stickers")) $("chef-pop").classList.add("hidden"); });
document.addEventListener("keydown", e => { if (e.key === "Escape") { $("chef-pop").classList.add("hidden"); $("duel-reveal").classList.add("hidden"); } });

function renderMiniRecipes(me){
  $("my-recipes-mini").innerHTML = me.recipes.map(r => { const have = new Set(r.items.map(i => i.type));
    const inv = new Set(me.inventory.map(i => i.type));
    return `<div class="mini-recipe"><strong>${r.emoji} ${esc(r.name)}</strong>${r.ingredients.map(t => need(t, have.has(t) || inv.has(t))).join("")}</div>`; }).join("");
}

function renderOpponents(){
  const opps = state.players.filter(p => !p.isYou), started = isDuel(state.round);
  $("opponents").innerHTML = opps.map(p => { const idx = state.players.indexOf(p);
    const st = p.abandoned ? ["Odustao", "bad"] : !p.connected ? ["Offline", "bad"] : state.phase === "placement" && p.locked ? ["Gotov", "ok"] : ["", ""];
    return `<div class="opp"><div class="opp-head"><div class="avatar" style="--k:${PCOL[idx]}">${esc(p.name[0].toUpperCase())}</div><strong>${esc(p.name)}${p.isHost ? " (host)" : ""}</strong>${st[0] ? `<span class="status ${st[1]}">${st[0]}</span>` : ""}</div>
      <div class="opp-inv"><span>U inventaru: ${p.inventoryCount}</span><span class="opp-stars" title="Michelinove zvjezdice">${stars3(p.stars)}</span></div>
      ${p.recipes.map(r => `<div class="mini-recipe"><strong>${r.emoji} ${esc(r.name)}${r.complete ? " ✓" : ""}</strong>${r.ingredients.map(t => need(t, r.filled.includes(t))).join("")}</div>`).join("")}
      ${started && state.phase === "placement" && !p.abandoned ? `<div class="opp-duel ${p.duelLocked ? "ok" : ""}">${star(p.duelLocked)} Dvoboj: ${p.duelLocked ? "namirnica zaključana" : "još bira"}</div>` : ""}</div>`; }).join("");
}

function renderPlacement(me){
  const placedNow = new Set(); me.recipes.forEach(r => r.items.forEach(i => placedNow.add(i.id)));
  const doneNow = new Set(me.recipes.filter(r => r.ingredients.every(t => r.items.some(i => i.type === t))).map(r => r.id));
  const justDone = prevComplete ? [...doneNow].filter(id => !prevComplete.has(id)) : [];
  const selItem = selected && me.inventory.find(i => i.id === selected.itemId);
  if (selected && !selItem) selected = null;
  const duelOn = state.phase === "placement" && isDuel(state.round);
  $("place-hint").textContent = duelOn ? "Dodirni namirnicu, pa recept ili dvoboj. Ili je prevuci." : "Dodirni namirnicu, pa recept. Ili je prevuci.";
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
  renderDuel(me, selItem, duelOn);
  const lock = $("lock-btn"), warn = !me.locked && duelOn && !me.duelStaged && me.inventory.length;
  lock.textContent = me.locked ? "Čekam ostale (dodirni za izmjenu)" : warn && skipArmed ? "Preskočiti dvoboj? Dodirni ponovo" : "Gotov sam";
  lock.classList.toggle("on", me.locked); lock.classList.toggle("warn", !!(warn && skipArmed));
  // prečica: kad je namirnica odabrana, jednim dodirom je šalješ u dvoboj (zona je ispod recepata, daleko od inventara)
  const quick = $("duel-quick"), canQuick = duelOn && selItem && !me.duelLocked && !me.locked;
  quick.classList.toggle("hidden", !canQuick);
  if (canQuick) quick.innerHTML = `${star(true)} U dvoboj: ${meta(selItem.type)[1]} ${selItem.value}`;
  quick.onclick = () => { if (selected) { socket.emit("stageDuel", { itemId: selected.itemId }); selected = null; } };
  wirePlacement(me);
}

// --- tvoja zona za Michelinov dvoboj (ispod tri recepta)
function duelHint(v){
  if (v === 10) return "Pobjeđuje sve osim jedinice.";
  if (v === 1) return "Gubi od svega, ali ruši desetku.";
  return v === 2 ? "Pobjeđuje samo jedinicu." : `Pobjeđuje namirnice od 1 do ${v - 1}.`;
}
function renderDuel(me, selItem, duelOn){
  const zone = $("duel-zone");
  zone.classList.toggle("hidden", !duelOn);
  if (!duelOn) return;
  const staged = me.duelStaged, locked = me.duelLocked, n = state.players.length;
  const lockedCount = state.players.filter(p => p.duelLocked && !p.abandoned).length;
  const slot = staged
    ? `<div class="duel-card">${tokHTML(staged, "duel", locked ? "tok-locked" : "")}<div class="duel-info"><strong>${meta(staged.type)[1]} ${staged.value}</strong><small>${locked ? "Zaključano. Ne vraća se u inventar ni u recepte." : duelHint(staged.value)}</small></div></div>`
    : `<div class="duel-empty"><span class="duel-plus">+</span><span>Odaberi namirnicu iz inventara, pa dodirni ovdje. Ili je prevuci.</span></div>`;
  zone.innerHTML = `
    <div class="duel-head"><div class="duel-title">${star(true, "xl")}<div><h3>Michelinov dvoboj</h3><small>Dvoboj ${state.round - DUEL_FIRST + 1} od 3 · otkriva se na kraju runde</small></div></div>
      <div class="duel-stars" title="Tvoje zvjezdice">${stars3(me.stars)}</div></div>
    <div class="duel-body">
      <div class="duel-slot ${staged ? "filled" : ""} ${locked ? "locked" : ""} ${selItem && !locked ? "target" : ""}" id="duel-slot" role="button" tabindex="0" aria-label="Zona dvoboja">${slot}</div>
      <div class="duel-side">
        <ul class="duel-rules"><li>Veća namirnica pobjeđuje.</li><li><b>1</b> ruši <b>10</b>.</li><li>Isti iznosi se poništavaju.</li></ul>
        <button id="duel-lock" class="btn btn-michelin full" ${staged && !locked ? "" : "disabled"}>${locked ? "Zaključano ✓" : "Zaključaj namirnicu"}</button>
        <p class="duel-status">${locked ? `Čekaš ostale: ${lockedCount} od ${n} zaključalo.` : staged ? "Možeš je zamijeniti ili vratiti dok je ne zaključaš." : "Bez namirnice gubiš dvoboj."}</p>
      </div>
    </div>`;
}

// --- glatki potezi: raspored se mijenja odmah na ekranu, server samo potvrđuje (isto sortiranje kao na serveru)
const TYPE_ORDER = ["carrot", "bread", "cheese", "meat", "fish", "mushroom"];
const sortTypes = (items, order = TYPE_ORDER) => { const rank = t => { const k = order.indexOf(t); return k < 0 ? order.length : k; };
  return [...items].sort((a, b) => rank(a.type) - rank(b.type) || b.value - a.value || String(a.id).localeCompare(String(b.id))); };
function moveItem(itemId, from, to){
  const me = myPlayer();
  if (!me || me.locked || !state || state.phase !== "placement") return;
  from = from === "" || from === undefined ? null : from; to = to === undefined ? null : to;
  const src = from === null ? null : me.recipes.find(r => r.id === from);
  const item = from === null ? me.inventory.find(x => x.id === itemId) : src && src.items.find(x => x.id === itemId);
  const dst = to === null ? null : me.recipes.find(r => r.id === to);
  if (!item || (to !== null && (!dst || !dst.ingredients.includes(item.type))) || (to === null && from === null)) return;
  if (from === null) me.inventory = me.inventory.filter(x => x.id !== itemId); else src.items = src.items.filter(x => x.id !== itemId);
  if (dst) { dst.items.push(item); dst.items = sortTypes(dst.items, dst.ingredients); } else me.inventory.push(item);
  me.inventory = sortTypes(me.inventory);
  selected = null;
  renderPlacement(me); renderMiniRecipes(me);
  pendingMoves++; pendingSince = Date.now();
  socket.emit("moveIngredient", { itemId, fromRecipeId: from, toRecipeId: to }, () => {
    if (--pendingMoves <= 0) { pendingMoves = 0; if (state && state.phase === "placement") renderGame(); }
  });
}

function wirePlacement(me){
  document.querySelectorAll(".tok").forEach(t => {
    t.onclick = () => { const from = t.dataset.from;
      if (from === "duel") { if (!me.duelLocked) socket.emit("stageDuel", { itemId: null }); return; }
      if (from !== "") { moveItem(t.dataset.item, Number(from), null); }
      else { selected = selected && selected.itemId === t.dataset.item ? null : { itemId: t.dataset.item, from: null }; renderPlacement(myPlayer()); } };
    t.ondragstart = e => { e.dataTransfer.setData("text/plain", JSON.stringify({ itemId: t.dataset.item, from: t.dataset.from })); e.dataTransfer.effectAllowed = "move"; };
  });
  document.querySelectorAll(".recipe").forEach(card => {
    card.onclick = e => { if (e.target.closest(".tok") || !selected) return; moveItem(selected.itemId, selected.from, Number(card.dataset.recipe)); };
    card.ondragover = e => { e.preventDefault(); card.classList.add("drag-over"); };
    card.ondragleave = () => card.classList.remove("drag-over");
    card.ondrop = e => { e.preventDefault(); card.classList.remove("drag-over"); const d = safeParse(e.dataTransfer.getData("text/plain")); if (d && d.from !== "duel") moveItem(d.itemId, d.from === "" ? null : Number(d.from), Number(card.dataset.recipe)); };
  });
  // dvoboj: dodir ili prevlačenje iz inventara u zonu; zaključavanje posebnim dugmetom
  const slot = $("duel-slot");
  if (slot) {
    const stage = id => { if (!me.duelLocked) socket.emit("stageDuel", { itemId: id }); };
    slot.onclick = e => { if (e.target.closest(".tok") || !selected || selected.from !== null) return; stage(selected.itemId); selected = null; };
    slot.ondragover = e => { e.preventDefault(); slot.classList.add("drag-over"); };
    slot.ondragleave = () => slot.classList.remove("drag-over");
    slot.ondrop = e => { e.preventDefault(); slot.classList.remove("drag-over"); const d = safeParse(e.dataTransfer.getData("text/plain")); if (d && d.from === "") stage(d.itemId); };
    const lockBtn = $("duel-lock"); if (lockBtn) lockBtn.onclick = () => socket.emit("lockDuel");
  }
  const inv = $("inventory-panel");
  inv.ondragover = e => { e.preventDefault(); inv.classList.add("drag-over"); }; inv.ondragleave = () => inv.classList.remove("drag-over");
  inv.ondrop = e => { e.preventDefault(); inv.classList.remove("drag-over"); const d = safeParse(e.dataTransfer.getData("text/plain"));
    if (!d) return;
    if (d.from === "duel") { if (!me.duelLocked) socket.emit("stageDuel", { itemId: null }); }
    else if (d.from !== "") moveItem(d.itemId, Number(d.from), null); };
}
const safeParse = s => { try { return JSON.parse(s); } catch { return null; } };

// --- tajna gajba: otkrivanje
function maybeReveal(){
  const lp = state.lastPick; if (!lp) { return; }
  const k = lp.round + ":" + lp.seq;
  if (seenPick === k) return;
  const init = seenPick === null && firstState; seenPick = k;
  if (!lp.wasHidden || init) return;
  const [, nm, c] = meta(lp.item.type), who = state.players.find(p => p.id === lp.playerId);
  const front = $("reveal-front"); front.style.setProperty("--c", c);
  front.innerHTML = `${pic(lp.item.type, "big-img")}<span class="big">${lp.item.value}</span>`;
  const verdict = lp.item.value >= 8 ? "Jackpot!" : lp.item.value <= 3 ? "Eh, jeftina gajba." : "Solidan ulov.";
  $("reveal-text").innerHTML = `${esc(who ? who.name : "Kuhar")} otvara gajbu<small>${nm}, ${lp.item.value} bodova. ${verdict}</small>`;
  const r = $("reveal"); r.classList.remove("hidden");
  const clone = r.querySelector(".reveal-inner"); clone.style.animation = "none"; void clone.offsetWidth; clone.style.animation = "";
  if (lp.item.value >= 8) setTimeout(() => burst(innerWidth / 2, innerHeight / 2, 60), 900);
  clearTimeout(maybeReveal.t); maybeReveal.t = setTimeout(() => r.classList.add("hidden"), 2300);
}

// --- Michelinov dvoboj: sve namirnice se otkrivaju istovremeno, server je već izračunao pobjednika
function maybeDuelReveal(){
  const ov = $("duel-reveal"), d = state.duel && state.duel.last;
  if (state.phase !== "duelReveal" || !d) { ov.classList.add("hidden"); return; }
  const key = state.code + ":" + d.seq;
  if (seenDuel === key) return; seenDuel = key;
  const idxOf = id => state.players.findIndex(p => p.id === id);
  const nameOf = e => esc(e.playerName) + (e.playerId === (myPlayer() || {}).id ? " (ti)" : "");
  const cardCls = e => d.winnerId ? (e.playerId === d.winnerId ? "win" : "lose") : d.reason === "none" ? "lose" : "draw";
  const cards = d.entries.map(e => { const c = e.item ? meta(e.item.type)[2] : "#6d6a99";
    const face = e.item ? `${pic(e.item.type)}<span class="dr-val">${e.item.value}</span><span class="dr-nm">${meta(e.item.type)[1]}</span>` : `<span class="dr-none">×</span><span class="dr-nm">bez namirnice</span>`;
    return `<div class="dr-player ${cardCls(e)}" data-id="${e.playerId}" style="--k:${PCOL[idxOf(e.playerId)]}">
      <div class="dr-name">${nameOf(e)}</div>
      <div class="dr-flip"><div class="dr-inner"><div class="dr-face dr-back">${star(true, "xl")}</div><div class="dr-face dr-front" style="--c:${c}">${face}</div></div></div>
      <div class="dr-badge">${star(true, "lg")}<span>+25</span></div></div>`; }).join("");
  const stars = d.starsAfter[d.winnerId];
  const verdict = d.winnerId
    ? (d.autoWin ? `${esc(d.winnerName)}: tri zvjezdice!<small>Automatska pobjeda u partiji.</small>`
      : `${esc(d.winnerName)} osvaja Michelinovu zvjezdicu!<small>${stars === 1 ? "Prva zvjezdica" : stars + ". zvjezdica"} · +25 bodova.</small>`)
    : d.reason === "tie" ? `Neriješeno<small>Isti iznosi se poništavaju. Niko ne dobija ništa, a namirnice su potrošene.</small>`
    : d.reason === "cycle" ? `Začarani krug!<small>Svako pobjeđuje po jednog protivnika, pa nema pobjednika.</small>`
    : `Niko nije postavio namirnicu<small>Ovaj dvoboj nema pobjednika.</small>`;
  const foot = state.players.map((p, i) => `<span class="dr-tally" style="--k:${PCOL[i]}"><i></i>${esc(p.name)} ${stars3(d.starsAfter[p.id] || 0)}</span>`).join("");
  ov.innerHTML = `<div class="dr-card ${d.winnerId ? "has-winner" : "no-winner"} ${d.autoWin ? "auto" : ""}">
    <div class="dr-title">${star(true, "xl")}<h2>Michelinov dvoboj</h2><small>Runda ${d.round} · dvoboj ${d.index} od 3</small></div>
    <div class="dr-row n${d.entries.length}">${cards}</div>
    ${d.oneBeatsTen ? '<div class="dr-banner"><b>1</b> ruši <b>10</b>!</div>' : ""}
    <p class="dr-verdict">${verdict}</p>
    <div class="dr-foot">${foot}</div></div>`;
  ov.classList.remove("hidden");
  if (d.winnerId) setTimeout(() => { if (ov.classList.contains("hidden")) return; const el = ov.querySelector(`.dr-player[data-id="${d.winnerId}"]`); if (el) { const b = el.getBoundingClientRect(); burst(b.left + b.width / 2, b.top + b.height / 2, d.autoWin ? 110 : 55); } }, 2300);
}

// --- tajmer (sinhroniziran sa serverskim satom, otporan na reconnect)
setInterval(() => {
  if (!state) return;
  let dl, total;
  if (state.phase === "placement" && state.deadlineAt) { dl = state.deadlineAt; total = state.placementMs || 30000; }
  else if (state.phase === "draft" && state.pickDeadlineAt) { dl = state.pickDeadlineAt; total = state.pickMs || 30000; }
  else return;
  const ms = Math.max(0, dl + clockOffset - Date.now()), s = Math.ceil(ms / 1000);
  $("clock-num").textContent = s; $("clock").classList.toggle("low", s <= 8);
  $("clock-ring").style.strokeDashoffset = String(119.4 * (1 - ms / total));
}, 200);

// --- rezultati
function renderResults(){
  const res = state.results || []; const w = res[0]; if (!w) return;
  $("winner-card").innerHTML = `<div class="crown">👑</div><small>${w.autoWin ? "Tri Michelinove zvjezdice: automatska pobjeda" : w.tied ? "Neriješeno, odlučuje prioritet" : "Najbolji kuhar večeri"}</small><h3>${esc(w.name)}</h3><strong>${w.total} bodova${w.stars ? ` · ${w.stars} ${w.stars === 1 ? "zvjezdica" : "zvjezdice"}` : ""}</strong>`;
  $("leaderboard").innerHTML = res.map((p, i) => `<div class="leader ${p.autoWin ? "auto" : ""}" style="animation-delay:${i * 120}ms"><div class="leader-top">
    <div class="rank">${i + 1}</div><div class="leader-name">${esc(p.name)}${p.abandoned ? " (odustao)" : ""}<small>${p.recipeDetails.filter(r => r.complete).length} od 3 recepta završena</small>
      <span class="leader-chefs">${(p.chefDetails || []).map(ch => `<span class="mini-sticker" title="${esc(ch.name)}">${chefPic(ch)}</span>`).join("")}</span></div>
    <div class="stat"><small>Namirnice</small>${p.ingredientPoints}</div><div class="stat"><small>Bonusi</small>+${p.completionBonus + p.setsBonus}</div><div class="stat"><small>Kuhari</small>+${p.chefBonus || 0}</div>
    <div class="stat michelin"><small>Michelin</small><span class="stat-stars">${stars3(p.stars || 0)}</span>+${p.starBonus || 0}</div><div class="stat"><small>Inventar</small>-${p.unusedPenalty}</div><div class="stat total"><small>Ukupno</small>${p.total}</div></div>
    <details><summary>Obračun po receptima</summary><div class="breakdown">
      ${p.recipeDetails.map(r => `<div class="brow"><b>${r.emoji} ${esc(r.name)}</b><span class="pts">${r.items.map(x => `<span class="rx">${pic(x.type, "mini")}${x.value}</span>`).join(" ") || "prazno"}<br>${r.ingredientPoints} + ${r.completionBonus} završetak + ${r.tripleBonus} trojke</span></div>`).join("")}
      ${(p.chefDetails || []).map(ch => `<div class="brow"><b class="brow-chef">${chefPic(ch, "mini-chef")} ${esc(ch.name)}</b><span class="pts">${esc(ch.desc)}<br>+${ch.points}</span></div>`).join("")}
      <div class="brow"><b>Michelin</b><span class="pts">${p.stars || 0} ${p.stars === 1 ? "zvjezdica" : "zvjezdice"}${p.autoWin ? " (automatska pobjeda)" : ""}<br>+${p.starBonus || 0}</span></div>
      <div class="brow"><b>Neraspoređeno</b><span class="pts">${p.unused.map(x => `<span class="rx">${pic(x.type, "mini")}${x.value}</span>`).join(" ") || "ništa"}<br>-${p.unusedPenalty}</span></div></div></details></div>`).join("");
  const log = (state.duel && state.duel.log) || [];
  $("duel-history").classList.toggle("hidden", !log.length);
  $("duel-history").innerHTML = log.length ? `<h3 class="h2s">Michelinovi dvoboji</h3><div class="dh-grid">` + log.map(d => `<div class="dh-card">
    <div class="dh-head">Runda ${d.round}${d.oneBeatsTen ? '<span class="dh-tag">1 ruši 10</span>' : ""}</div>
    <div class="dh-row">${d.entries.map(e => `<div class="dh-e ${e.playerId === d.winnerId ? "win" : ""}">${e.item ? pic(e.item.type, "mini-lg") + `<b>${e.item.value}</b>` : "<b>×</b>"}<small>${esc(e.playerName)}</small></div>`).join('<span class="dh-vs">vs</span>')}</div>
    <div class="dh-res">${d.winnerId ? star(true) + " " + esc(d.winnerName) : d.reason === "cycle" ? "Začarani krug, bez pobjednika" : d.reason === "tie" ? "Neriješeno" : "Bez učesnika"}</div></div>`).join("") + "</div>" : "";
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
