const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");
const { CHEFS, chefById, chefPoints, sortByTypes, recipeComplete, scorePlayer, splitMarket,
  isDuelRound, resolveDuel, AUTO_WIN_STARS, MAX_ROUNDS } = require("./scoring");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;

app.use("/assets", express.static(path.join(__dirname, "public", "assets"), { maxAge: "7d", immutable: false }));
// html/css/js se uvijek provjeravaju (ETag), pa nova verzija stiže odmah nakon deploya
app.use(express.static(path.join(__dirname, "public"), { maxAge: 0, etag: true }));
app.get("/health", (_req, res) => res.json({ ok: true, game: "Tajni recept je ljubav" }));

const PLACEMENT_MS = 30000;
const DUEL_PLACEMENT_MS = 45000;                          // u rundama s dvobojem treba više vremena
const DUEL_REVEAL_MS = Number(process.env.DUEL_REVEAL_MS) || 9000; // koliko traje otkrivanje dvoboja
const AUTOPICK_DISCONNECTED_MS = 12000; // koliko čekamo igrača koji je izgubio vezu prije automatskog izbora
const ABANDON_MS = 90000;               // nakon ovoga se igrač smatra trajno napustio partiju
const LOBBY_DROP_MS = 20000;
// koliko jedan igrač ima za izbor namirnice u draftu; ako ne stigne, server bira umjesto njega (0 isključuje)
const PICK_MS = process.env.PICK_MS !== undefined ? Number(process.env.PICK_MS) : 30000;
const ROOM_IDLE_MS = 10 * 60000;

const INGREDIENTS = ["carrot", "bread", "cheese", "meat", "fish", "mushroom"];
const RECIPES = [
  ["Cheeseburger", "🍔", ["meat","bread","cheese","carrot"]],
  ["Pizza Funghi", "🍕", ["bread","cheese","mushroom"]],
  ["Beef Stroganoff", "🍲", ["meat","mushroom","cheese"]],
  ["Fish Tacos", "🌮", ["fish","bread","carrot"]],
  ["Francuska supa od luka sa sirom", "🧅", ["carrot","cheese","bread"]],
  ["Goveđi sendvič s gljivama", "🥪", ["meat","bread","mushroom"]],
  ["Punjene gljive sa sirom", "🍄", ["mushroom","cheese","carrot"]],
  ["Riblji burger", "🍔", ["fish","bread","cheese"]],
  ["Goveđa pita", "🥧", ["meat","bread","carrot"]],
  ["Kremasta supa od gljiva", "🍵", ["mushroom","cheese","carrot"]],
  ["Philly Cheesesteak", "🥖", ["meat","bread","cheese"]],
  ["Zapečena riba sa sirom i gljivama", "🐟", ["fish","cheese","mushroom"]],
  ["Goveđi ražnjići s povrćem", "🍢", ["meat","carrot","mushroom"]],
  ["Pizza Capricciosa", "🍕", ["bread","cheese","meat","mushroom"]],
  ["Riblja pita", "🥧", ["fish","bread","cheese","carrot"]],
  ["Goveđi gratin s gljivama", "🍲", ["meat","mushroom","cheese","carrot"]],
  ["Bruschetta s gljivama i sirom", "🍞", ["bread","mushroom","cheese"]],
  ["Gratinirani riblji file", "🍽️", ["fish","cheese","carrot"]],
  ["Goveđi kebab u lepinji", "🥙", ["meat","bread","carrot","cheese"]],
  ["Zapečeni sendvič s ribom i gljivama", "🥪", ["fish","bread","mushroom","cheese"]]
].map((r, i) => ({ id: i, name: r[0], emoji: r[1], ingredients: r[2] }));

const rooms = new Map();
const socketRooms = new Map();
const makeId = n => crypto.randomBytes(n).toString("hex");
const roomCode = () => crypto.randomBytes(3).toString("hex").toUpperCase();
const shuffle = arr => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const makeDeck = () => INGREDIENTS.flatMap(type =>
  Array.from({ length: 10 }, (_, i) => ({ id: `${type}-${i + 1}`, type, value: i + 1 })));

const getPlayer = (room, token) => room.players.find(p => p.token === token);
const draftPattern = count => count === 2 ? [0,1,1,0,0,1,1,0,0,1] : [0,1,2,2,1,0,0,1,2,2];
const currentDraftOrder = room => draftPattern(room.players.length).map(i => (i + room.priority) % room.players.length);
const activePlayers = room => room.players.filter(p => p.connected && !p.abandoned);

