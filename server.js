'use strict';
/*
 * Anime Chase game server.
 * No dependencies: only Node's built-in modules (Node 18 or newer).
 *
 * The server owns the whole game. Browsers only draw what the server sends them
 * and the host sends button presses. Everyone except the host receives a trimmed
 * copy of the state that never contains answers or picks before they are revealed.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
/* Find the page wherever it was uploaded: public/index.html, Public/index.html, or next to server.js. */
function findIndex() {
  const dirs = [path.join(__dirname, 'public'), __dirname];
  try {
    for (const d of fs.readdirSync(__dirname, { withFileTypes: true })) {
      if (d.isDirectory() && d.name.toLowerCase() === 'public') dirs.push(path.join(__dirname, d.name));
    }
  } catch (e) { /* ignore */ }
  for (const dir of dirs) {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.toLowerCase() === 'index.html') return path.join(dir, f);
      }
    } catch (e) { /* folder missing */ }
  }
  return null;
}
let INDEX_FILE = findIndex();
const MAX_CLIENTS = 300;
const HOME = 7; /* the board has rows 0 to 6; a correct answer on row 6 takes the player home */
const ROW = { hi: 1, mid: 2, lo: 3 };
const IMG_KEYS = ['p0', 'p1', 'p2', 'p3', 'chaser'];

let HOST_PASSWORD = process.env.HOST_PASSWORD || '';
let passwordGenerated = false;
if (!HOST_PASSWORD) {
  HOST_PASSWORD = crypto.randomBytes(4).toString('hex');
  passwordGenerated = true;
}

/* ---------- sample questions ---------- */
const SAMPLE = {
  cash: [
    'Which anime follows a boy who wants to become the Pirate King? | One Piece',
    "What is the name of Goku's first son? | Gohan",
    'In Death Note, what is the shinigami who drops the notebook called? | Ryuk',
    'Which studio made Spirited Away? | Studio Ghibli',
    "In Demon Slayer, what is Tanjiro's sister called? | Nezuko",
    'Which sport is played in Haikyu!!? | Volleyball',
    'What is the Japanese word for comics? | Manga',
    "In Attack on Titan, what is Eren's surname? | Yeager",
    'Who is the author of One Piece? | Eiichiro Oda',
    "In Bleach, what are the Soul Reapers' swords called? | Zanpakuto",
    'In Jujutsu Kaisen, which Curse King is sealed inside Yuji Itadori? | Sukuna',
    'What are the alchemist brothers in Fullmetal Alchemist called? | Edward and Alphonse Elric'
  ].join('\n'),
  board: [
    'Which studio produced Spirited Away? | Studio Ghibli | Madhouse | Bones',
    'In Naruto, what is the Nine-Tailed Fox called? | Kurama | Shukaku | Gyuki',
    'What planet is Goku born on? | Planet Vegeta | Earth | Namek',
    'Who wrote the manga Death Note? | Tsugumi Ohba | Eiichiro Oda | Masashi Kishimoto',
    'Who is the cook of the Straw Hat Pirates? | Sanji | Zoro | Usopp',
    'Which wall is the outermost in Attack on Titan? | Wall Maria | Wall Rose | Wall Sina',
    'What is the core law of alchemy in Fullmetal Alchemist? | Equivalent Exchange | Alchemic Balance | Fair Trade',
    'Which anime features the Soul Society? | Bleach | Naruto | Fairy Tail'
  ].join('\n'),
  final: [
    "What is Naruto's signature spinning sphere technique? | Rasengan",
    "What is Goku's Saiyan birth name? | Kakarot",
    'Which anime features the Survey Corps? | Attack on Titan',
    "What is the name of Luffy's rubber-body Devil Fruit? | Gomu Gomu no Mi",
    'Which Ghibli film features a girl named Chihiro? | Spirited Away',
    "Who is Gon's father in Hunter x Hunter? | Ging Freecss",
    'What alias does Light Yagami use in Death Note? | Kira',
    "What is Izuku Midoriya's hero name? | Deku",
    'What is the bounty hunter ship called in Cowboy Bebop? | The Bebop',
    'Which Pokemon evolves from Pichu? | Pikachu',
    'Which Titan does Eren first inherit? | The Attack Titan',
    'What does the anime term isekai refer to? | Another world'
  ].join('\n')
};

