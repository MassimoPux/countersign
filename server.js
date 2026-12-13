// Countersign — server
// No dependencies: plain Node http, Server-Sent Events for live updates, POST /api for actions.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const MIN_PLAYERS = 4;
const DEBUG_MIN_PLAYERS = 2; // debug mode: enough for one pair
const MAX_PLAYERS = 15;
const HAND_SIZE = 6;

// ---------- Word list ----------
function parseCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}
const WORDS = fs.readFileSync(path.join(__dirname, 'words.csv'), 'utf8')
  .trim().split(/\r?\n/).slice(1)
  .map(parseCsvLine)
  // Hints column: several possible Rogue hints separated by ';'. One is picked at random each round.
  .map(([category, word, hints]) => ({ category, word, hints: String(hints || '').split(';').map(h => h.trim()).filter(Boolean) }))
  .filter(w => w.word && w.category);
const CATEGORIES = [...new Set(WORDS.map(w => w.category))];

// ---------- Game modes ----------
const MODES = [
  { id: 'codespeak', name: 'Codespeak', ready: true, blurb: 'Send nonsense words. Answer yes if the sound fits your codeword.' },
  { id: 'spectrum', name: 'Spectrum', ready: true, blurb: 'Place a marker between two opposites. Answer by how well it fits your codeword.' },
  { id: 'frequency', name: 'Frequency', ready: true, blurb: 'Send three sounds in a row. Answer by how well they fit your codeword.' },
  { id: 'insignia', name: 'Insignia', ready: true, blurb: 'Send a shape in any colour. Answer by how well it fits your codeword.' },
];
const READY_MODES = MODES.filter(m => m.ready).map(m => m.id);

// ---------- Codespeak: nonsense words ----------
// Words come from gibberish.txt (one per line). Edit that file to change them.
// ---------- Spectrum: pairs of opposites ----------
// From spectrums.txt, one per line as "Left | Right". Edit that file to change them.
const SPECTRUMS = fs.readFileSync(path.join(__dirname, 'spectrums.txt'), 'utf8')
  .split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#') && l.includes('|'))
  .map(l => { const [left, right] = l.split('|').map(x => x.trim()); return { left, right }; })
  .filter(x => x.left && x.right);
const SPECTRUM_STEPS = 7; // notches on the slider: 1 = fully left, 7 = fully right
// Random spectrum, avoiding the one just shown; randomly flipped so "Hot" isn't always on the left.
function dealSpectrum(not) {
  const pool = SPECTRUMS.filter(x => !not || !((x.left === not.left && x.right === not.right) || (x.left === not.right && x.right === not.left)));
  const sp = pick(pool.length ? pool : SPECTRUMS);
  return Math.random() < 0.5 ? { left: sp.left, right: sp.right } : { left: sp.right, right: sp.left };
}

// ---------- Insignia: shapes ----------
// From public/shapes.json (the phone draws them from the same file). Half regular, half abstract.
const SHAPES = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'shapes.json'), 'utf8'));
const SHAPE_IDS = new Set(SHAPES.map(s => s.id));
// A hand of 6: 3 regular + 3 abstract, avoiding the shapes just shown where possible.
function dealShapes(not) {
  const avoid = new Set(not || []);
  const take = (group, n) => {
    const all = SHAPES.filter(s => s.group === group);
    const fresh = shuffle(all.filter(s => !avoid.has(s.id)));
    const rest = shuffle(all.filter(s => avoid.has(s.id)));
    return fresh.concat(rest).slice(0, n).map(s => s.id);
  };
  return shuffle([...take('regular', 3), ...take('abstract', 3)]);
}

// ---------- Frequency: sounds ----------
// From public/sounds.json (the phone plays them from public/sounds/). Credits are in SOUNDS.md.
const SOUNDS = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'sounds.json'), 'utf8'));
const SOUND_IDS = new Set(SOUNDS.map(s => s.id));
const FREQ_LENGTH = 3; // sounds per signal, played one after another
// A hand of 6 sounds, each from a different group where possible (voices, crowds, animals, music…),
// avoiding the sounds just shown.
function dealSounds(not) {
  const avoid = new Set(not || []);
  const groups = shuffle([...new Set(SOUNDS.map(s => s.group))]);
  const hand = [];
  for (const g of groups) {
    if (hand.length >= HAND_SIZE) break;
    const fresh = SOUNDS.filter(s => s.group === g && !avoid.has(s.id));
    if (fresh.length) hand.push(pick(fresh).id);
  }
  const rest = shuffle(SOUNDS.filter(s => !hand.includes(s.id) && !avoid.has(s.id)));
  while (hand.length < HAND_SIZE && rest.length) hand.push(rest.pop().id);
  return shuffle(hand);
}