function publicRecipe(r, full) {
  const base = { id: r.id, name: r.name, emoji: r.emoji, ingredients: [...r.ingredients] };
  if (full) return { ...base, items: sortByTypes(r.items, r.ingredients) };
  // protivnik vidi napredak, ali ne i konkretne vrijednosti dok partija traje
  return { ...base, filled: r.ingredients.filter(t => r.items.some(i => i.type === t)),
    itemCount: r.items.length, complete: recipeComplete(r) };
}
function publicPlayer(room, p, viewerToken) {
  const own = p.token === viewerToken, done = room.phase === "finished";
  return {
    id: p.id, name: p.name, connected: p.connected, abandoned: !!p.abandoned, ready: p.ready,
    isHost: p.isHost, isYou: own, locked: !!p.locked,
    // namirnica odabrana za dvoboj (još nezaključana) ne smije odavati ni da je izdvojena iz inventara
    inventoryCount: p.inventory.length + (p.duelStaged && !p.duelLocked ? 1 : 0),
    stars: p.stars || 0, duelLocked: !!p.duelLocked, duelStaged: own ? p.duelStaged || null : undefined,
    recipes: p.recipes.map(r => publicRecipe(r, own || done)),
    inventory: own ? sortByTypes(p.inventory) : undefined, score: p.score || null,
    // kuhari su tajni dok traje partija; vlasnik vidi svoje i trenutne bodove (Inspektor se računa tek na kraju)
    chefs: own || done ? (p.chefs || []).map(id => { const c = chefById(id);
      return { id: c.id, name: c.name, emoji: c.emoji, desc: c.desc,
        points: own && !done ? chefPoints(c, p, [], { final: false }) : undefined }; }) : undefined
  };
}
function snapshot(room, viewerToken) {
  const viewer = getPlayer(room, viewerToken);
  const picker = room.phase === "draft" ? room.players[room.draftOrder[room.draftIndex]] : null;
  return {
    code: room.code, phase: room.phase, round: room.round, maxRounds: 6, hostId: room.hostId,
    players: room.players.map(p => publicPlayer(room, p, viewerToken)),
    market: room.market.map(m => m.hidden ? { id: m.id, hidden: true } : { ...m.item, hidden: false }),
    hint: room.hint, taken: room.taken.map(t => ({ ...t })), lastPick: room.lastPick,
    draftIndex: room.draftIndex, draftOrder: room.draftOrder, currentPickerId: picker ? picker.id : null,
    picksMade: room.draftIndex, deadlineAt: room.deadline, serverNow: Date.now(),
    pickDeadlineAt: room.phase === "draft" ? room.pickDeadline || null : null, pickMs: PICK_MS,
    priority: room.priority, results: room.results || null, placementMs: placementMs(room),
    duel: { startRound: 4, active: isDuelRound(room.round) && room.phase !== "draft" && room.phase !== "lobby", last: room.lastDuel || null, log: room.duelLog },
    you: viewer ? { id: viewer.id, name: viewer.name } : null
  };
}
function broadcast(room) {
  room.lastActivity = Date.now();
  room.players.forEach(p => { if (p.socketId && p.connected) io.to(p.socketId).emit("state", snapshot(room, p.token)); });
}
function clearTimer(room) { if (room.timer) clearTimeout(room.timer); room.timer = null; }
function clearPickTimer(room) { if (room.pickTimer) clearTimeout(room.pickTimer); room.pickTimer = null; room.pickSig = null; room.pickDeadline = null; }

function startPlacement(room) {
  clearTimer(room); clearPickTimer(room);
  room.phase = "placement";
  room.players.forEach(p => { p.locked = !!p.abandoned; p.duelLocked = false; });
  const ms = placementMs(room);
  room.deadline = Date.now() + ms;
  room.timer = setTimeout(() => finishPlacement(room), ms);
  broadcast(room);
}
const placementMs = room => isDuelRound(room.round) ? DUEL_PLACEMENT_MS : PLACEMENT_MS;