/* ---------- question parsing ---------- */
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function parseQA(t) {
  return String(t || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const p = l.split('|').map(s => s.trim());
    return { q: p[0], a: p[1] || '' };
  }).filter(x => x.q);
}
function parseBoard(t) {
  return String(t || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const p = l.split('|').map(s => s.trim());
    if (p.length < 4) return null;
    const o = shuffle([{ t: p[1], c: 1 }, { t: p[2], c: 0 }, { t: p[3], c: 0 }]);
    return { q: p[0], ch: o.map(x => x.t), c: o.findIndex(x => x.c) };
  }).filter(Boolean);
}
function parseAll(r) {
  return { cash: parseQA(r.cash), board: parseBoard(r.board), final: parseQA(r.final) };
}

/* ---------- game state ---------- */
function mkBoardFor(s, i) {
  const m = s.players[i].cb || 0;
  return {
    start: null, prow: ROW.mid, crow: -1, qi: s.ptr.board,
    offer: { hi: m * 3, mid: m, lo: Math.round(m / 3 / 100) * 100 },
    show: { hi: false, lo: false }, cd: null,
    amt: m, shown: { q: false, c: false }, pick: { p: null, c: null },
    rev: { p: false, a: false, c: false }, result: null, started: false
  };
}
function mkFinal(s) {
  return {
    round: null, left: s.cfg.finalSecs, running: false, pc: 0, cc: 0, qi: s.ptr.final,
    rev: null, call: null, push: false, over: null, rdone: false
  };
}
function mk() {
  const raw = Object.assign({}, SAMPLE);
  const s = {
    v: 0, phase: 'table',
    cfg: { cur: '$', cashSecs: 60, perCorrect: 500, finalSecs: 120, answerSecs: 5 },
    chaser: 'The Chaser',
    players: [1, 2, 3, 4].map(i => ({ n: 'Player ' + i, cb: 0, m: 0, played: false, out: false })),
    sel: 0, ptr: { cash: 0, board: 0, final: 0 }, raw, qs: parseAll(raw), imgs: {}
  };
  s.cash = { left: 60, running: false, money: 0, qi: 0, rev: null, done: false };
  s.board = mkBoardFor(s, 0);
  s.final = mkFinal(s);
  return s;
}
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (s && Array.isArray(s.players) && s.cash && s.board && s.final && s.qs && s.raw && s.cfg) {
      s.imgs = s.imgs || {}; s.board.show = s.board.show || { hi: false, lo: false };
      s.board.cd = null; s.cfg.answerSecs = s.cfg.answerSecs || 5;
      s.players.forEach(p => { if (p.cb == null) p.cb = p.m || 0; if (p.played == null) p.played = false; });
      s.cash.running = false; s.final.running = false;
      s.cash.rev = null; s.final.rev = null;
      return s;
    }
  } catch (e) { /* no saved game */ }
  return null;
}
let S = loadState() || mk();

let saveTimer = null;
function saveNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(S));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (e) { console.error('Could not save game state:', e.message); }
}
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }

function curQ(k) {
  const l = S.qs[k];
  return l && l.length ? l[S[k].qi % l.length] : null;
}
const pi = i => Number.isInteger(i) && i >= 0 && i < S.players.length;
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
function clampInt(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return dflt;
  return Math.max(lo, Math.min(hi, n));
}

/* After a cash builder or final chase answer is shown, wait a moment, then move on. */
function advance(kind, resume) {
  const o = S[kind], k = Date.now();
  o.rev.k = k;
  setTimeout(() => {
    const x = S[kind];
    if (S.phase === kind && x.rev && x.rev.k === k) {
      x.rev = null; x.qi++;
      if (resume && x.left > 0 && !x.over) x.running = true;
      commit();
    }
  }, 1800);
}

function imgHash(k) { const x = S.imgs[k]; return x ? x.h : null; }
function setPhoto(k, dataUrl) {
  k = String(k);
  if (!IMG_KEYS.includes(k)) return false;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return false;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 100 || buf.length > 230000) return false;
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8, png = buf[0] === 0x89 && buf[1] === 0x50, webp = buf.slice(0, 4).toString() === 'RIFF';
  if (!((m[1] === 'image/jpeg' && jpeg) || (m[1] === 'image/png' && png) || (m[1] === 'image/webp' && webp))) return false;
  S.imgs[k] = { t: m[1], b: m[2], h: crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10) };
  return true;
}