const GIBBERISH = [...new Set(fs.readFileSync(path.join(__dirname, 'gibberish.txt'), 'utf8')
  .split(/\r?\n/).map(w => w.trim()).filter(w => w && !w.startsWith('#')))];
const pick = a => a[Math.floor(Math.random() * a.length)];
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// Skips any listed word that happens to look too close to a codeword in play this round.
const STOPWORDS = new Set(['the', 'and', 'of']); // little words in names like "The Hulk" don't count
function isSafe(g, roundWords) {
  const w = g.toLowerCase();
  for (const raw of roundWords) {
    for (const part of raw.toLowerCase().split(/[^a-z]+/).filter(p => p.length >= 3 && !STOPWORDS.has(p))) {
      if (lev(w, part) <= 2 || w.includes(part) || part.includes(w)) return false;
    }
  }
  return true;
}
function dealHand(roundWords) {
  return shuffle(GIBBERISH).filter(g => isSafe(g, roundWords)).slice(0, HAND_SIZE);
}

// ---------- Rooms ----------
const rooms = new Map();
const uid = () => crypto.randomBytes(8).toString('hex');
function newCode() {
  let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c));
  return c;
}
function defaultSettings() {
  return {
    rounds: 5,
    modeSelect: 'fixed',          // 'fixed' or 'random'
    mode: 'codespeak',
    pool: [...READY_MODES],
    categories: [...CATEGORIES],
    pointsWin: 3,
    pointsWrong: 1,
    pointsRogue: 4,
    showLocks: true,              // everyone can see who has locked onto whom
    debug: false,                 // host can add bots and play as them to test the game
  };
}
function cleanName(n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 16); }

function createRoom(name) {
  const code = newCode(); const pid = uid();
  const room = {
    code, hostId: pid, players: new Map(), clients: new Map(),
    settings: defaultSettings(), phase: 'lobby', round: 0, rs: null, lastActive: Date.now(),
  };
  room.players.set(pid, { id: pid, name, score: 0, connected: false });
  rooms.set(code, room);
  return { code, pid };
}

// ---------- Rounds ----------
function startRound(room) {
  const s = room.settings;
  room.round += 1;
  const mode = s.modeSelect === 'random'
    ? pick(s.pool.filter(m => READY_MODES.includes(m)).length ? s.pool.filter(m => READY_MODES.includes(m)) : READY_MODES)
    : (READY_MODES.includes(s.mode) ? s.mode : READY_MODES[0]);
  const ids = shuffle([...room.players.keys()]);
  const rogueId = ids.length % 2 === 1 ? ids.pop() : null;
  const pool = shuffle(WORDS.filter(w => s.categories.includes(w.category)));
  const partner = {}; const word = {}; const pairs = [];
  for (let i = 0; i < ids.length; i += 2) {
    const w = pool[(i / 2) % pool.length];
    const a = ids[i], b = ids[i + 1];
    const dealt = { ...w, hint: pick(w.hints.length ? w.hints : ['?']) }; // this round's hint for the Rogue
    partner[a] = b; partner[b] = a; word[a] = dealt; word[b] = dealt;
    pairs.push({ a, b, word: w.word, category: w.category });
  }
  room.rs = {
    mode, rogueId, partner, word, pairs,
    roundWords: pairs.map(p => p.word),
    knocked: new Set(), locks: {}, lockAt: {}, contacts: [], messages: [], hands: {}, feed: [], result: null,
  };
  room.phase = 'round';
}
function activeIds(room) { return [...room.players.keys()].filter(id => !room.rs.knocked.has(id)); }
function canStillWin(room) {
  const rs = room.rs; const act = activeIds(room);
  if (rs.rogueId && act.includes(rs.rogueId) && act.length >= 2) return true;
  return act.some(id => rs.partner[id] && act.includes(rs.partner[id]));
}
function endRound(room, result) {
  room.rs.result = result;
  room.phase = 'roundEnd';
}
function nameOf(room, id) { return room.players.get(id)?.name || '?'; }
function addScore(room, id, n) { const p = room.players.get(id); if (p) p.score += n; }