function finishPlacement(room) {
  if (!rooms.has(room.code) || room.phase !== "placement") return;
  clearTimer(room); room.deadline = null;
  if (isDuelRound(room.round)) return startDuelReveal(room);
  advanceRound(room);
}
function advanceRound(room) {
  if (!rooms.has(room.code)) return;
  if (room.round >= MAX_ROUNDS) return finishGame(room);
  room.round += 1;
  room.priority = (room.priority + 1) % room.players.length;
  beginRound(room);
}

// Michelinov dvoboj: svi odabrani izbori se otkrivaju istovremeno, a server sam računa pobjednika.
// Namirnica koja uđe u dvoboj troši se zauvijek (ne vraća se u inventar niti u recepte).
function startDuelReveal(room) {
  clearTimer(room);
  const entries = room.players.map(p => ({ playerId: p.id, playerName: p.name, item: p.duelStaged ? { ...p.duelStaged } : null }));
  const res = resolveDuel(entries);
  room.players.forEach(p => {
    if (p.duelStaged) { p.duelSpent = (p.duelSpent || 0) + 1; }
    p.duelStaged = null; p.duelLocked = false;
    if (p.id === res.winnerId) p.stars = (p.stars || 0) + 1;
  });
  const winner = room.players.find(p => p.id === res.winnerId);
  room.lastDuel = { seq: room.duelLog.length + 1, round: room.round, index: room.round - 3, entries,
    winnerId: res.winnerId, winnerName: winner ? winner.name : null, reason: res.reason, oneBeatsTen: res.oneBeatsTen, pairs: res.pairs,
    starsAfter: Object.fromEntries(room.players.map(p => [p.id, p.stars || 0])),
    autoWin: !!winner && winner.stars >= AUTO_WIN_STARS };
  room.duelLog.push(room.lastDuel);
  room.phase = "duelReveal";
  room.deadline = Date.now() + DUEL_REVEAL_MS;
  room.timer = setTimeout(() => { if (room.phase === "duelReveal") advanceRound(room); }, DUEL_REVEAL_MS);
  broadcast(room);
}
function beginRound(room) {
  if (room.deck.length < 10) return finishGame(room);
  const drawn = room.deck.splice(0, 10);
  const { visible, hidden } = splitMarket(drawn, shuffle);
  const hint = { highAtLeast: Math.max(...visible.map(i => i.value)), lowAtMost: Math.min(...visible.map(i => i.value)) };
  // Skrivene dobijaju neprozirne ID-ove da klijent ne može iščitati tip ni vrijednost.
  const entries = [
    ...visible.map(item => ({ id: item.id, item, hidden: false })),
    ...hidden.map(item => ({ id: "m" + makeId(5), item, hidden: true }))
  ];
  room.market = shuffle(entries);
  room.hint = hint; room.taken = []; room.lastPick = null;
  room.draftIndex = 0; room.draftOrder = currentDraftOrder(room);
  room.phase = "draft"; room.deadline = null;
  armDraft(room); broadcast(room);
}
function doPick(room, picker, entryId) {
  const idx = room.market.findIndex(m => m.id === entryId);
  if (idx < 0) return false;
  const [entry] = room.market.splice(idx, 1);
  picker.inventory.push(entry.item);
  if (entry.hidden) picker.boxesOpened = (picker.boxesOpened || 0) + 1;
  room.taken.push({ item: entry.item, wasHidden: entry.hidden, playerId: picker.id, playerName: picker.name });
  room.lastPick = { seq: room.taken.length, round: room.round, playerId: picker.id, item: entry.item, wasHidden: entry.hidden };
  room.draftIndex += 1;
  clearPickTimer(room);
  if (room.draftIndex >= 10) startPlacement(room);
  else { armDraft(room); broadcast(room); }
  return true;
}
// Ako je na redu igrač koji je offline/napustio partiju, server bira umjesto njega brzo.
// Ako je igrač tu, ali ne bira, server bira umjesto njega kad istekne PICK_MS, da partija nikad ne zastane.
function armDraft(room) {
  if (room.phase !== "draft") return clearPickTimer(room);
  const picker = room.players[room.draftOrder[room.draftIndex]];
  if (!picker) return clearPickTimer(room);
  const offline = !(picker.connected && !picker.abandoned);
  const delay = offline ? (picker.abandoned ? 700 : AUTOPICK_DISCONNECTED_MS) : PICK_MS;
  const sig = `${room.round}:${room.draftIndex}:${picker.id}:${offline ? (picker.abandoned ? 2 : 1) : 0}`;
  if (room.pickTimer && room.pickSig === sig) return; // isti red, isti status: tajmer ostaje
  clearPickTimer(room);
  if (!delay) return;
  room.pickSig = sig;
  room.pickDeadline = offline ? null : Date.now() + delay;
  room.pickTimer = setTimeout(() => {
    if (room.phase !== "draft") return;
    const cur = room.players[room.draftOrder[room.draftIndex]];
    if (cur !== picker) return;
    const pool = room.market.filter(m => !m.hidden);
    const src = pool.length ? pool : room.market;
    if (!src.length) return;
    if (!offline && picker.socketId) io.to(picker.socketId).emit("notice", { type: "info", message: "Vrijeme za izbor je isteklo, namirnicu je izabrao server." });
    doPick(room, picker, src[crypto.randomInt(src.length)].id);
  }, delay);
}
function finishGame(room) {
  clearTimer(room); clearPickTimer(room);
  room.phase = "finished"; room.deadline = null;
  room.players.forEach(p => { p.score = scorePlayer(p, room.players.filter(o => o !== p)); });
  const n = room.players.length;
  room.results = room.players.map((p, i) => ({
    id: p.id, name: p.name, abandoned: !!p.abandoned, ...p.score,
    tiePriority: (i - room.priority + n) % n
  })).sort((a, b) => (b.autoWin - a.autoWin) || b.total - a.total || a.tiePriority - b.tiePriority);
  // tri Michelinove zvjezdice su automatska pobjeda; inače odlučuju bodovi
  room.results.forEach((r, i) => { r.tied = !r.autoWin && room.results.some((o, j) => j !== i && !o.autoWin && o.total === r.total); });
  broadcast(room);
}
const safeName = name => String(name || "").trim().replace(/[<>]/g, "").slice(0, 18) || "Kuhar";
const sendError = (socket, message) => socket.emit("notice", { type: "error", message });
const roomOf = socket => rooms.get(socketRooms.get(socket.id));
const playerOf = (room, socket) => room && room.players.find(x => x.socketId === socket.id);