function edit(d) {
  const f = String(d.f), i = parseInt(d.i, 10), v = d.v;
  switch (f) {
    case 'name': if (!pi(i)) return false; S.players[i].n = clip(v, 40).trim() || ('Player ' + (i + 1)); return true;
    case 'money':
      if (!pi(i)) return false;
      if (String(v == null ? '' : v).trim() === '') { S.players[i].m = 0; S.players[i].played = false; }
      else { S.players[i].m = clampInt(v, -1e9, 1e9, 0); S.players[i].played = true; }
      return true;
    case 'cb': if (!pi(i)) return false; S.players[i].cb = clampInt(v, -1e9, 1e9, 0); return true;
    case 'out': if (!pi(i)) return false; S.players[i].out = !!v; return true;
    case 'chaser': S.chaser = clip(v, 40).trim() || 'The Chaser'; return true;
    case 'cur': S.cfg.cur = clip(v, 3).trim() || '$'; return true;
    case 'cashSecs': S.cfg.cashSecs = clampInt(v, 5, 3600, 60); return true;
    case 'perCorrect': S.cfg.perCorrect = clampInt(v, 0, 1e6, 500); return true;
    case 'finalSecs': S.cfg.finalSecs = clampInt(v, 5, 3600, 120); return true;
    case 'answerSecs': S.cfg.answerSecs = clampInt(v, 2, 60, 5); return true;
    case 'offer': {
      const k = String(d.k);
      if (!(k in ROW)) return false;
      S.board.offer[k] = clampInt(v, -1e9, 1e9, 0);
      if (S.board.start === k) S.board.amt = S.board.offer[k];
      return true;
    }
    case 'raw': {
      const k = String(d.k);
      if (!['cash', 'board', 'final'].includes(k)) return false;
      S.raw[k] = clip(v, 100000);
      return true;
    }
  }
  return false;
}

/* Head to head: the first answer starts the clock for the other side. */
function afterPick(side) {
  const b = S.board, other = side === 'p' ? 'c' : 'p';
  if (b.pick[other] == null) { if (!b.cd) b.cd = { who: other, left: S.cfg.answerSecs || 5, running: true }; }
  else b.cd = null;
}