// The back-and-forth between two agents, in order, for the contact replay:
// each signal, its answer, then both lock-ons.
function transcript(room, a, b) {
  const rs = room.rs; const ev = [];
  for (const m of rs.messages) {
    if (!((m.from === a && m.to === b) || (m.from === b && m.to === a))) continue;
    ev.push({ kind: 'signal', from: m.from, text: m.text, spectrum: m.spectrum, insignia: m.insignia, frequency: m.frequency, t: m.t });
    if (m.answer) ev.push({ kind: 'answer', from: m.to, answer: m.answer, t: m.answeredAt || m.t });
  }
  ev.push({ kind: 'lock', from: a, t: rs.lockAt[a] || Date.now() });
  ev.push({ kind: 'lock', from: b, t: rs.lockAt[b] || Date.now() });
  ev.sort((x, y) => x.t - y.t);
  return ev.map(({ t, ...e }) => e);
}
function resolveContact(room, a, b) {
  const rs = room.rs; const s = room.settings;
  if (rs.rogueId && (a === rs.rogueId || b === rs.rogueId)) {
    const victim = a === rs.rogueId ? b : a;
    addScore(room, rs.rogueId, s.pointsRogue);
    endRound(room, { type: 'rogue', rogue: rs.rogueId, victim, transcript: transcript(room, a, b) });
    return;
  }
  if (rs.partner[a] === b) {
    addScore(room, a, s.pointsWin); addScore(room, b, s.pointsWin);
    endRound(room, { type: 'pair', a, b, transcript: transcript(room, a, b) });
    return;
  }
  // Wrong contact: both burned (remembered so the conversation replay can show it later)
  rs.contacts.push({ a, b, aAt: rs.lockAt[a] || Date.now(), bAt: rs.lockAt[b] || Date.now() });
  rs.knocked.add(a); rs.knocked.add(b);
  addScore(room, a, -s.pointsWrong); addScore(room, b, -s.pointsWrong);
  for (const k of Object.keys(rs.locks)) if (k === a || k === b || rs.locks[k] === a || rs.locks[k] === b) delete rs.locks[k];
  rs.feed.push(`${nameOf(room, a)} and ${nameOf(room, b)} made contact. Wrong agents, both burned.`);
  if (!canStillWin(room)) endRound(room, { type: 'none' });
}

// ---------- Personal view sent to each player ----------
// What an agent can send to another agent right now:
// Codespeak: a hand of nonsense words. Spectrum: one pair of opposites. Insignia: 6 shapes. Frequency: 6 sounds.
function freshHand(room, previous) {
  const rs = room.rs;
  if (rs.mode === 'spectrum') return dealSpectrum(previous);
  if (rs.mode === 'insignia') return dealShapes(previous);
  if (rs.mode === 'frequency') return dealSounds(previous);
  if (!previous) return dealHand(rs.roundWords);
  let hand = dealHand(rs.roundWords.concat(previous)); // avoid the words just shown where the list is big enough
  if (hand.length < HAND_SIZE) hand = dealHand(rs.roundWords);
  return hand;
}
function handFor(room, from, to) {
  const rs = room.rs; const k = from + '>' + to;
  if (!rs.hands[k]) rs.hands[k] = freshHand(room);
  return rs.hands[k];
}
function view(room, pid, inner) {
  const v = {
    code: room.code, me: pid, hostId: room.hostId, phase: room.phase,
    settings: room.settings, categories: CATEGORIES, modes: MODES,
    minPlayers: room.settings.debug ? DEBUG_MIN_PLAYERS : MIN_PLAYERS, maxPlayers: MAX_PLAYERS, spectrumSteps: SPECTRUM_STEPS, freqLength: FREQ_LENGTH,
    round: room.round,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, score: p.score, connected: p.bot ? true : p.connected, bot: !!p.bot,
      knocked: room.rs && room.phase !== 'lobby' ? room.rs.knocked.has(p.id) : false,
    })),
  };
  const rs = room.rs;
  if (rs && (room.phase === 'round' || room.phase === 'roundEnd')) {
    const isRogue = rs.rogueId === pid;
    const g = {
      mode: rs.mode,
      modeName: MODES.find(m => m.id === rs.mode)?.name,
      isRogue,
      word: isRogue ? null : rs.word[pid]?.word,
      category: isRogue ? null : rs.word[pid]?.category,
      knocked: rs.knocked.has(pid),
      messages: rs.messages.filter(m => m.from === pid || m.to === pid),
      myLock: rs.locks[pid] || null,
      // Public lock-ons: every current lock, visible to all agents (if the host leaves it on)
      locks: room.settings.showLocks ? { ...rs.locks } : (rs.locks[pid] ? { [pid]: rs.locks[pid] } : {}),
      feed: rs.feed,
      hands: {},
      intel: {},
    };
    if (room.phase === 'round' && !g.knocked) {
      for (const other of room.players.keys()) {
        if (other === pid || rs.knocked.has(other)) continue;
        g.hands[other] = handFor(room, pid, other);
        if (isRogue && rs.word[other]) g.intel[other] = rs.word[other].hint;
      }
    }
    if (room.phase === 'roundEnd') {
      g.result = rs.result;
      g.reveal = { pairs: rs.pairs, rogueId: rs.rogueId };
      // Once the round is over, every conversation is open for anyone to look through privately.
      g.allMessages = rs.messages.map(m => ({ from: m.from, to: m.to, text: m.text, spectrum: m.spectrum, insignia: m.insignia, frequency: m.frequency, answer: m.answer, t: m.t, answeredAt: m.answeredAt }));
      g.contacts = rs.contacts;
      g.isLastRound = room.round >= room.settings.rounds;
    }
    v.game = g;
  }
  // Debug mode: the host also receives every bot's own view (so they can play as each bot)
  // and a reveal of the pairs and Rogue.
  if (!inner && room.settings.debug && pid === room.hostId) {
    v.debugViews = {};
    for (const p of room.players.values()) if (p.bot) v.debugViews[p.id] = view(room, p.id, true);
    if (rs && room.phase === 'round') v.debugReveal = { pairs: rs.pairs, rogueId: rs.rogueId };
  }
  return v;
}