function pickHost(room) {
  if (room.players.some(p => p.isHost && p.connected && !p.abandoned)) return;
  const next = room.players.find(p => p.connected && !p.abandoned) || room.players.find(p => !p.abandoned) || room.players[0];
  room.players.forEach(p => { p.isHost = false; });
  next.isHost = true; room.hostId = next.id;
}
function attach(socket, room, player) {
  if (player.dropTimer) clearTimeout(player.dropTimer);
  if (player.abandonTimer) clearTimeout(player.abandonTimer);
  player.dropTimer = player.abandonTimer = null;
  player.socketId = socket.id; player.connected = true;
  socketRooms.set(socket.id, room.code);
  socket.emit("joined", { token: player.token, code: room.code, playerId: player.id });
  if (room.phase === "draft") armDraft(room);
  broadcast(room);
}

io.on("connection", socket => {
  socket.on("createRoom", ({ name }) => {
    let code = roomCode(); while (rooms.has(code)) code = roomCode();
    const player = { id: makeId(6), token: makeId(16), name: safeName(name), socketId: null, connected: false,
      ready: true, isHost: true, locked: false, inventory: [], recipes: [], score: null };
    const room = { code, hostId: player.id, players: [player], phase: "lobby", round: 0, priority: 0,
      deck: shuffle(makeDeck()), market: [], hint: null, taken: [], lastPick: null, draftIndex: 0, draftOrder: [],
      duelLog: [], lastDuel: null,
      timer: null, pickTimer: null, deadline: null, results: null, lastActivity: Date.now() };
    rooms.set(code, room);
    attach(socket, room, player);
  });

  socket.on("joinRoom", ({ code, name, token }) => {
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return sendError(socket, "Ta soba ne postoji. Provjeri kod.");
    let player = token ? getPlayer(room, token) : null;
    if (player) {
      if (player.socketId && player.socketId !== socket.id) socketRooms.delete(player.socketId);
      player.abandoned = false; // povratak u partiju poništava status napuštanja
      return attach(socket, room, player);
    }
    if (room.phase !== "lobby") return sendError(socket, "Partija je već počela. Ako si bio u njoj, vrati se istim uređajem.");
    if (room.players.length >= 3) return sendError(socket, "Soba je puna (najviše 3 igrača).");
    player = { id: makeId(6), token: makeId(16), name: safeName(name), socketId: null, connected: false,
      ready: false, isHost: false, locked: false, inventory: [], recipes: [], score: null };
    room.players.push(player);
    attach(socket, room, player);
  });

  // Automatski povratak nakon prekida veze / osvježavanja stranice.
  socket.on("resume", ({ code, token }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    const player = room && token ? getPlayer(room, token) : null;
    if (!player) return socket.emit("resumeFailed");
    if (player.socketId && player.socketId !== socket.id) socketRooms.delete(player.socketId);
    player.abandoned = false;
    attach(socket, room, player);
  });

  socket.on("ready", ({ ready }) => {
    const room = roomOf(socket); if (!room || room.phase !== "lobby") return;
    const p = playerOf(room, socket); if (!p) return;
    p.ready = !!ready; broadcast(room);
  });

  socket.on("startGame", () => {
    const room = roomOf(socket); if (!room || room.phase !== "lobby") return;
    const p = playerOf(room, socket);
    if (!p || !p.isHost) return sendError(socket, "Samo host može započeti partiju.");
    if (room.players.length < 2) return sendError(socket, "Potrebna su najmanje dva igrača.");
    if (room.players.some(x => !x.connected)) return sendError(socket, "Svi igrači moraju biti povezani.");
    if (room.players.some(x => !x.ready && !x.isHost)) return sendError(socket, "Svi igrači moraju biti spremni.");
    const pool = shuffle(RECIPES), chefPool = shuffle(CHEFS.map(c => c.id));
    room.players.forEach((player, i) => {
      player.recipes = pool.slice(i * 3, i * 3 + 3).map(r => ({ ...r, ingredients: [...r.ingredients], items: [] }));
      player.chefs = chefPool.slice(i * 2, i * 2 + 2); // svaki igrač dobija 2 različita kuhara
      player.boxesOpened = 0;
      player.inventory = [];
      player.stars = 0; player.duelStaged = null; player.duelLocked = false; player.duelSpent = 0;
    });
    room.round = 1; room.priority = 0; beginRound(room);
  });

  socket.on("pickIngredient", ({ itemId }) => {
    const room = roomOf(socket); if (!room || room.phase !== "draft") return;
    const picker = room.players[room.draftOrder[room.draftIndex]];
    if (!picker || picker.socketId !== socket.id) return sendError(socket, "Nije tvoj red za izbor.");
    if (!doPick(room, picker, String(itemId))) sendError(socket, "Ova namirnica više nije dostupna.");
  });

  // klijent šalje potvrdu (ack) tek kad je server obradio potez i poslao novo stanje, pa može glatko prikazati potez odmah
  socket.on("moveIngredient", (payload, ack) => { handleMove(socket, payload || {}); if (typeof ack === "function") ack(); });
  function handleMove(socket, { itemId, fromRecipeId, toRecipeId }) {
    const room = roomOf(socket); if (!room || room.phase !== "placement") return;
    const player = playerOf(room, socket); if (!player || player.locked) return;
    let item, source;
    if (fromRecipeId === null || fromRecipeId === undefined) {
      const idx = player.inventory.findIndex(x => x.id === itemId);
      if (idx < 0) return sendError(socket, "Namirnica nije u inventaru.");
      item = player.inventory[idx]; source = "inventory";
    } else {
      const recipe = player.recipes.find(r => r.id === Number(fromRecipeId));
      if (!recipe) return sendError(socket, "Recept nije pronađen.");
      const idx = recipe.items.findIndex(x => x.id === itemId);
      if (idx < 0) return sendError(socket, "Namirnica nije u tom receptu.");
      item = recipe.items[idx]; source = recipe;
    }
    if (toRecipeId === null || toRecipeId === undefined) {
      if (source === "inventory") return;
      source.items = source.items.filter(x => x.id !== itemId);
      player.inventory.push(item);
    } else {
      const target = player.recipes.find(r => r.id === Number(toRecipeId));
      if (!target) return sendError(socket, "Ciljni recept nije pronađen.");
      if (!target.ingredients.includes(item.type)) return sendError(socket, "Ovaj recept ne traži tu vrstu namirnice.");
      if (source === "inventory") player.inventory = player.inventory.filter(x => x.id !== itemId);
      else if (source !== target) source.items = source.items.filter(x => x.id !== itemId);
      if (!target.items.some(x => x.id === itemId)) target.items.push(item);
    }
    broadcast(room);
  }

  // Dvoboj, korak 1: tajno odaberi namirnicu iz inventara (itemId = null vraća je u inventar).
  socket.on("stageDuel", ({ itemId }) => {
    const room = roomOf(socket); if (!room || room.phase !== "placement" || !isDuelRound(room.round)) return;
    const p = playerOf(room, socket); if (!p) return;
    if (p.duelLocked) return sendError(socket, "Namirnica je već zaključana u dvoboju.");
    if (p.locked) return sendError(socket, "Prvo poništi „Gotov sam“, pa mijenjaj dvoboj.");
    if (itemId === null || itemId === undefined) {
      if (p.duelStaged) { p.inventory.push(p.duelStaged); p.duelStaged = null; broadcast(room); }
      return;
    }
    const idx = p.inventory.findIndex(x => x.id === itemId);
    if (idx < 0) return sendError(socket, "Namirnica nije u inventaru.");
    const [item] = p.inventory.splice(idx, 1);
    if (p.duelStaged) p.inventory.push(p.duelStaged); // zamjena: stara se vraća u inventar
    p.duelStaged = item;
    broadcast(room);
  });

  // Dvoboj, korak 2: „Zaključaj namirnicu“. Nakon ovoga izbor se ne može promijeniti.
  socket.on("lockDuel", () => {
    const room = roomOf(socket); if (!room || room.phase !== "placement" || !isDuelRound(room.round)) return;
    const p = playerOf(room, socket); if (!p) return;
    if (p.duelLocked) return;
    if (!p.duelStaged) return sendError(socket, "Prvo odaberi namirnicu iz inventara.");
    p.duelLocked = true;
    broadcast(room);
  });

  // Igrač javlja da je gotov; kad su svi gotovi, runda ide dalje bez čekanja isteka tajmera.
  socket.on("lockIn", ({ locked }) => {
    const room = roomOf(socket); if (!room || room.phase !== "placement") return;
    const p = playerOf(room, socket); if (!p) return;
    p.locked = locked !== false;
    // ko je rekao „Gotov sam“ s odabranom namirnicom za dvoboj, taj izbor se zaključava
    if (p.locked && isDuelRound(room.round) && p.duelStaged) p.duelLocked = true;
    if (activePlayers(room).every(x => x.locked)) return finishPlacement(room);
    broadcast(room);
  });

  socket.on("leaveRoom", (_payload, ack) => { disconnectPlayer(socket, true); if (typeof ack === "function") ack(); });
  socket.on("disconnect", () => disconnectPlayer(socket, false));
});