/* One host action. Returns true when the state changed. */
function act(a, d) {
  const i = parseInt(d.i, 10), v = d.v;
  const b = S.board, f = S.final, c = S.cash;
  let q;
  switch (a) {
    case 'toTable': S.phase = 'table'; c.running = false; f.running = false; return true;
    case 'edit': return edit(d);
    case 'photo': return setPhoto(d.k, d.v);
    case 'photoClear': { const k = String(d.v); if (!IMG_KEYS.includes(k) || !S.imgs[k]) return false; delete S.imgs[k]; return true; }
    case 'revOffer': if (v !== 'hi' && v !== 'lo') return false; b.show[v] = !b.show[v]; return true;
    case 'negOffer': if (v !== 'hi' && v !== 'lo') return false; b.offer[v] = -b.offer[v]; if (b.start === v) b.amt = b.offer[v]; return true;
    case 'saveQ': S.qs = parseAll(S.raw); return true;
    case 'sample': S.raw = Object.assign({}, SAMPLE); S.qs = parseAll(S.raw); return true;
    case 'reset': { const n = mk(); n.v = S.v; S = n; return true; }

    case 'cashStart':
      if (!pi(i)) return false;
      S.sel = i; S.cash = { left: S.cfg.cashSecs, running: false, money: 0, qi: S.ptr.cash, rev: null, done: false };
      S.phase = 'cash'; return true;
    case 'boardStart':
      if (!pi(i)) return false;
      S.sel = i; S.board = mkBoardFor(S, i); S.phase = 'board'; return true;
    case 'finalStart': S.final = mkFinal(S); S.phase = 'final'; return true;

    /* cash builder */
    case 'cashToggle': if (!c.done && c.left > 0) { c.running = !c.running; return true; } return false;
    case 'cashOk': case 'cashBad':
      if (!c.running || c.rev || c.done) return false;
      q = curQ('cash'); c.rev = { ok: a === 'cashOk', a: q ? q.a : '' };
      if (a === 'cashOk') c.money += S.cfg.perCorrect;
      advance('cash', false); return true;
    case 'cashReset': S.cash = { left: S.cfg.cashSecs, running: false, money: 0, qi: c.qi, rev: null, done: false }; return true;
    case 'cashSave': S.players[S.sel].cb = c.money; S.ptr.cash = c.qi + (c.rev ? 1 : 0); S.phase = 'table'; c.running = false; return true;

    /* head to head: offer, question, choices, player pick, correct answer, chaser pick */
    case 'offer':
      if (b.started || !(v in ROW)) return false;
      b.start = v; b.prow = ROW[v]; b.amt = b.offer[v]; if (v === 'hi' || v === 'lo') b.show[v] = true; return true;
    case 'bq': if (!b.start || b.result) return false; b.shown.q = true; b.started = true; return true;
    case 'bc': if (!b.shown.q) return false; b.shown.c = true; return true;
    case 'pickP': { const n = parseInt(v, 10); if (b.rev.p || !b.shown.c || !(n >= 0 && n <= 2)) return false; b.pick.p = n; afterPick('p'); return true; }
    case 'pickC': { const n = parseInt(v, 10); if (b.rev.c || !b.shown.c || !(n >= 0 && n <= 2)) return false; b.pick.c = n; afterPick('c'); return true; }
    case 'revP': if (b.rev.p || b.pick.p == null || b.pick.c == null || b.cd || !b.shown.c) return false; b.rev.p = true; return true;
    case 'revA':
      if (!b.rev.p || b.rev.a) return false;
      q = curQ('board'); b.rev.a = true;
      if (q && b.pick.p === q.c) { b.prow = Math.min(HOME, b.prow + 1); if (b.prow >= HOME) b.result = 'home'; }
      return true;
    case 'revC':
      if (!b.rev.a || b.rev.c || b.pick.c == null) return false;
      q = curQ('board'); b.rev.c = true;
      if (q && b.pick.c === q.c) { b.crow = Math.min(b.prow, b.crow + 1); if (!b.result && b.crow >= b.prow) b.result = 'caught'; }
      return true;
    case 'bnext':
      if (b.result || !(b.rev.p && b.rev.a && b.rev.c)) return false;
      b.qi++; b.shown = { q: false, c: false }; b.pick = { p: null, c: null }; b.rev = { p: false, a: false, c: false }; b.cd = null; return true;
    case 'boardSave': {
      const pl = S.players[S.sel];
      if (b.result === 'home') { pl.m = b.amt; pl.out = false; pl.played = true; } else if (b.result === 'caught') { pl.out = true; pl.m = 0; pl.played = true; }
      S.ptr.board = b.qi + 1; S.phase = 'table'; return true;
    }

    /* final chase */
    case 'fround':
      if (v !== 'players' && v !== 'chaser') return false;
      f.round = v; f.left = S.cfg.finalSecs; f.running = false; f.rev = null; f.push = false; f.call = null; f.over = null; f.rdone = false; f.cc = 0;
      if (v === 'players') f.pc = 0;
      return true;
    case 'ftoggle': if (!f.round || f.over || f.left <= 0 || f.push || f.rev) return false; f.running = !f.running; return true;
    case 'fok': case 'fbad': {
      if (!f.round || !f.running || f.rev || f.push || f.over) return false;
      q = curQ('final');
      const ok = a === 'fok', ans = q ? q.a : '';
      if (f.round === 'players') { f.call = null; f.rev = { ok, a: ans }; if (ok) f.pc++; advance('final', false); return true; }
      if (ok) {
        f.cc++; f.rev = { ok: true, a: ans };
        if (f.cc >= f.pc) { f.over = 'lose'; f.running = false; return true; }
        advance('final', false); return true;
      }
      f.running = false; f.push = true; return true;
    }
    case 'fpush':
      if (!f.push || (v !== 'ok' && v !== 'bad')) return false;
      q = curQ('final'); f.push = false;
      if (v === 'ok') f.cc = Math.max(0, f.cc - 1);
      f.rev = { ok: v === 'ok', a: q ? q.a : '' };
      advance('final', true); return true;
    case 'fcall':
      if (f.round !== 'players' || !pi(i) || S.players[i].out || f.over) return false;
      f.call = (f.call === i) ? null : i; return true;
    case 'fsave': S.ptr.final = f.qi + 1; S.phase = 'table'; f.running = false; return true;
  }
  return false;
}

/* ---------- clients and what each may see ---------- */
const clients = new Map();
const tokens = new Set();
let nextId = 1;