// ---------- Live updates (SSE) ----------
function send(res, data) { try { res.write(`data: ${JSON.stringify(data)}\n\n`); } catch (e) {} }
function broadcast(room) {
  room.lastActive = Date.now();
  for (const [pid, res] of room.clients) send(res, view(room, pid));
}

// ---------- Actions ----------
function err(msg) { const e = new Error(msg); e.user = true; return e; }
function handle(body) {
  const { type } = body;
  if (type === 'create') {
    const name = cleanName(body.name); if (!name) throw err('Enter a name.');
    return createRoom(name);
  }
  const room = rooms.get(String(body.code || '').trim());
  if (!room) throw err('No game with that code.');
  if (type === 'join') {
    const name = cleanName(body.name); if (!name) throw err('Enter a name.');
    if (body.pid && room.players.has(body.pid)) return { code: room.code, pid: body.pid };
    if (room.phase !== 'lobby') throw err('That game has already started.');
    if (room.players.size >= MAX_PLAYERS) throw err(`That game is full (${MAX_PLAYERS} players).`);
    if ([...room.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase())) throw err('Someone already has that name.');
    const pid = uid();
    room.players.set(pid, { id: pid, name, score: 0, connected: false });
    broadcast(room);
    return { code: room.code, pid };
  }
  let pid = body.pid; let me = room.players.get(pid);
  if (!me) throw err('You are not in this game.');
  const isHost = room.hostId === pid;
  // Debug mode: the host can take a bot's in-round actions on its behalf.
  if (body.as && ['send', 'answer', 'lock', 'redeal'].includes(type)) {
    const bot = room.players.get(body.as);
    if (!room.settings.debug || !isHost || !bot || !bot.bot) throw err('Only the host can control bots, in debug mode.');
    pid = bot.id; me = bot;
  }
  const rs = room.rs;

  switch (type) {
    case 'settings': {
      if (!isHost || room.phase !== 'lobby') throw err('Only the host can change settings in the lobby.');
      const s = room.settings; const p = body.patch || {};
      const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || 0));
      if ('rounds' in p) s.rounds = int(p.rounds, 1, 20);
      if ('modeSelect' in p && ['fixed', 'random'].includes(p.modeSelect)) s.modeSelect = p.modeSelect;
      if ('mode' in p && READY_MODES.includes(p.mode)) s.mode = p.mode;
      if ('pool' in p && Array.isArray(p.pool)) { const pool = p.pool.filter(m => READY_MODES.includes(m)); if (pool.length) s.pool = pool; }
      if ('categories' in p && Array.isArray(p.categories)) { const c = p.categories.filter(x => CATEGORIES.includes(x)); if (c.length) s.categories = c; else throw err('Keep at least one category on.'); }
      if ('pointsWin' in p) s.pointsWin = int(p.pointsWin, 0, 20);
      if ('pointsWrong' in p) s.pointsWrong = int(p.pointsWrong, 0, 20);
      if ('pointsRogue' in p) s.pointsRogue = int(p.pointsRogue, 0, 20);
      if ('showLocks' in p) s.showLocks = !!p.showLocks;
      if ('debug' in p) {
        s.debug = !!p.debug;
        if (!s.debug) for (const [id, pl] of room.players) if (pl.bot) room.players.delete(id); // turning it off removes the bots
      }
      break;
    }
    case 'addBot': {
      if (!isHost || room.phase !== 'lobby') throw err('Only the host can add bots in the lobby.');
      if (!room.settings.debug) throw err('Turn on debug mode first.');
      if (room.players.size >= MAX_PLAYERS) throw err(`The game is full (${MAX_PLAYERS} players).`);
      let n = 1; const names = new Set([...room.players.values()].map(p => p.name.toLowerCase()));
      while (names.has(`bot ${n}`)) n++;
      const id = uid();
      room.players.set(id, { id, name: `Bot ${n}`, score: 0, connected: true, bot: true });
      break;
    }
    case 'kick': {
      if (!isHost || room.phase !== 'lobby') throw err('Only the host can remove players in the lobby.');
      if (body.target === pid) throw err('You cannot remove yourself.');
      room.players.delete(body.target);
      const res = room.clients.get(body.target); if (res) { send(res, { kicked: true }); res.end(); room.clients.delete(body.target); }
      break;
    }
    case 'leave': {
      if (room.phase !== 'lobby') throw err('You can only leave from the lobby.');
      room.players.delete(pid); room.clients.get(pid)?.end(); room.clients.delete(pid);
      const humans = [...room.players.values()].filter(p => !p.bot);
      if (!humans.length) { rooms.delete(room.code); return { ok: true }; } // only bots left: close the game
      if (isHost) room.hostId = humans[0].id;
      break;
    }
    case 'start': {
      if (!isHost || room.phase !== 'lobby') throw err('Only the host can start.');
      const minNeeded = room.settings.debug ? DEBUG_MIN_PLAYERS : MIN_PLAYERS;
      if (room.players.size < minNeeded) throw err(`You need at least ${minNeeded} players.`);
      const pairsNeeded = Math.floor(room.players.size / 2);
      const avail = WORDS.filter(w => room.settings.categories.includes(w.category)).length;
      if (avail < pairsNeeded) throw err('Turn on more categories: not enough words for every pair.');
      for (const p of room.players.values()) p.score = 0;
      room.round = 0; startRound(room);
      break;
    }
    case 'send': {
      if (room.phase !== 'round') throw err('The round is not running.');
      const to = body.to;
      if (rs.knocked.has(pid)) throw err('You have been burned this round.');
      if (!room.players.has(to) || to === pid || rs.knocked.has(to)) throw err('You cannot message that agent.');
      if (rs.messages.some(m => m.from === pid && m.to === to && !m.answer)) throw err('Wait for them to answer your last signal.');
      const hand = handFor(room, pid, to);
      if (rs.mode === 'spectrum') {
        const v = Number(body.value);
        if (!Number.isInteger(v) || v < 1 || v > SPECTRUM_STEPS) throw err('Place the marker on the spectrum.');
        rs.messages.push({ id: uid(), from: pid, to, text: null, spectrum: { left: hand.left, right: hand.right, value: v }, answer: null, t: Date.now() });
      } else if (rs.mode === 'insignia') {
        if (!hand.includes(body.shape) || !SHAPE_IDS.has(body.shape)) throw err('Pick a shape from your hand.');
        if (!/^#[0-9a-f]{6}$/i.test(String(body.color || ''))) throw err('Pick a colour.');
        rs.messages.push({ id: uid(), from: pid, to, text: null, insignia: { shape: body.shape, color: body.color.toLowerCase() }, answer: null, t: Date.now() });
      } else if (rs.mode === 'frequency') {
        const seq = Array.isArray(body.sounds) ? body.sounds.map(String) : [];
        if (seq.length !== FREQ_LENGTH || !seq.every(x => hand.includes(x) && SOUND_IDS.has(x))) throw err(`Pick ${FREQ_LENGTH} sounds from your hand.`);
        rs.messages.push({ id: uid(), from: pid, to, text: null, frequency: seq, answer: null, t: Date.now() });
      } else {
        if (!hand.includes(body.word)) throw err('Pick a word from your hand.');
        rs.messages.push({ id: uid(), from: pid, to, text: body.word, answer: null, t: Date.now() });
      }
      rs.hands[pid + '>' + to] = freshHand(room, hand);
      break;
    }
    case 'redeal': {
      if (room.phase !== 'round') throw err('The round is not running.');
      if (rs.knocked.has(pid)) throw err('You have been burned this round.');
      const to = body.to;
      if (!room.players.has(to) || to === pid || rs.knocked.has(to)) throw err('You cannot message that agent.');
      rs.hands[pid + '>' + to] = freshHand(room, handFor(room, pid, to));
      break;
    }
    case 'answer': {
      if (room.phase !== 'round') throw err('The round is not running.');
      const m = rs.messages.find(x => x.id === body.msgId);
      if (!m || m.to !== pid) throw err('That signal is not for you.');
      if (m.answer) throw err('Already answered.');
      // 1 Absurd! · 2 Doubtful. · 3 Hmph. · 4 True. · 5 Indubitably!
      const a = Number(body.answer);
      if (![1, 2, 3, 4, 5].includes(a)) throw err('Pick an answer.');
      m.answer = a; m.answeredAt = Date.now();
      break;
    }
    case 'lock': {
      if (room.phase !== 'round') throw err('The round is not running.');
      if (rs.knocked.has(pid)) throw err('You have been burned this round.');
      const t = body.target;
      if (!t) { delete rs.locks[pid]; break; }
      if (t === pid || !room.players.has(t) || rs.knocked.has(t)) throw err('You cannot lock onto that agent.');
      rs.locks[pid] = t; rs.lockAt[pid] = Date.now();
      if (rs.locks[t] === pid) resolveContact(room, pid, t);
      break;
    }
    case 'endRound': {
      if (!isHost || room.phase !== 'round') throw err('Only the host can end the round.');
      endRound(room, { type: 'none', forced: true });
      break;
    }
    case 'next': {
      if (!isHost || room.phase !== 'roundEnd') throw err('Only the host can continue.');
      if (room.round >= room.settings.rounds) room.phase = 'gameEnd';
      else startRound(room);
      break;
    }
    case 'toLobby': {
      if (!isHost || room.phase !== 'gameEnd') throw err('Only the host can do that.');
      room.phase = 'lobby'; room.rs = null; room.round = 0;
      for (const p of room.players.values()) p.score = 0;
      break;
    }
    default: throw err('Unknown action.');
  }
  broadcast(room);
  return { ok: true };
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  // Marks responses as coming from the real game server (the app uses this to tell
  // a sleeping Render instance apart from a live one).
  res.setHeader('X-Countersign', '1');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end('{"ok":true}');
    return;
  }
  if (url.pathname === '/events') {
    const room = rooms.get(url.searchParams.get('code'));
    const pid = url.searchParams.get('pid');
    if (!room || !room.players.has(pid)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    const old = room.clients.get(pid); if (old && old !== res) { try { old.end(); } catch (e) {} }
    room.clients.set(pid, res);
    room.players.get(pid).connected = true;
    broadcast(room);
    req.on('close', () => {
      if (room.clients.get(pid) === res) {
        room.clients.delete(pid);
        const p = room.players.get(pid); if (p) p.connected = false;
        broadcast(room);
      }
    });
    return;
  }
  if (url.pathname === '/api' && req.method === 'POST') {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => {
      try {
        const out = handle(JSON.parse(data || '{}'));
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
      } catch (e) {
        if (!e.user) console.error(e);
        res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.user ? e.message : 'Something went wrong.' }));
      }
    });
    return;
  }
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  file = path.normalize(file).replace(/^(\.\.[\/\\])+/, '');
  const full = path.join(__dirname, 'public', file);
  if (!full.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); res.end(); return; }
  fs.readFile(full, (e, buf) => {
    if (e) { res.writeHead(404); res.end('Not found'); return; }
    const headers = { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' };
    if (file === '/sw.js') { headers['Cache-Control'] = 'no-cache'; headers['Service-Worker-Allowed'] = '/'; }
    else if (/\.(html|json)$/.test(file)) headers['Cache-Control'] = 'no-cache'; // pages and lists: always check for a newer copy
    else headers['Cache-Control'] = 'public, max-age=86400';
    res.writeHead(200, headers); res.end(buf);
  });
});

// Keep connections alive (Render closes idle ones) and clear out abandoned rooms.
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    for (const res of room.clients.values()) { try { res.write(': ping\n\n'); } catch (e) {} }
    if (room.clients.size === 0 && now - room.lastActive > 1000 * 60 * 60 * 3) rooms.delete(code);
  }
}, 20000);

server.listen(PORT, () => console.log(`Countersign running on port ${PORT}`));