function disconnectPlayer(socket, explicit) {
  const code = socketRooms.get(socket.id);
  socketRooms.delete(socket.id);
  const room = rooms.get(code); if (!room) return;
  const player = room.players.find(p => p.socketId === socket.id); if (!player) return;
  player.connected = false; player.socketId = null;
  const inGame = room.phase === "draft" || room.phase === "placement" || room.phase === "duelReveal";
  if (room.phase === "lobby") {
    const drop = () => {
      room.players = room.players.filter(p => p.id !== player.id);
      if (!room.players.length) { rooms.delete(room.code); return; }
      pickHost(room); broadcast(room);
    };
    if (explicit) drop(); else player.dropTimer = setTimeout(drop, LOBBY_DROP_MS);
  } else if (inGame) {
    const abandon = () => {
      player.abandoned = true; player.locked = true;
      pickHost(room);
      if (room.phase === "placement" && activePlayers(room).length && activePlayers(room).every(x => x.locked)) return finishPlacement(room);
      armDraft(room); broadcast(room);
    };
    if (explicit) abandon(); else player.abandonTimer = setTimeout(abandon, ABANDON_MS);
  }
  if (room.players.length) { pickHost(room); armDraft(room); broadcast(room); }
}

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.players.some(p => p.connected) && now - room.lastActivity > ROOM_IDLE_MS) {
      clearTimer(room); clearPickTimer(room); rooms.delete(code);
    }
  }
}, 60000).unref();

if (require.main === module) server.listen(PORT, () => console.log(`Tajni recept je ljubav radi na portu ${PORT}`));
module.exports = { server, io, rooms };