function viewOf(cl) {
  if (cl.role === 'host') return 'host';
  if (cl.role === 'chaser') return 'chaser';
  if (cl.role === 'audience') return 'audience';
  if (cl.role === 'player') return 'player';
  const p = S.players[cl.idx];
  if (!p) return 'audience';
  if ((S.phase === 'cash' || S.phase === 'board') && S.sel === cl.idx) return 'player';
  if (S.phase === 'final' && !p.out) return 'player';
  return 'audience';
}
function boardLock(b) {
  return {
    p: !!(b.shown.c && b.pick.p != null && !b.rev.p),
    c: !!(b.shown.c && b.pick.c != null && !b.rev.c)
  };
}
function pubRev(r) { return r ? { ok: r.ok, a: r.a } : null; }
function onlineInfo() {
  const o = { host: 0, player: 0, chaser: 0, audience: 0, c: S.players.map(() => false) };
  for (const cl of clients.values()) {
    if (cl.role === 'contestant') { if (cl.idx >= 0 && cl.idx < o.c.length) o.c[cl.idx] = true; }
    else o[cl.role]++;
  }
  return o;
}
function stateFor(cl) {
  const vw = viewOf(cl), b = S.board, f = S.final;
  const out = {
    v: S.v, phase: S.phase, sel: S.sel, cfg: Object.assign({}, S.cfg), chaser: S.chaser,
    players: S.players.map((p, i) => ({ n: p.n, cb: p.cb, m: p.m, played: p.played, out: p.out, img: imgHash('p' + i) })),
    chaserImg: imgHash('chaser')
  };
  if (vw === 'host') {
    out.raw = S.raw;
    out.counts = { cash: S.qs.cash.length, board: S.qs.board.length, final: S.qs.final.length };
    out.online = onlineInfo();
    out.cash = S.cash;
    out.board = Object.assign({}, b, { lock: boardLock(b), to: { p: b.pick.p === -1, c: b.pick.c === -1 } });
    out.final = f;
    out.cur = { cash: curQ('cash'), board: curQ('board'), final: curQ('final') };
    return out;
  }
  /* Everyone else: nothing hidden. Picks and the correct answer appear only once revealed. */
  out.cash = { left: S.cash.left, running: S.cash.running, money: S.cash.money, rev: pubRev(S.cash.rev), done: S.cash.done };
  out.board = {
    start: b.start, prow: b.prow, crow: b.crow, qi: b.qi, offer: { hi: (b.show.hi || b.start === 'hi') ? b.offer.hi : null, mid: b.offer.mid, lo: (b.show.lo || b.start === 'lo') ? b.offer.lo : null },
    show: b.show, amt: b.amt, shown: b.shown,
    rev: b.rev, result: b.result, started: b.started,
    pick: { p: b.rev.p ? b.pick.p : null, c: b.rev.c ? b.pick.c : null },
    lock: boardLock(b), to: { p: b.pick.p === -1, c: b.pick.c === -1 },
    cd: b.cd ? { who: b.cd.who, left: b.cd.left, running: b.cd.running } : null,
    mine: vw === 'chaser' ? b.pick.c : vw === 'player' ? b.pick.p : null
  };
  out.final = {
    round: f.round, left: f.left, running: f.running, pc: f.pc, cc: f.cc, call: f.call,
    push: f.push, over: f.over, rdone: f.rdone, rev: pubRev(f.rev)
  };
  out.cur = { cash: null, board: null, final: null };
  if (vw === 'audience') {
    const cq = curQ('cash'), fq = curQ('final');
    if (cq) out.cur.cash = { q: cq.q };
    if (fq) out.cur.final = { q: fq.q };
  }
  const bq = curQ('board');
  if (bq && b.shown.q) {
    out.cur.board = { q: bq.q };
    if (b.shown.c) out.cur.board.ch = bq.ch;
    if (b.rev.a) out.cur.board.c = bq.c;
  }
  return out;
}

function sse(cl, ev, data) {
  try { cl.res.write('event: ' + ev + '\ndata: ' + JSON.stringify(data) + '\n\n'); } catch (e) { /* client gone */ }
}
function pushState(cl) { sse(cl, 'state', { view: viewOf(cl), s: stateFor(cl) }); }
function broadcast(exceptId) { for (const cl of clients.values()) if (cl.id !== exceptId) pushState(cl); }
function pushHosts() { for (const cl of clients.values()) if (cl.role === 'host') pushState(cl); }
function commit(exceptId) { S.v++; scheduleSave(); broadcast(exceptId); }

/* ---------- the clock ---------- */
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now(), dt = (now - lastTick) / 1000;
  lastTick = now;
  const cd = S.phase === 'board' ? S.board.cd : null;
  if (cd && cd.running) {
    const was = Math.ceil(cd.left);
    cd.left = Math.max(0, cd.left - dt);
    if (cd.left <= 0) {
      if (S.board.pick[cd.who] == null) S.board.pick[cd.who] = -1;
      S.board.cd = null;
      commit();
    } else if (Math.ceil(cd.left) !== was) {
      for (const cl of clients.values()) sse(cl, 'tick', { p: 'board', left: cd.left });
    }
    return;
  }
  const o = S.phase === 'cash' ? S.cash : S.phase === 'final' ? S.final : null;
  if (!o || !o.running) return;
  const before = Math.ceil(o.left);
  o.left = Math.max(0, o.left - dt);
  if (o.left <= 0) {
    o.running = false;
    if (S.phase === 'cash') o.done = true;
    else { o.rdone = true; if (o.round === 'chaser') o.over = o.cc < o.pc ? 'win' : 'lose'; }
    commit();
    return;
  }
  if (Math.ceil(o.left) !== before) {
    for (const cl of clients.values()) sse(cl, 'tick', { p: S.phase, left: o.left });
    scheduleSave();
  }
}, 200);
setInterval(() => { for (const cl of clients.values()) { try { cl.res.write(':ka\n\n'); } catch (e) { /* ignore */ } } }, 15000);

/* ---------- http ---------- */
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'"
};
function json(res, code, obj) {
  res.writeHead(code, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, SECURITY));
  res.end(JSON.stringify(obj));
}
function readBody(req, res, fn) {
  let size = 0; const chunks = [];
  req.on('data', ch => {
    size += ch.length;
    if (size > 400000) { json(res, 413, { error: 'Too large' }); req.destroy(); return; }
    chunks.push(ch);
  });
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return json(res, 400, { error: 'Bad JSON' }); }
    if (!body || typeof body !== 'object') body = {};
    try { fn(body); } catch (e) { console.error(e); json(res, 500, { error: 'Server error' }); }
  });
}
function clientIp(req) { return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?'; }

const fails = new Map();
function login(req, res, body) {
  const key = clientIp(req), now = Date.now();
  const f = fails.get(key) || { n: 0, t: now };
  if (now - f.t > 60000) { f.n = 0; f.t = now; }
  if (f.n >= 5) return json(res, 429, { error: 'Too many attempts. Wait a minute and try again.' });
  const a = Buffer.from(String(body.password || '')), b = Buffer.from(HOST_PASSWORD);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) { f.n++; fails.set(key, f); return json(res, 401, { error: 'Wrong password.' }); }
  const token = crypto.randomBytes(24).toString('hex');
  tokens.add(token);
  json(res, 200, { token });
}
function doAct(req, res, body) {
  if (!tokens.has(String(req.headers['x-token'] || ''))) return json(res, 401, { error: 'Not logged in' });
  const a = typeof body.a === 'string' ? body.a : '';
  const d = body.d && typeof body.d === 'object' ? body.d : {};
  const cid = String(req.headers['x-cid'] || '');
  const quiet = req.headers['x-quiet'] === '1';
  const changed = act(a, d);
  if (changed) commit(quiet ? cid : undefined);
  const out = { ok: true, changed };
  if (quiet) {
    const hc = clients.get(cid);
    out.state = stateFor(hc && hc.role === 'host' ? hc : { role: 'host', idx: -1 });
  }
  json(res, 200, out);
}
function doPick(req, res, body) {
  const cl = clients.get(String(body.cid || ''));
  const n = parseInt(body.v, 10), b = S.board;
  if (!cl) return json(res, 403, { error: 'Not connected' });
  const vw = viewOf(cl), side = vw === 'chaser' ? 'c' : vw === 'player' ? 'p' : null;
  if (!side || S.phase !== 'board' || !b.shown.c || b.result || b.rev[side] || b.pick[side] != null || !(n >= 0 && n <= 2)) return json(res, 409, { error: 'Answer not accepted' });
  b.pick[side] = n;
  afterPick(side);
  commit();
  json(res, 200, { ok: true });
}
const lastCall = new Map();
function doCall(req, res, body) {
  const cl = clients.get(String(body.cid || ''));
  const i = parseInt(body.i, 10);
  if (!cl || !(cl.role === 'player' || (cl.role === 'contestant' && cl.idx === i))) return json(res, 403, { error: 'Not allowed' });
  const now = Date.now();
  if (now - (lastCall.get(cl.id) || 0) < 300) return json(res, 429, { error: 'Slow down' });
  lastCall.set(cl.id, now);
  const changed = act('fcall', { i });
  if (changed) commit();
  json(res, 200, { ok: true, changed });
}
function events(req, res, u) {
  const role = u.searchParams.get('role');
  if (!['host', 'player', 'chaser', 'audience', 'contestant'].includes(role)) { res.writeHead(400, SECURITY); return res.end(); }
  if (role === 'host' && !tokens.has(u.searchParams.get('token') || '')) { res.writeHead(401, SECURITY); return res.end(); }
  let idx = -1;
  if (role === 'contestant') {
    idx = parseInt(u.searchParams.get('c'), 10);
    if (!pi(idx)) { res.writeHead(404, SECURITY); return res.end(); }
  }
  if (clients.size >= MAX_CLIENTS) { res.writeHead(503, SECURITY); return res.end(); }
  res.writeHead(200, Object.assign({
    'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive', 'x-accel-buffering': 'no'
  }, SECURITY));
  res.write('retry: 2000\n\n');
  const cl = { id: (nextId++) + crypto.randomBytes(4).toString('hex'), res, role, idx };
  clients.set(cl.id, cl);
  sse(cl, 'hello', { cid: cl.id });
  pushState(cl);
  if (role !== 'host') pushHosts();
  req.on('close', () => { clients.delete(cl.id); lastCall.delete(cl.id); pushHosts(); });
}

const server = http.createServer((req, res) => {
  let u;
  try { u = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400); return res.end(); }
  const p = u.pathname;
  if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
    if (!INDEX_FILE || !fs.existsSync(INDEX_FILE)) INDEX_FILE = findIndex();
    if (!INDEX_FILE) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('The page file index.html was not uploaded.\nPut index.html in a folder called "public" next to server.js (or right next to server.js), then deploy again.');
    }
    fs.readFile(INDEX_FILE, (err, buf) => {
      if (err) { res.writeHead(500, { 'content-type': 'text/plain' }); return res.end('Could not read index.html'); }
      res.writeHead(200, Object.assign({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, SECURITY));
      res.end(buf);
    });
    return;
  }
  if (req.method === 'GET' && p.startsWith('/img/')) {
    const k = p.slice(5), im = IMG_KEYS.includes(k) ? S.imgs[k] : null;
    if (!im) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('No picture'); }
    res.writeHead(200, { 'content-type': im.t, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
    return res.end(Buffer.from(im.b, 'base64'));
  }
  if (req.method === 'GET' && p === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (req.method === 'GET' && p === '/api/info') return json(res, 200, { players: S.players.map(x => x.n), chaser: S.chaser });
  if (req.method === 'GET' && p === '/api/events') return events(req, res, u);
  if (req.method === 'POST' && p === '/api/login') return readBody(req, res, body => login(req, res, body));
  if (req.method === 'POST' && p === '/api/act') return readBody(req, res, body => doAct(req, res, body));
  if (req.method === 'POST' && p === '/api/pick') return readBody(req, res, body => doPick(req, res, body));
  if (req.method === 'POST' && p === '/api/call') return readBody(req, res, body => doCall(req, res, body));
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

function shutdown() { saveNow(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, '0.0.0.0', () => {
  console.log('\nAnime Chase is running on port ' + PORT + '\n');
  if (INDEX_FILE) console.log('  Page file: ' + path.relative(__dirname, INDEX_FILE) + '\n');
  else console.log('  WARNING: index.html not found. Upload it inside a folder called "public" next to server.js.\n');
  console.log('  This computer:  http://localhost:' + PORT + '/#host');
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) console.log('  Same Wi-Fi:     http://' + n.address + ':' + PORT + '/#host');
  }
  if (passwordGenerated) console.log('\n  Host password for this run: ' + HOST_PASSWORD + '\n  (set the HOST_PASSWORD environment variable to choose your own)\n');
  else console.log('\n  Host password: taken from HOST_PASSWORD\n');
});
