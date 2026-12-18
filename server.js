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

/* ---------- built-in hard questions ---------- */
/* Quick-fire questions for the cash builder and final chase: [question, answer] */
const BANK_QA = [
  ["Who directed Neon Genesis Evangelion?", "Hideaki Anno"],
  ["Which studio produced the original Neon Genesis Evangelion TV series?", "Gainax"],
  ["In Neon Genesis Evangelion, what is the secret committee that controls NERV called?", "Seele"],
  ["In Neon Genesis Evangelion, who is the First Child?", "Rei Ayanami"],
  ["In Neon Genesis Evangelion, what is the catastrophe 15 years before the series called?", "Second Impact"],
  ["In Neon Genesis Evangelion, what is the name of Shinji's father?", "Gendo Ikari"],
  ["In Cowboy Bebop, who is Spike's former partner and rival in the Red Dragon Syndicate?", "Vicious"],
  ["In Cowboy Bebop, what was Jet Black's nickname as a police officer?", "The Black Dog"],
  ["In Cowboy Bebop, what is the name of the data dog?", "Ein"],
  ["What is Radical Edward's full self-given name in Cowboy Bebop?", "Edward Wong Hau Pepelu Tivrusky IV"],
  ["Which band performs Tank!, the opening theme of Cowboy Bebop?", "The Seatbelts"],
  ["In Serial Experiments Lain, what is the global network called?", "The Wired"],
  ["In Steins;Gate, what is Okabe's self-given mad scientist name?", "Hououin Kyouma"],
  ["In Steins;Gate, which organization does Okabe believe is controlling the world?", "SERN"],
  ["In Steins;Gate, what is the microwave time machine called?", "Phone Microwave"],
  ["In Code Geass, what is the name of the resistance group Lelouch founds?", "The Black Knights"],
  ["In Code Geass, what is the name of Lelouch's younger sister?", "Nunnally"],
  ["In Code Geass, what is the name of Suzaku's Knightmare Frame?", "Lancelot"],
  ["Who created the Gundam franchise?", "Yoshiyuki Tomino"],
  ["In Mobile Suit Gundam, who pilots the original Gundam?", "Amuro Ray"],
  ["Who created JoJo's Bizarre Adventure?", "Hirohiko Araki"],
  ["In JoJo's Bizarre Adventure, what is the name of Jotaro Kujo's Stand?", "Star Platinum"],
  ["In Dragon Ball Z, what is the name of Vegeta's father?", "King Vegeta"],
  ["In Dragon Ball Z, what is the name of Frieza's older brother?", "Cooler"],
  ["In Dragon Ball, what is Master Roshi's island home called?", "Kame House"],
  ["In Dragon Ball Z, what is the room where a year passes in a single day called?", "Hyperbolic Time Chamber"],
  ["In Dragon Ball Z, on which planet does Goku fight Frieza?", "Namek"],
  ["In Bleach, who captains the 11th Division during the Soul Society arc?", "Kenpachi Zaraki"],
  ["In Bleach, what is the name of Byakuya Kuchiki's Zanpakuto?", "Senbonzakura"],
  ["In Bleach, what is the name of Rukia Kuchiki's Zanpakuto?", "Sode no Shirayuki"],
  ["In Bleach, what are Soul Reapers who gained Hollow powers called?", "Visored"],
  ["In Bleach, what is the power stored in Orihime's hairpins called?", "Shun Shun Rikka"],
  ["In Naruto, what is the name of the elder toad sage who trains Naruto in Sage Mode?", "Fukasaku"],
  ["In Naruto, what is Orochimaru's body-swapping jutsu called?", "Living Corpse Reincarnation"],
  ["In Naruto, who is the jinchuriki of the Eight-Tails?", "Killer B"],
  ["In Naruto, who is Itachi Uchiha's partner in the Akatsuki?", "Kisame Hoshigaki"],
  ["In Naruto, what is the name of Kakashi's father?", "Sakumo Hatake"],
  ["In Naruto, what is the full name of the Fourth Hokage?", "Minato Namikaze"],
  ["In Attack on Titan, which Titan does Zeke Yeager hold?", "Beast Titan"],
  ["In Attack on Titan, which Titan does Reiner Braun hold?", "Armored Titan"],
  ["In Attack on Titan, what is the island where the walls stand called?", "Paradis"],
  ["In Attack on Titan, who first gained the power of the Titans?", "Ymir Fritz"],
  ["Who wrote Attack on Titan?", "Hajime Isayama"],
  ["Which studio animated Attack on Titan: The Final Season?", "MAPPA"],
  ["In Fullmetal Alchemist, who is Edward's automail mechanic?", "Winry Rockbell"],
  ["In Fullmetal Alchemist, what did Edward give up to bind Alphonse's soul to the armor?", "His right arm"],
  ["In Fullmetal Alchemist, what are Scar's people called?", "Ishvalans"],
  ["In Fullmetal Alchemist: Brotherhood, what is the creator of the homunculi called?", "Father"],
  ["In Death Note, which Shinigami follows Misa Amane?", "Rem"],
  ["In Death Note, what is Mello's real name?", "Mihael Keehl"],
  ["In Sailor Moon, what is the nickname of Usagi's daughter from the future?", "Chibiusa"],
  ["In Cardcaptor Sakura, what is the name of the guardian beast of the Clow Cards?", "Kerberos"],
  ["Which all-female manga group created Cardcaptor Sakura?", "CLAMP"],
  ["In Spirited Away, what is the name of the witch who runs the bathhouse?", "Yubaba"],
  ["In Princess Mononoke, what is the name of Lady Eboshi's town?", "Irontown"],
  ["In Castle in the Sky, what is the name of the flying castle?", "Laputa"],
  ["In My Neighbor Totoro, what are the names of the two sisters?", "Satsuki and Mei"],
  ["In Nausicaa of the Valley of the Wind, what are the giant insects called?", "Ohmu"],
  ["In Hunter x Hunter, what is Gon's Nen type?", "Enhancer"],
  ["In Hunter x Hunter, what is Hisoka's ability with the properties of rubber and gum called?", "Bungee Gum"],
  ["In Hunter x Hunter, who leads the Phantom Troupe?", "Chrollo Lucilfer"],
  ["In Hunter x Hunter, who is the youngest Zoldyck sibling?", "Kalluto"],
  ["Who created both Yu Yu Hakusho and Hunter x Hunter?", "Yoshihiro Togashi"],
  ["In Yu Yu Hakusho, what is Yusuke's finger-gun attack called?", "Spirit Gun"],
  ["In Demon Slayer, which demon killed Tanjiro's family?", "Muzan Kibutsuji"],
  ["In Demon Slayer, which breathing style does Zenitsu use?", "Thunder Breathing"],
  ["In Demon Slayer, which breathing style does Inosuke use?", "Beast Breathing"],
  ["In Demon Slayer, who is the Flame Hashira?", "Kyojuro Rengoku"],
  ["In Demon Slayer, which demon is Upper Moon One?", "Kokushibo"],
  ["In Jujutsu Kaisen, what is Sukuna's Domain Expansion called?", "Malevolent Shrine"],
  ["In Jujutsu Kaisen, what is Megumi Fushiguro's technique called?", "Ten Shadows Technique"],
  ["In Chainsaw Man, what is the name of Denji's devil dog?", "Pochita"],
  ["In My Hero Academia, what is All Might's Quirk called?", "One For All"],
  ["In My Hero Academia, what is Dabi's real name?", "Toya Todoroki"],
  ["In My Hero Academia, what is the name of Izuku's mother?", "Inko Midoriya"],
  ["In One Piece, what is the name of Zoro's black sword from Thriller Bark?", "Shusui"],
  ["In One Piece, what is Nico Robin's home island?", "Ohara"],
  ["In One Piece, what was the name of Brook's original crew?", "Rumbar Pirates"],
  ["In One Piece, where was Portgas D. Ace going to be executed?", "Marineford"],
  ["In One Piece, what is the true name of Luffy's Devil Fruit?", "Hito Hito no Mi, Model: Nika"],
  ["In One-Punch Man, what is the name of Saitama's cyborg disciple?", "Genos"],
  ["In Sword Art Online, what is Kirito's real name?", "Kazuto Kirigaya"],
  ["In Haikyu!!, which school does Shoyo Hinata play for?", "Karasuno High"],
  ["In Haikyu!!, who is Karasuno's genius setter?", "Tobio Kageyama"],
  ["In Slam Dunk, which high school does Hanamichi Sakuragi attend?", "Shohoku High"],
  ["In Kuroko's Basketball, what is the group of five prodigies called?", "Generation of Miracles"],
  ["In Your Lie in April, which instrument does Kaori play?", "Violin"],
  ["In Toradora!, what is Taiga's nickname?", "Palmtop Tiger"],
  ["In Ouran High School Host Club, who is the main character?", "Haruhi Fujioka"],
  ["In The Melancholy of Haruhi Suzumiya, what is Haruhi's club called?", "SOS Brigade"],
  ["In Mushishi, what is the name of the wandering main character?", "Ginko"],
  ["In Psycho-Pass, what is the gun that reads Crime Coefficients called?", "Dominator"],
  ["In Ergo Proxy, what is the name of the domed city?", "Romdeau"],
  ["In Samurai Champloo, who is Fuu searching for?", "The samurai who smells of sunflowers"],
  ["In Elfen Lied, what are the horned mutants called?", "Diclonius"],
  ["In Berserk, what is the mercenary band led by Griffith called?", "Band of the Hawk"],
  ["Who created Berserk?", "Kentaro Miura"],
  ["In Made in Abyss, what is the name of Riko's robot companion?", "Reg"],
  ["In Frieren: Beyond Journey's End, who was the hero of Frieren's old party?", "Himmel"],
  ["In Spy x Family, what is Yor Forger's assassin alias?", "Thorn Princess"],
  ["In Dr. Stone, what is Senku's surname?", "Ishigami"],
  ["In Black Clover, what is the name of the devil in Asta's grimoire?", "Liebe"],
  ["In Soul Eater, what is the full name of Maka's weapon partner?", "Soul Eater Evans"],
  ["In Gintama, what is Gintoki's odd-jobs business called?", "Yorozuya"],
  ["In Yu-Gi-Oh!, what is the name of the pharaoh whose spirit lives in the Millennium Puzzle?", "Atem"],
  ["In the Pokemon anime, what is Ash's hometown?", "Pallet Town"],
  ["Who directed the film Your Name?", "Makoto Shinkai"],
  ["Who directed the 1988 film Akira?", "Katsuhiro Otomo"],
  ["Which studio animated Mob Psycho 100?", "Bones"],
  ["Which studio animated the 2011 Hunter x Hunter series?", "Madhouse"],
  ["Who created both Monster and 20th Century Boys?", "Naoki Urasawa"]
];
/* Head-to-head questions: [question, correct, wrong, wrong] */
const BANK_BOARD = [
  ["Which studio animated the 1988 film Akira?", "Tokyo Movie Shinsha", "Studio Pierrot", "Gainax"],
  ["Who composed the music for Cowboy Bebop?", "Yoko Kanno", "Shiro Sagisu", "Kenji Kawai"],
  ["Who composed the score for Ghost in the Shell (1995)?", "Kenji Kawai", "Yoko Kanno", "Shiro Sagisu"],
  ["Who composed the music for most of Hayao Miyazaki's films?", "Joe Hisaishi", "Ryuichi Sakamoto", "Yuki Kajiura"],
  ["What is the model number of the original Gundam?", "RX-78-2", "MS-06S", "RX-93"],
  ["What is Spike Spiegel's ship called?", "Swordfish II", "Red Tail", "Hammerhead"],
  ["In Neon Genesis Evangelion, which Angel is Kaworu Nagisa?", "Tabris", "Sachiel", "Armisael"],
  ["What is NERV's supercomputer system called?", "Magi", "Seele", "Gehirn"],
  ["What is Yoshikage Kira's Stand?", "Killer Queen", "Crazy Diamond", "Heaven's Door"],
  ["What is Giorno Giovanna's Stand?", "Gold Experience", "Sticky Fingers", "Purple Haze"],
  ["What is the name of the Eternal Dragon of Namek?", "Porunga", "Shenron", "Super Shenron"],
  ["What is the name of Goku's father?", "Bardock", "Raditz", "Nappa"],
  ["What is Ichigo Kurosaki's Bankai called?", "Tensa Zangetsu", "Senbonzakura Kageyoshi", "Ryujin Jakka"],
  ["What is Satoru Gojo's Domain Expansion called?", "Unlimited Void", "Malevolent Shrine", "Chimera Shadow Garden"],
  ["In Chainsaw Man, which devil is Makima?", "Control Devil", "Gun Devil", "Darkness Devil"],
  ["Which Devil Fruit did Trafalgar Law eat?", "Op-Op Fruit", "Flame-Flame Fruit", "Smoke-Smoke Fruit"],
  ["What was Gol D. Roger's ship called?", "Oro Jackson", "Moby Dick", "Red Force"],
  ["What was Luffy's first bounty?", "30,000,000 Berries", "100,000,000 Berries", "50,000,000 Berries"],
  ["Which of One Piece's ancient weapons is a battleship?", "Pluton", "Poseidon", "Uranus"],
  ["Which of Kurapika's chains can take another person's Nen ability?", "Steal Chain", "Chain Jail", "Judgment Chain"],
  ["What is the name of the Chimera Ant King?", "Meruem", "Neferpitou", "Shaiapouf"],
  ["What is Killua Zoldyck's Nen type?", "Transmuter", "Enhancer", "Emitter"],
  ["What is Guts's giant sword called?", "Dragon Slayer", "Dragon Fang", "Wyvern Edge"],
  ["In Vinland Saga, who is Thorfinn's father?", "Thors", "Askeladd", "Thorkell"],
  ["In Mob Psycho 100, who is Mob's self-proclaimed mentor?", "Reigen Arataka", "Dimple", "Teruki Hanazawa"],
  ["Who created One-Punch Man?", "ONE", "Yusuke Murata", "Kentaro Miura"],
  ["What type of kagune does Ken Kaneki have?", "Rinkaku", "Ukaku", "Koukaku"],
  ["In Re:Zero, what is Subaru's ability called?", "Return by Death", "Rewind Fate", "Time Leap Curse"],
  ["In Akira, which of Kaneda's friends gains psychic powers?", "Tetsuo Shima", "Takashi", "Masaru"],
  ["What is Vash the Stampede's bounty?", "60 billion double dollars", "6 billion double dollars", "600 million double dollars"],
  ["Which studio produced Cowboy Bebop?", "Sunrise", "Bones", "Madhouse"],
  ["Which studio animated Demon Slayer?", "Ufotable", "MAPPA", "Wit Studio"],
  ["Which studio animated the first three seasons of Attack on Titan?", "Wit Studio", "MAPPA", "Production I.G"],
  ["Who directed Perfect Blue?", "Satoshi Kon", "Mamoru Hosoda", "Hideaki Anno"],
  ["In Perfect Blue, which pop group does Mima leave?", "CHAM!", "Rouge", "Pop Stars"],
  ["In Monster, which doctor saves Johan's life?", "Kenzo Tenma", "Heinrich Lunge", "Wolfgang Grimmer"],
  ["Whose Death Note did Misa Amane receive?", "Gelus", "Ryuk", "Sidoh"],
  ["What is L's real name in Death Note?", "L Lawliet", "Lind L. Tailor", "Quillsh Wammy"],
  ["What is Near's real name in Death Note?", "Nate River", "Mihael Keehl", "Quillsh Wammy"],
  ["In Fullmetal Alchemist, which country is Ling Yao from?", "Xing", "Drachma", "Creta"],
  ["In Fairy Tail, who is Natsu's adoptive dragon father?", "Igneel", "Acnologia", "Grandeeney"],
  ["In Spy x Family, what is Loid Forger's codename?", "Twilight", "Nightfall", "Daybreak"],
  ["In Kill la Kill, what is Ryuko's sentient uniform called?", "Senketsu", "Junketsu", "Shinra-Koketsu"],
  ["In Gurren Lagann, what is Simon's mecha called?", "Lagann", "Gurren", "Arc-Gurren"],
  ["Which sword does Kisame Hoshigaki wield?", "Samehada", "Kubikiribocho", "Hiramekarei"],
  ["In Initial D, what car does Takumi drive?", "Toyota AE86", "Mazda RX-7 FD", "Nissan Skyline GT-R"],
  ["In Spirited Away, what is Haku's true identity?", "Kohaku River", "Sumida River", "Tama River"],
  ["In Howl's Moving Castle, what is the fire demon called?", "Calcifer", "Turnip Head", "Heen"],
  ["Which was the first Studio Ghibli film to win the Academy Award for Best Animated Feature?", "Spirited Away", "Princess Mononoke", "Howl's Moving Castle"],
  ["Who directed Ghost in the Shell (1995)?", "Mamoru Oshii", "Katsuhiro Otomo", "Shinichiro Watanabe"]
];

/* ---------- question queue: never repeats, refills itself ---------- */
const DEFAULT_TOPIC = 'anime and manga';
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const API_BASE = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
const API_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_BASE = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const GROQ_KEY = process.env.GROQ_API_KEY || '';
const GROQ_BASE = (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
/* which generators write new questions, in order: Gemini, then Claude, then Groq (only those with a key).
   QUESTION_GENERATOR puts one first. When one hits its limit it rests and the next takes over. */
const PROVIDERS = (() => {
  const have = { gemini: !!GEMINI_KEY, claude: !!API_KEY, groq: !!GROQ_KEY };
  const order = ['gemini', 'claude', 'groq'];
  const want = String(process.env.QUESTION_GENERATOR || '').toLowerCase();
  if (have[want]) order.unshift(want);
  return [...new Set(order)].filter(x => have[x]);
})();
const PROVIDER = PROVIDERS[0] || '';
const PROV_NAME = { gemini: 'Gemini', claude: 'Claude', groq: 'Groq' };
const PROV_MODEL = { gemini: GEMINI_MODEL, claude: API_MODEL, groq: GROQ_MODEL };
const provRest = {};   /* provider -> time it can be tried again */
const provWhy = {};
const GEN_ON = PROVIDERS.length > 0;
/* the host can switch AI writing off during the show; GEN_ON only says whether a generator is set up */
function genActive() { return GEN_ON && S.cfg.ai !== false; }
const GEN_LABEL = PROVIDERS.map(x => PROV_NAME[x] + ' (' + PROV_MODEL[x] + ')').join(', then ');
function genLabelNow() {
  const now = Date.now();
  return PROVIDERS.map(x => {
    const rest = provRest[x] && provRest[x] > now;
    const mins = rest ? Math.max(1, Math.ceil((provRest[x] - now) / 60000)) : 0;
    return PROV_NAME[x] + ' (' + PROV_MODEL[x] + ')' + (rest ? ' resting for another ' + mins + ' min' + (provWhy[x] ? ' (' + provWhy[x] + ')' : '') : '');
  }).join(', then ');
}
const KINDS = ['cash', 'board', 'final'];
const TARGET = { cash: 24, board: 10, final: 24 };
const LOW = { cash: 20, board: 8, final: 20 };
const GTARGET = { cash: 16, board: 8 };
const GLOW = { cash: 12, board: 6 };
let seenSet = new Set();
const genBusy = {};
let genBackoff = 0;

const newId = () => crypto.randomBytes(5).toString('hex');
function qKey(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function markSeen(q) {
  const k = qKey(q);
  if (!k || seenSet.has(k)) return;
  seenSet.add(k); S.seen.push(k);
  if (S.seen.length > 20000) seenSet.delete(S.seen.shift());
}
function unSeen(q) {
  const k = qKey(q);
  if (!seenSet.has(k)) return;
  seenSet.delete(k);
  const i = S.seen.lastIndexOf(k);
  if (i >= 0) S.seen.splice(i, 1);
}
/* every queue: the general one (key '') and one per contestant topic */
function allLists() {
  const out = [];
  for (const k of KINDS) out.push([k, '', S.q[k]]);
  for (const k of KINDS) out.push([k, 'r', S.rq[k]]);
  for (const k of KINDS) out.push([k, 'own', S.own[k]]);
  for (const g of Object.keys(S.gq)) for (const k of Object.keys(S.gq[g])) out.push([k, g, S.gq[g][k]]);
  return out;
}
/* clear: forget every question asked so far, except those still waiting in the queues */
function rebuildSeen(clear) {
  if (clear) S.seen = [];
  seenSet = new Set(S.seen);
  for (const [, , l] of allLists()) for (const it of l) markSeen(it.q);
}
function qaItem(q, a, note, src) { return { id: newId(), q, a, note: note || '', src }; }
function boardItem(q, right, w1, w2, note, src) {
  const o = shuffle([{ t: right, c: 1 }, { t: w1, c: 0 }, { t: w2, c: 0 }]);
  return { id: newId(), q, ch: o.map(x => x.t), c: o.findIndex(x => x.c), note: note || '', src };
}

/* topics: a contestant's topic, or the general topic; several can be separated by commas */
function topicOf(gk) { return gk ? (S.gtext[gk] || gk) : (S.cfg.topic || DEFAULT_TOPIC); }
function isDefaultTopic(t) { return qKey(t) === qKey(DEFAULT_TOPIC) || qKey(t) === 'anime' || qKey(t) === ''; }
function phrases(t) { return String(t).split(',').map(qKey).filter(x => x.length >= 2); }
function matches(entry, ph) {
  if (!ph) return true;
  const hay = ' ' + qKey(entry.join(' ')) + ' ';
  return ph.some(p => hay.includes(' ' + p + ' ') || hay.includes(' ' + p));
}
function filterFor(gk) { const t = topicOf(gk); return isDefaultTopic(t) ? null : phrases(t); }
function genreKeyOf(i) { const p = S.players[i]; return p && p.genre ? qKey(p.genre) : ''; }
/* which queue a round draws from: the contestant's topic in their own cash builder and head-to-head */
function qlist(kind, gk) {
  if (!gk) return S.q[kind];
  if (gk === 'r') return S.rq[kind];
  if (gk === 'own') return S.own[kind];
  if (!S.gq[gk]) S.gq[gk] = { cash: [], board: [] };
  if (!S.gq[gk][kind]) S.gq[gk][kind] = [];
  return S.gq[gk][kind];
}

function bankLeft() {
  return {
    qa: BANK_QA.filter(x => !seenSet.has(qKey(x[0]))).length,
    board: BANK_BOARD.filter(x => !seenSet.has(qKey(x[0]))).length
  };
}
/* quick-fire questions (cash builder, final chase) must be quick to read aloud; head-to-head ones may be long */
const QA_MAX_WORDS = 16, QA_MAX_CHARS = 100;
function shortQ(q) { q = String(q || '').trim(); return q.length <= QA_MAX_CHARS && q.split(/\s+/).length <= QA_MAX_WORDS; }
function keepQA(it) { return !it || it.src === 'own' || it.edited || shortQ(it.q); }
function shortTitle(t) { const x = String(t || '').split(/:\s+|\s+-\s+/)[0].trim(); return x.length >= 3 ? x : String(t || ''); }
function bankNext(kind, ph) {
  const pool = kind === 'board' ? BANK_BOARD : BANK_QA;
  const fresh = pool.filter(x => !seenSet.has(qKey(x[0])) && matches(x, ph) && (kind === 'board' || shortQ(x[0])));
  if (!fresh.length) return null;
  const x = fresh[Math.floor(Math.random() * fresh.length)];
  markSeen(x[0]);
  return kind === 'board' ? boardItem(x[0], x[1], x[2], x[3], '', 'bank') : qaItem(x[0], x[1], '', 'bank');
}
/* last resort so a round never runs dry: reuse an older built-in question */
function recycle(kind, qq) {
  const pool = kind === 'board' ? BANK_BOARD : BANK_QA;
  const queued = new Set();
  for (const [, , l] of allLists()) for (const it of l) queued.add(qKey(it.q));
  const cands = pool.filter(x => !queued.has(qKey(x[0])) && (kind === 'board' || shortQ(x[0])));
  if (!cands.length) return;
  const x = cands[Math.floor(Math.random() * cands.length)];
  qq.push(kind === 'board' ? boardItem(x[0], x[1], x[2], x[3], '', 'bank') : qaItem(x[0], x[1], '', 'bank'));
  S.gen.warn = 'Fresh questions ran out, so an older one is being reused. Add your own, turn on the question generator, or press "Allow used questions again".';
}
function refill(kind, gk) {
  gk = gk || '';
  if (gk === 'own') return;
  if (gk === 'r') { if (kind !== 'board') { const rq = S.rq[kind]; for (let i = rq.length - 1; i >= 1; i--) if (!keepQA(rq[i])) rq.splice(i, 1); } return refillRound(kind); }
  const qq = qlist(kind, gk), ph = filterFor(gk);
  if (kind !== 'board') for (let i = qq.length - 1; i >= 1; i--) if (!keepQA(qq[i])) { unSeen(qq[i].q); qq.splice(i, 1); }
  const target = gk ? GTARGET[kind] : TARGET[kind], low = gk ? GLOW[kind] : LOW[kind];
  while (qq.length < target) { const it = bankNext(kind, ph); if (!it) break; qq.push(it); }
  if (genActive() && qq.length < low) generate(kind, false, gk);
  if (!qq.length && !genBusy[gk + '|' + kind]) {
    /* nothing matches the topic and nothing is being written: mix in other questions rather than stall */
    const it = ph ? bankNext(kind, null) : null;
    if (it) {
      qq.push(it);
      S.gen.warn = 'Not enough questions match "' + topicOf(gk) + '", so other anime questions are being mixed in. Turn on the question generator for endless questions on any topic.';
    } else recycle(kind, qq);
  }
}
function usedKeys() { return new Set(); }
function refillAll() {
  for (const k of KINDS) refill(k, '');
  roundsChanged();
}
function nextQ(kind) {
  if (ownHead(kind)) S.own[kind].shift();
  else { const gk = curKey(kind); qlist(kind, gk).shift(); refill(kind, gk); }
  for (const it of S.own[kind]) delete it.wait;
}
/* ---------- your own questions: always asked next, in any round ----------
   A question added while another is on screen waits ("wait") until that one is done. */
function ownHead(kind) { const o = S.own[kind]; return (S.phase === kind && o.length && !o[0].wait) ? o[0] : null; }
function curQ(kind) { return ownHead(kind) || qlist(kind, curKey(kind))[0] || null; }
function setAI(on) {
  on = !!on;
  if (S.cfg.ai === on) return false;
  S.cfg.ai = on;
  for (const k of KINDS) {
    const l = S.q[k];
    if (!on) {
      /* keep AI-written questions aside (not wasted), except the one on screen */
      const from = S.phase === k ? 1 : 0;   /* the question on screen stays */
      for (let i = l.length - 1; i >= from; i--) if (l[i].src === 'ai') S.aiHold[k].unshift(l.splice(i, 1)[0]);
    } else if (S.aiHold[k].length) { l.push(...S.aiHold[k]); S.aiHold[k] = []; }
  }
  /* rebuild list rounds: story questions go back to their stock */
  S.rq.sig = {};
  if (!on) for (const k of KINDS) for (let i = S.rq[k].length - 1; i >= (S.phase === k ? 1 : 0); i--) { const it = S.rq[k][i]; if (it.story && it.al && S.al[it.al] && S.al[it.al].story) { unSeen(it.q); S.al[it.al].story[it.ch ? 'board' : 'qa'].unshift(it); S.rq[k].splice(i, 1); } }
  refillAll();
  if (on) for (const slot of AL_SLOTS) storySoon(slot);
  return true;
}
/* when leaving a round, the question on screen counts as used */
function retire() {
  const c = S.cash, b = S.board, f = S.final;
  if (S.phase === 'cash' && (c.rev || c.left < S.cfg.cashSecs)) nextQ('cash');
  if (S.phase === 'board' && b.shown.q) nextQ('board');
  if (S.phase === 'final' && (f.rev || f.push || (f.round && f.left < S.cfg.finalSecs))) nextQ('final');
}
function resetVotes(b) { b.votes = {}; b.pred = false; }
function skipQ(k) {
  const l = qlist(k, curKey(k));
  if (!ownHead(k) && (!l || !l.length)) return false;
  if (k === 'cash') { if (S.cash.rev) return false; }
  else if (k === 'final') { if (S.final.rev || S.final.push) return false; }
  else {
    const b = S.board;
    if (b.rev.p) return false;
    b.shown = { q: false, c: false }; b.pick = { p: null, c: null }; b.cd = null; b.qi++; resetVotes(b);
  }
  nextQ(k);
  return true;
}
function findQ(id) {
  for (const [k, g, l] of allLists()) { const i = l.findIndex(x => x.id === id); if (i >= 0) return { k, g, l, i, it: l[i] }; }
  return null;
}
function editQ(d) {
  const f = findQ(String(d.id));
  if (!f) return false;
  const it = f.it, k = f.k;
  const x = String(d.x), val = clip(d.v, 300).trim();
  if (x === 'q') { if (!val) return false; it.q = val; markSeen(val); it.edited = 1; }
  else if (x === 'a' && k !== 'board') { if (!val) return false; it.a = val; }
  else if (k === 'board' && /^ch[0-2]$/.test(x)) { if (!val) return false; it.ch[Number(x[2])] = val; }
  else if (k === 'board' && x === 'c') { const n = parseInt(d.v, 10); if (!(n >= 0 && n <= 2)) return false; it.c = n; }
  else return false;
  it.src = it.src === 'own' ? 'own' : it.src.replace(/-edited$/, '') + '-edited';
  return true;
}
function delQ(k, id) {
  const f = findQ(String(id));
  if (!f) return false;
  if (f.g === 'own') { if (curQ(f.k) === f.it) return false; f.l.splice(f.i, 1); return true; }
  if (f.i === 0 && S.phase === f.k && curKey(f.k) === f.g && !ownHead(f.k)) return false;
  f.l.splice(f.i, 1);
  refill(f.k, f.g);
  return true;
}
/* your own questions go to their own queue and are asked next in any round of that kind */
function addQ(k, text) {
  if (!KINDS.includes(k)) return false;
  const items = (k === 'board'
    ? parseBoard(clip(text, 60000)).map(x => ({ id: newId(), q: x.q, ch: x.ch, c: x.c, note: '', src: 'own' }))
    : parseQA(clip(text, 60000)).filter(x => x.a).map(x => qaItem(x.q, x.a, '', 'own'))).slice(0, 200);
  if (!items.length) return false;
  /* during that round, a question is already on screen: these come right after it */
  const wait = S.phase === k && !!curQ(k);
  items.forEach(x => { markSeen(x.q); if (wait) x.wait = 1; });
  S.own[k].push(...items);
  return true;
}
/* drop queued questions that no longer fit; built-in ones go back to the pool */
function dropList(l, keepHead) {
  const keep = [];
  l.forEach((it, n) => {
    if (it.src === 'own' || (keepHead && n === 0)) keep.push(it);
    else if (it.src === 'bank') unSeen(it.q);
  });
  l.length = 0; l.push(...keep);
}
function setGenre(i, text) {
  const p = S.players[i], old = genreKeyOf(i);
  p.genre = clip(text, 80).trim();
  const nk = genreKeyOf(i);
  if (nk) S.gtext[nk] = p.genre;
  if (old && old !== nk && !usedKeys().has(old) && S.gq[old]) {
    for (const k of Object.keys(S.gq[old])) {
      const active = S.phase === k && S.sel === i;
      dropList(S.gq[old][k], false);
      S.q[k].splice(active ? 1 : 0, 0, ...S.gq[old][k]); /* keep the host's own questions */
    }
    delete S.gq[old]; delete S.gtext[old];
  }
  S.gen.warn = '';
  if (nk) { refill('cash', nk); refill('board', nk); }
  return true;
}

/* ---------- AniList: questions built from each person's own anime list ---------- */
const ANILIST_URL = process.env.ANILIST_URL || 'https://graphql.anilist.co';
const AL_SLOTS = ['p0', 'p1', 'p2', 'p3', 'chaser'];
const AL_GAP = Number(process.env.ANILIST_GAP_MS || 2200); /* AniList allows about 30 requests a minute */
/* every title on a list is kept (for story questions); a random 300 of them get full details (characters, staff) */
const AL_MAX = 300, AL_DETAIL = 300, AL_TITLES = 3000;
let alNext = 0;
const alWait = ms => new Promise(r => setTimeout(r, ms));
async function alQuery(query, variables) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    if (alNext > now) await alWait(alNext - now);
    alNext = Math.max(Date.now(), alNext) + AL_GAP;
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 30000);
    let r, j;
    try {
      r = await fetch(ANILIST_URL, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query, variables }) });
      j = await r.json().catch(() => ({}));
    } finally { clearTimeout(tm); }
    if (r.status === 429) { await alWait((Number(r.headers.get('retry-after')) || 30) * 1000); continue; }
    if (j && Array.isArray(j.errors) && j.errors.length) {
      const m = String(j.errors[0].message || 'AniList error');
      if (/private/i.test(m)) throw new Error('this AniList profile is private: make it public in AniList settings');
      if (j.errors[0].status === 404 || /not found/i.test(m)) throw new Error('no AniList user with that name');
      throw new Error(m);
    }
    if (!r.ok) throw new Error('AniList answered ' + r.status);
    return j.data || {};
  }
  throw new Error('AniList is busy, try again in a minute');
}
const AL_LIST_Q = 'query ($u: String) { MediaListCollection(userName: $u, type: ANIME, status_in: [COMPLETED, CURRENT, REPEATING, PAUSED]) { lists { entries { score status media { id title { romaji english } startDate { year } season seasonYear episodes format source studios(isMain: true) { nodes { name } } } } } } }';
const AL_DETAIL_Q = 'query ($ids: [Int]) { Page(perPage: 25) { media(id_in: $ids, type: ANIME) { id staff(perPage: 12, sort: [RELEVANCE]) { edges { role node { name { full } } } } characters(perPage: 8, sort: [ROLE, RELEVANCE]) { edges { role node { name { full first last native alternative } description } voiceActors(language: JAPANESE, sort: [RELEVANCE]) { name { full } } } } } } }';
function alSlotName(slot) { return slot === 'chaser' ? S.chaser : ((S.players[Number(slot.slice(1))] || {}).n || slot); }
function alBlank() { return { site: 'anilist', user: '', status: '', err: '', media: [], titles: [], detail: 0, at: 0 }; }
function alSet(slot, user, site) {
  if (!AL_SLOTS.includes(slot)) return false;
  site = site === 'mal' ? 'mal' : 'anilist';
  user = clip(user, 60).trim()
    .replace(/^https?:\/\/(www\.)?anilist\.co\/user\//i, '')
    .replace(/^https?:\/\/(www\.)?myanimelist\.net\/(profile|animelist)\//i, '')
    .replace(/[\/?#].*$/, '');
  const cur = S.al[slot] || alBlank();
  /* an empty box only clears the list if that box is the one in use */
  if (!user && cur.site !== site && cur.user) return false;
  if (user && !/^[A-Za-z0-9_-]{2,30}$/.test(user)) { S.al[slot] = Object.assign(alBlank(), { site, user, status: 'error', err: 'That does not look like a ' + siteName(site) + ' username' }); roundsChanged(); return true; }
  if (cur.site === site && cur.user.toLowerCase() === user.toLowerCase() && (cur.status === 'ok' || cur.status === 'loading')) return false;
  S.al[slot] = Object.assign(alBlank(), { site, user });
  if (user) alLoad(slot);
  roundsChanged();
  return true;
}
function siteName(site) { return site === 'mal' ? 'MyAnimeList' : 'AniList'; }
const AL_MEDIA_FIELDS = 'id idMal title { romaji english } startDate { year } season seasonYear episodes format source studios(isMain: true) { nodes { name } }';
const AL_DETAIL_FIELDS = 'staff(perPage: 12, sort: [RELEVANCE]) { edges { role node { name { full } } } } characters(perPage: 8, sort: [ROLE, RELEVANCE]) { edges { role node { name { full first last native alternative } description } voiceActors(language: JAPANESE, sort: [RELEVANCE]) { name { full } } } }';
const AL_BY_MAL_Q = 'query ($ids: [Int]) { Page(perPage: 25) { media(idMal_in: $ids, type: ANIME) { ' + AL_MEDIA_FIELDS + ' ' + AL_DETAIL_FIELDS + ' } } }';
function compactMedia(m) {
  const t = (m.title && (m.title.english || m.title.romaji)) || '';
  if (!t) return null;
  return {
    id: m.id, mal: m.idMal || null, t: t.slice(0, 120), r: ((m.title && m.title.romaji) || '').slice(0, 120),
    y: (m.startDate && m.startDate.year) || m.seasonYear || null, ssn: m.season || null, ep: m.episodes || null,
    fmt: m.format || '', src: m.source || '', st: (((m.studios || {}).nodes || [])[0] || {}).name || '',
    dir: '', cr: '', ch: [], d: 0
  };
}
function applyDetail(m, x) {
  const staff = ((x.staff || {}).edges || []);
  const pick = re => { const s = staff.find(e => re.test(String(e.role || ''))); return s && s.node && s.node.name ? s.node.name.full : ''; };
  m.dir = pick(/^Director$/i) || pick(/^Chief Director$/i);
  m.cr = pick(/^Original Creator/i) || pick(/^Original Story/i);
  m.ch = ((x.characters || {}).edges || []).map((e, k) => {
    const nm = (e.node && e.node.name) || {};
    const c = { n: nm.full || '', role: e.role || '', va: ((e.voiceActors || [])[0] || {}).name ? e.voiceActors[0].name.full : '' };
    if (c.n && k < 6 && e.role !== 'BACKGROUND') { const ds = charClue(e.node.description, nm); if (ds) c.ds = ds; }
    return c;
  }).filter(c => c.n);
  m.d = 1;
}
/* a short, name-free clue from a character's AniList description ("Which character is this?") */
function charClue(desc, nm) {
  let t = String(desc || '');
  if (!t) return '';
  t = t.replace(/~!([\s\S]*?)!~/g, ' ')                 /* spoilers */
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')            /* links */
    .split('\n').filter(l => !/^\s*(__|\*\*)?[A-Za-z][A-Za-z /()-]{0,24}:(__|\*\*)?\s/.test(l)).join(' ')   /* "Age: 16", "Height: 170cm" */
    .replace(/(__|\*\*|~~)/g, '').replace(/(^|\s)_([^_]+)_(?=\s|[.,!?]|$)/g, '$1$2')
    .replace(/\(Source:[^)]*\)/gi, ' ').replace(/Source:.*$/i, ' ')
    .replace(/\s+/g, ' ').trim();
  if (t.length < 50) return '';
  const words = new Set();
  for (const part of [nm.full, nm.first, nm.last, ...(Array.isArray(nm.alternative) ? nm.alternative : [])]) {
    for (const w of String(part || '').split(/[\s"'“”.]+/)) if (w.length >= 3) words.add(w.toLowerCase());
  }
  if (!words.size) return '';
  const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('\\b(' + [...words].map(esc).join('|') + ')(\'s)?\\b', 'gi');
  t = t.replace(re, (m0, w, poss) => '___' + (poss || ''));
  if (nm.native) t = t.split(nm.native).join('___');
  /* whole sentences, about 1 to 2 of them */
  const sent = t.match(/[^.!?]+[.!?]+(\s|$)/g) || [t];
  let out = '';
  for (const x of sent) { if ((out + x).length > 230) break; out += x; if (out.length >= 90) break; }
  out = out.trim();
  if (out.length < 50 || (out.match(/___/g) || []).length > 4) return '';
  if (!/___|\b(he|she|his|her|they|their)\b/i.test(out)) return '';
  return out;
}
/* AniList: the list itself, then characters and staff */
async function anilistList(user) {
  const d = await alQuery(AL_LIST_Q, { u: user });
  const entries = [];
  for (const l of ((d.MediaListCollection || {}).lists || [])) for (const e of (l.entries || [])) entries.push(e);
  const seen = new Set(), all = [];
  for (const e of entries) {
    if (!e.media || seen.has(e.media.id)) continue;
    seen.add(e.media.id);
    const m = compactMedia(e.media);
    if (m) all.push(m);
  }
  /* no favourites first: everything in random order */
  shuffle(all);
  return { list: all.slice(0, AL_MAX), titles: all.slice(0, AL_TITLES).map(m => [m.t, m.r && m.r !== m.t ? m.r : '']) };
}
/* MyAnimeList: the list from MAL, the details from AniList by MAL number */
const MAL_URL = (process.env.MAL_URL || 'https://myanimelist.net').replace(/\/$/, '');
const MAL_API_URL = (process.env.MAL_API_URL || 'https://api.myanimelist.net/v2').replace(/\/$/, '');
const MAL_CLIENT_ID = process.env.MAL_CLIENT_ID || '';
let malNext = 0;
async function malGet(url, headers) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = Date.now();
    if (malNext > now) await alWait(malNext - now);
    malNext = Math.max(Date.now(), malNext) + Number(process.env.MAL_GAP_MS || 1500);
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 30000);
    let r, txt = '';
    try {
      r = await fetch(url, { signal: ctl.signal, headers: Object.assign({ accept: 'application/json', 'user-agent': 'AnimeChase/1.0 (game show)' }, headers || {}) });
      txt = await r.text();
    } finally { clearTimeout(tm); }
    if (r.status === 429 || r.status >= 500) { await alWait((Number(r.headers.get('retry-after')) || 10) * 1000); continue; }
    let j = null; try { j = JSON.parse(txt); } catch (e) { }
    return { status: r.status, j };
  }
  throw new Error('MyAnimeList is busy, try again in a minute');
}
const MAL_STATUS_OK = new Set([1, 2, 3, 'watching', 'completed', 'on_hold']);
async function malEntries(user) {
  const out = [];
  if (MAL_CLIENT_ID) {
    let url = MAL_API_URL + '/users/' + encodeURIComponent(user) + '/animelist?fields=list_status&limit=1000&nsfw=true';
    for (let page = 0; url && page < 5; page++) {
      const { status, j } = await malGet(url, { 'X-MAL-CLIENT-ID': MAL_CLIENT_ID });
      if (status === 403) throw new Error('this MyAnimeList list is private: make it public in MyAnimeList settings');
      if (status === 404) throw new Error('no MyAnimeList user with that name');
      if (status === 401) throw new Error('the MAL_CLIENT_ID setting was refused by MyAnimeList');
      if (status !== 200 || !j) throw new Error('MyAnimeList answered ' + status);
      for (const e of (j.data || [])) out.push({ id: e.node && e.node.id, t: String((e.node || {}).title || ''), status: (e.list_status || {}).status });
      url = j.paging && j.paging.next ? j.paging.next : '';
    }
  } else {
    for (let off = 0; off < 1500; off += 300) {
      const { status, j } = await malGet(MAL_URL + '/animelist/' + encodeURIComponent(user) + '/load.json?status=7&offset=' + off);
      if (status === 404) throw new Error('no MyAnimeList user with that name');
      if (status !== 200 || !Array.isArray(j)) {
        if (off) break;
        throw new Error('could not read this MyAnimeList list: check the username and that the list is public');
      }
      for (const e of j) out.push({ id: e.anime_id, t: String(e.anime_title_eng && e.anime_title_eng !== '' ? e.anime_title_eng : e.anime_title || ''), r: String(e.anime_title || ''), status: e.status });
      if (j.length < 300) break;
    }
  }
  return shuffle(out.filter(e => e.id && MAL_STATUS_OK.has(e.status)));
}
async function malList(user, onPart) {
  const entries = await malEntries(user), seenIds = new Set(), titles = [];
  for (const e of entries) { if (seenIds.has(e.id) || !e.t) continue; seenIds.add(e.id); titles.push([e.t.slice(0, 120), e.r && e.r !== e.t ? e.r.slice(0, 120) : '']); }
  onPart.titles = titles.slice(0, AL_TITLES);
  const ids = [...new Set(entries.map(e => Number(e.id)))].slice(0, AL_MAX);
  if (!ids.length) return [];
  const list = [];
  for (let i = 0; i < ids.length; i += 25) {
    const part = ids.slice(i, i + 25);
    const d = await alQuery(AL_BY_MAL_Q, { ids: part });
    const found = new Map();
    for (const x of (((d.Page || {}).media) || [])) { const m = compactMedia(x); if (m) { if (i < AL_DETAIL) applyDetail(m, x); found.set(x.idMal, m); } }
    for (const id of part) if (found.has(id)) list.push(found.get(id));
    if (!onPart(list, Math.min(ids.length, i + 25), ids.length)) return null;
  }
  return list;
}
async function alLoad(slot) {
  const a0 = S.al[slot], user = a0.user, site = a0.site;
  const mine = () => S.al[slot] && S.al[slot].user === user && S.al[slot].site === site;
  a0.status = 'loading'; a0.err = '';
  pushHosts();
  try {
    if (site === 'mal') {
      const onPartFn = (part, done, total) => {
        if (!mine()) return false;
        Object.assign(S.al[slot], { media: part.slice(), titles: onPartFn.titles || [], status: part.length ? 'ok' : 'loading', detail: part.filter(m => m.d).length, at: Date.now() });
        if (part.length) roundsChanged();
        commit();
        return true;
      };
      const list = await malList(user, onPartFn);
      if (list === null || !mine()) return;
      if (!list.length) throw new Error('no watched anime on this list yet');
      Object.assign(S.al[slot], { media: list, titles: onPartFn.titles || [], status: 'ok', at: Date.now(), detail: list.filter(m => m.d).length });
      roundsChanged(); commit(); storySoon(slot);
      return;
    }
    const got = await anilistList(user), list = got.list;
    if (!mine()) return;
    if (!list.length) throw new Error('no watched anime on this list yet');
    Object.assign(S.al[slot], { media: list, titles: got.titles, status: 'ok', at: Date.now(), detail: 0 });
    roundsChanged(); commit();
    const ids = list.slice(0, AL_DETAIL).map(m => m.id);
    for (let i = 0; i < ids.length; i += 25) {
      const dd = await alQuery(AL_DETAIL_Q, { ids: ids.slice(i, i + 25) });
      if (!mine()) return;
      for (const x of (((dd.Page || {}).media) || [])) { const m = list.find(y => y.id === x.id); if (m) applyDetail(m, x); }
      S.al[slot].detail = Math.min(ids.length, i + 25);
      commit();
    }
    storySoon(slot);
  } catch (e) {
    if (!mine()) return;
    S.al[slot].status = S.al[slot].media.length ? 'ok' : 'error';
    S.al[slot].err = String((e && e.message) || e).slice(0, 160);
    commit();
  }
}

/* which lists a round draws from */
function alReady(slot) { const a = S.al[slot]; return !!(a && a.status === 'ok' && a.media.length); }
function roundSources(kind) {
  if (S.phase !== kind) return [];
  const p = 'p' + S.sel;
  let s = [];
  if (kind === 'cash') s = [p];
  else if (kind === 'board') s = [p, 'chaser'];
  else s = S.final.round === 'chaser' ? ['chaser'] : S.players.map((x, i) => x.out ? null : 'p' + i).filter(Boolean);
  return s.filter(alReady);
}
function curKey(kind) { return roundSources(kind).length ? 'r' : ''; }
function roundsChanged() { for (const k of KINDS) if (S.phase === k) refill(k, curKey(k)); }

/* question templates from AniList facts */
const AL_FALLBACK = {
  studio: ['Madhouse', 'Bones', 'MAPPA', 'Sunrise', 'Production I.G', 'Kyoto Animation', 'ufotable', 'Wit Studio', 'A-1 Pictures', 'J.C.Staff', 'Toei Animation', 'Pierrot', 'Shaft', 'TRIGGER', 'CloverWorks', 'David Production'],
  title: ['Naruto', 'Bleach', 'One Piece', 'Death Note', 'Fullmetal Alchemist: Brotherhood', 'Steins;Gate', 'Code Geass', 'Mob Psycho 100', 'Hunter x Hunter', 'Cowboy Bebop'],
  person: ['Kana Hanazawa', 'Hiroshi Kamiya', 'Mamoru Miyano', 'Yuuki Kaji', 'Rie Kugimiya', 'Tomokazu Sugita', 'Aoi Yuuki', 'Jun Fukuyama', 'Daisuke Ono', 'Saori Hayami'],
  character: ['Kakashi Hatake', 'Levi', 'Lelouch Lamperouge', 'Spike Spiegel', 'Rintarou Okabe', 'Killua Zoldyck', 'Roy Mustang', 'Makima']
};
const SRC = { MANGA: 'Manga', LIGHT_NOVEL: 'Light novel', ORIGINAL: 'Original work', VISUAL_NOVEL: 'Visual novel', NOVEL: 'Novel', VIDEO_GAME: 'Video game', WEB_NOVEL: 'Web novel' };
const SEASON = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', FALL: 'Autumn' };
function rnd(a) { return a[Math.floor(Math.random() * a.length)]; }
function alAll(field) {
  const out = new Set();
  for (const slot of AL_SLOTS) for (const m of ((S.al[slot] || {}).media || [])) {
    if (field === 'character') m.ch.forEach(c => out.add(c.n));
    else if (field === 'person') { m.ch.forEach(c => c.va && out.add(c.va)); if (m.dir) out.add(m.dir); if (m.cr) out.add(m.cr); }
    else if (field === 'title') out.add(m.t);
    else if (field === 'studio' && m.st) out.add(m.st);
    else if (field === 'director' && m.dir) out.add(m.dir);
    else if (field === 'creator' && m.cr) out.add(m.cr);
    else if (field === 'va') m.ch.forEach(c => c.va && out.add(c.va));
  }
  return [...out];
}
function wrongs(field, right, avoid) {
  const bad = new Set([String(right).toLowerCase(), ...(avoid || []).map(x => String(x).toLowerCase())]);
  const pool = shuffle(alAll(field).filter(x => !bad.has(x.toLowerCase())));
  /* directors against directors, voice actors against voice actors; mix in other people only when short */
  if (pool.length < 2 && ['director', 'creator', 'va'].includes(field)) for (const x of shuffle(alAll('person'))) if (!bad.has(x.toLowerCase()) && !pool.includes(x)) pool.push(x);
  const fb = AL_FALLBACK[field] || AL_FALLBACK.person;
  for (const f of shuffle(fb.slice())) if (!bad.has(f.toLowerCase()) && !pool.includes(f)) pool.push(f);
  return pool.slice(0, 2);
}
function nearNum(n, steps) { return shuffle(steps.map(d => n + d).filter(x => x > 0 && x !== n)).slice(0, 2); }
const AL_TEMPLATES = [
  { w: 2, f: m => m.st && { q: 'Which studio animated ' + m.t + '?', a: m.st, w: wrongs('studio', m.st) } },
  { w: 1, f: m => m.y && { q: 'In what year did ' + m.t + ' first come out?', a: String(m.y), w: nearNum(m.y, [-3, -2, -1, 1, 2, 3]).map(String) } },
  { w: 1, f: m => m.ep > 1 && /TV|ONA/.test(m.fmt) && { q: 'How many episodes does ' + m.t + ' have?', a: String(m.ep), w: nearNum(m.ep, m.ep > 20 ? [-2, -1, 1, 2, 12, -12] : [-2, -1, 1, 2, 12]).map(String) } },
  { w: 1, f: m => m.src && SRC[m.src] && { q: 'What is ' + m.t + ' adapted from?', a: SRC[m.src], w: shuffle(Object.values(SRC).filter(x => x !== SRC[m.src])).slice(0, 2) } },
  { w: 1, f: m => m.ssn && m.y && SEASON[m.ssn] && { q: 'In which season of ' + m.y + ' did ' + m.t + ' premiere?', a: SEASON[m.ssn], w: shuffle(Object.values(SEASON).filter(x => x !== SEASON[m.ssn])).slice(0, 2) } },
  { w: 1, f: m => m.dir && { q: 'Who directed ' + m.t + '?', a: m.dir, w: wrongs('director', m.dir) } },
  { w: 1, f: m => m.cr && { q: 'Who created the original work behind ' + m.t + '?', a: m.cr, w: wrongs('creator', m.cr, [m.dir]) } },
  { w: 3, f: (m, kind) => { const c = m.ch.filter(x => x.va && x.role !== 'BACKGROUND'); if (!c.length) return null; const x = rnd(c); return { q: kind && kind !== 'board' ? 'Who voices ' + x.n + ' in Japanese?' : 'Who is the Japanese voice of ' + x.n + ' in ' + m.t + '?', a: x.va, w: wrongs('va', x.va, m.ch.map(y => y.va)) }; } },
  { w: 3, f: m => { const c = m.ch.filter(x => x.role === 'SUPPORTING'); if (!c.length) return null; const x = rnd(c); return { q: 'Which anime features the character ' + x.n + '?', a: m.t, w: wrongs('title', m.t) }; } },
  { w: 2, boardOnly: true, f: m => { if (!m.ch.length) return null; const x = rnd(m.ch); return { q: 'Which of these characters appears in ' + m.t + '?', a: x.n, w: wrongs('character', x.n, m.ch.map(y => y.n)), boardOnly: true }; } },
  /* about the story: who is this character, from their description */
  { w: 12, wq: 2, story: true, f: (m, kind) => {
    const c = m.ch.filter(x => x.ds); if (!c.length) return null; const x = rnd(c);
    if (kind && kind !== 'board') {
      /* quick-fire: one short sentence */
      /* quick-fire: the shortest sentence of the clue that keeps the question short */
      const whole = (x.ds.match(/[^.!?]+[.!?]+/g) || [x.ds]).map(z => z.trim());
      /* whole sentences, and the first clause of each (cut at a comma, "and", "but", "who" or "which") */
      const parts = whole.concat(whole.map(z => { const c = z.split(/,\s|;\s|\s(?:and|but|who|which|while)\s/)[0].trim(); return c.length < z.length - 3 ? c.replace(/[,;:]$/, '') + '\u2026' : ''; }));
      const sents = parts.filter(z => z && z.length >= 22 && /___|\b(he|she|his|her|they|their)\b/i.test(z));
      const head = 'Who is this, from ' + shortTitle(m.t) + '? ';
      const fit = sents.map(z => head + '"' + z + '"').filter(shortQ);
      if (!fit.length) return null;
      return { q: rnd(fit), a: x.n };
    }
    const others = shuffle(m.ch.filter(y => y.n !== x.n).map(y => y.n));
    return { q: 'In ' + m.t + ', which character is this? "' + x.ds + '"', a: x.n, w: others.length >= 2 ? others.slice(0, 2) : wrongs('character', x.n, m.ch.map(y => y.n)) };
  } }
];
/* quick-fire rounds (cash builder, final chase) use "wq" where set: "Who is this" clues are rare there */
const wOf = (t, kind) => (kind && kind !== 'board' && t.wq != null) ? t.wq : t.w;
function pickTemplate(kind) {
  const all = AL_TEMPLATES.filter(t => !(t.boardOnly && kind && kind !== 'board'));
  const sum = all.reduce((x, t) => x + wOf(t, kind), 0);
  let r = Math.random() * sum;
  for (const t of all) { if ((r -= wOf(t, kind)) < 0) return t; }
  return all[0];
}
/* ---------- variety: group seasons and movies of one series, and avoid repeating a series ---------- */
function seriesKey(text) {
  let t = String(text || '').toLowerCase();
  t = t.split(/\s*:\s+|\s*[(\[]|\s+-\s+|\s+–\s+/)[0];
  t = t.replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  const drop = /^(season|part|cour|movie|film|the|final|ova|ona|special|specials|tv|series|\d+|\d+(st|nd|rd|th)|ii|iii|iv|v|vi|2nd|3rd|kanketsu|hen|shou|zoku|shin)$/;
  const w = t.split(' ');
  while (w.length > 1 && drop.test(w[w.length - 1])) w.pop();
  return w.join(' ');
}
function fk(m) { if (!m.fk) Object.defineProperty(m, 'fk', { value: seriesKey(m.r || m.t), enumerable: false, configurable: true, writable: true }); return m.fk; }
function seriesOf(a) {
  if (a._sr && a._sr.at === a.at && a._sr.n === a.media.length) return a._sr.v;
  const by = new Map();
  for (const m of a.media) { const k = fk(m); if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
  Object.defineProperty(a, '_sr', { value: { at: a.at, n: a.media.length, v: by }, enumerable: false, configurable: true, writable: true });
  return by;
}
const RECENT_N = 5;
let recentSeries = [];
function isRecent(k) { return !!k && recentSeries.includes(k); }
function recentWithin(k, n) { return !!k && recentSeries.slice(-n).includes(k); }
function noteSeries(k) { if (!k) return; recentSeries.push(k); if (recentSeries.length > RECENT_N) recentSeries = recentSeries.slice(-RECENT_N); }
/* which series a question is about, by the titles and character names on the lists */
function seriesOfText(text) {
  const hay = ' ' + qKey(text) + ' ';
  for (const slot of AL_SLOTS) {
    const a = S.al[slot]; if (!a || !a.media.length) continue;
    for (const m of a.media) {
      const t = qKey(String(m.t || '').split(/[:(]/)[0]), r = qKey(String(m.r || '').split(/[:(]/)[0]);
      if ((t.length >= 4 && hay.includes(' ' + t + ' ')) || (r.length >= 4 && hay.includes(' ' + r + ' '))) return fk(m);
      for (const c of m.ch) { const k = qKey(c.n); if (k.length >= 5 && k.includes(' ') && hay.includes(' ' + k + ' ')) return fk(m); }
    }
  }
  return '';
}
/* a random anime from the list, one series at a time, skipping series used in the last few questions */
function pickMedia(a) {
  const by = seriesOf(a), keys = [...by.keys()];
  const fresh = keys.filter(k => !isRecent(k));
  const k = rnd(fresh.length ? fresh : keys);
  return rnd(by.get(k));
}
const RQ_AHEAD = 4;  /* questions prepared ahead in a list round, so newly written story questions join quickly */
function listPhrases(a) {
  if (a._ph && a._ph.at === a.at && a._ph.n === a.media.length) return a._ph.v;
  const v = new Set();
  for (const m of a.media) {
    for (const t of [m.t, m.r]) { const k = qKey(String(t || '').split(/[:(]/)[0]); if (k.length >= 4) v.add(k); }
    for (const c of m.ch) { const k = qKey(c.n); if (k.length >= 5 && k.includes(' ')) v.add(k); }
  }
  Object.defineProperty(a, '_ph', { value: { at: a.at, n: a.media.length, v: [...v] }, enumerable: false, configurable: true, writable: true });
  return a._ph.v;
}
function alNote(slot, extra) { const a = S.al[slot]; return 'From ' + alSlotName(slot) + "'s " + siteName(a.site) + ' (' + a.user + ')' + (extra ? ' · ' + extra : ''); }
function alQuestion(slot, kind) {
  const a = S.al[slot];
  if (!alReady(slot)) return null;
  const pk = kind === 'board' ? 'board' : 'qa';
  /* 1: a story question the generator wrote for this list (most of a round when a generator is set up) */
  const pool = (a.story && a.story[pk]) || [];
  if (genActive() && pool.length && Math.random() < 0.9) {
    for (let i = pool.length - 1; i >= 0; i--) if (seenSet.has(qKey(pool[i].q)) || (pk === 'qa' && !keepQA(pool[i]))) pool.splice(i, 1);
    let idx = pool.findIndex(it => !recentWithin(it.fk, RECENT_N));
    if (idx < 0) idx = pool.findIndex(it => !recentWithin(it.fk, 3));   /* nothing else left: allow a series from 4 or more questions ago */
    if (idx < 0 && pool.length && !(a.media.length && seriesOf(a).size > RECENT_N)) idx = 0;  /* a list with very few series can repeat */
    if (idx >= 0) {
      const it = pool.splice(idx, 1)[0];
      markSeen(it.q); it.al = slot; it.id = newId(); noteSeries(it.fk);
      storySoon(slot);
      return it;
    }
  }
  storySoon(slot);
  /* 2: a built-in question that mentions something on this list */
  if (Math.random() < 0.2) {
    const b = bankNext(kind === 'board' ? 'board' : 'qa', listPhrases(a));
    if (b) {
      const k = seriesOfText(b.q + ' ' + (b.a || ''));
      if (isRecent(k)) unSeen(b.q);
      else { b.note = alNote(slot, 'built-in question about an anime on this list'); b.al = slot; noteSeries(k); return b; }
    }
  }
  /* 3: from the list data: who-is-this character clues, voice actors, studios and so on */
  for (let tries = 0; tries < 80; tries++) {
    const m = pickMedia(a), x = pickTemplate(kind).f(m, kind);
    if (!x || !x.a || (x.boardOnly && kind !== 'board')) continue;
    if (kind === 'board' && (!x.w || x.w.length < 2)) continue;
    if (kind !== 'board' && !shortQ(x.q)) continue;
    if (seenSet.has(qKey(x.q))) continue;
    markSeen(x.q); noteSeries(fk(m));
    const note = alNote(slot, m.r && m.r !== m.t ? 'also known as ' + m.r : '');
    const it = kind === 'board' ? boardItem(x.q, x.a, x.w[0], x.w[1], note, 'anilist') : qaItem(x.q, x.a, note, 'anilist');
    it.al = slot;
    return it;
  }
  return null;
}

/* ---------- story questions written by the generator, per list ---------- */
const STORY_LOW = { qa: 20, board: 8 }, STORY_N = { qa: 20, board: 12 };
/* batches wait in a line; the people playing the current round go first, and quick-fire before head-to-head in quick-fire rounds */
const storyWant = new Set(), storyFlying = new Set();
let storyRunning = 0;
const STORY_WORKERS = 2;  /* two batches at once, so the current player never waits behind someone else's batch */
function storySoon(slot) {
  if (!genActive() || !alReady(slot)) return;
  const a = S.al[slot];
  a.story = a.story || { qa: [], board: [] };
  for (const pk of ['qa', 'board']) if (a.story[pk].length < STORY_LOW[pk]) storyWant.add(slot + '|' + pk);
  storyRun();
}
function storyPriority(key) {
  const [slot, pk] = key.split('|');
  const active = KINDS.some(k => S.phase === k && roundSources(k).includes(slot));
  const kindNow = S.phase === 'board' ? 'board' : (S.phase === 'cash' || S.phase === 'final') ? 'qa' : '';
  const a = S.al[slot], have = a && a.story ? a.story[pk].length : 0;
  return (active ? 100 : 0) + (pk === kindNow ? 50 : 0) + (pk === 'qa' ? 5 : 0) - have;
}
const storyReady = () => [...storyWant].filter(k => !storyFlying.has(k));
function storyRun() { while (storyRunning < STORY_WORKERS && storyReady().length) { storyRunning++; storyWorker(); } }
async function storyWorker() {
  try {
    while (storyReady().length) {
      const key = storyReady().sort((x, y) => storyPriority(y) - storyPriority(x))[0];
      storyWant.delete(key); storyFlying.add(key);
      try {
      const [slot, pk] = key.split('|');
      const a = S.al[slot];
      if (!alReady(slot) || !a.story || a.story[pk].length >= STORY_LOW[pk]) continue;
      if (Date.now() < genBackoff) { await new Promise(r => setTimeout(r, Math.min(65000, genBackoff - Date.now() + 50))); }
      const before = a.story[pk].length;
      await writeStory(slot, pk).catch(() => { });
      const now = S.al[slot];
      if (!alReady(slot) || !now.story || now.story[pk].length >= STORY_LOW[pk]) continue;
      if (now.story[pk].length > before) storyWant.add(key);           /* still low: another batch */
      else setTimeout(() => storySoon(slot), 30000);                   /* that batch added nothing: wait before asking again */
      } finally { storyFlying.delete(key); }
    }
  } finally { storyRunning--; }
}
/* each batch covers 10 different series picked at random from the whole list (no favourites first);
   a series comes round again only after every series on the list has had a turn */
function titleSeries(a) {
  const src = (a.titles && a.titles.length) ? a.titles.map(x => ({ t: x[0], r: x[1] || '' })) : a.media;
  if (a._ts && a._ts.at === a.at && a._ts.n === src.length) return a._ts.v;
  const by = new Map();
  for (const m of src) { const k = fk(m); if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
  Object.defineProperty(a, '_ts', { value: { at: a.at, n: src.length, v: by }, enumerable: false, configurable: true, writable: true });
  return by;
}
function storyTitles(a) {
  const by = titleSeries(a), keys = [...by.keys()];
  if (!Array.isArray(a.storyDone)) a.storyDone = [];
  const done = new Set(a.storyDone);
  let left = keys.filter(k => !done.has(k));
  if (!left.length) { a.storyDone = []; left = keys.slice(); }
  let pick = shuffle(left.slice()).slice(0, 10);
  if (pick.length < 10 && keys.length > pick.length) {
    /* end of a round of the list: top up with random others */
    const extra = shuffle(keys.filter(k => !pick.includes(k))).slice(0, 10 - pick.length);
    a.storyDone = []; pick = pick.concat(extra);
  }
  a.storyDone.push(...pick);
  return pick.map(k => rnd(by.get(k)));
}
function storyPrompt(pk, titles, n, avoid) {
  const list = titles.map((m, k) => (k + 1) + '. ' + m.t + (m.r && m.r !== m.t ? ' (also known as ' + m.r + ')' : '')).join('\n');
  const head = 'You are writing questions for an anime quiz show. The contestant has watched these anime:\n' + list + '\n\n' +
    'Write ' + n + ' hard trivia questions about what happens IN these anime. Most of them should be about the STORY: events and turning points, who defeated or killed whom, rivals, mentors, friends and family, goals and motives, betrayals, secrets and reveals, how arcs end. The rest can be about abilities, powers, Stands, quirks, techniques, places, teams and organisations, and items. Mix the kinds: no more than a quarter of them about names of attacks or powers. Spread the questions evenly across the list: at most ' + Math.ceil(n / titles.length) + ' questions about any one anime.\n' +
    'Rules:\n' +
    (pk === 'board'
      ? '- Every question must name its anime (or a main character, so it is clear which anime it is about). Examples: "In Yu-Gi-Oh!, who does Yugi face in the final duel of Battle City?", "In JoJo\'s Bizarre Adventure: Golden Wind, what is the name of Giorno Giovanna\'s Stand?"\n'
      : '- Keep every question SHORT: at most 12 words, because it is read aloud against a 60-second clock. Name a character or a short form of the anime so it is clear which anime it is about, and get straight to the point. Examples: "Who is Yugi Muto\'s greatest rival?", "Who killed Ace in One Piece?", "What does Naruto dream of becoming?", "What is Giorno Giovanna\'s Stand called?"\n') +
    '- Do NOT ask about studios, directors, creators, voice actors, release dates, episode counts or what the anime was adapted from.\n' +
    '- Ask about things a dedicated fan of that anime would know, not only the opening episode, but avoid tiny details nobody could remember.\n' +
    '- Only include a question if you are certain the answer is correct and unambiguous. Never guess.\n' +
    (pk === 'board' ? '- Questions under 25 words.\n' : '') +
    '- Do not repeat or rephrase any of these questions that were already used:\n' + (avoid || '(none)') + '\n' +
    'Reply with only a JSON array and no other text, in this form:\n';
  return head + (pk === 'board'
    ? '[{"anime": "the title from the list", "q": "question", "correct": "right option", "wrong": ["wrong option", "wrong option"], "note": "one short sentence the host can use to double-check the answer"}]\nThe two wrong options must be plausible, of the same kind as the right one (for example other characters or Stands from the same anime), and definitely wrong. Options under 6 words.'
    : '[{"anime": "the title from the list", "q": "question", "a": "short answer", "note": "one short sentence the host can use to double-check the answer"}]\nNo multiple choice.');
}
async function writeStory(slot, pk) {
  const a = S.al[slot];
  if (!genActive() || !alReady(slot) || Date.now() < genBackoff) return;
  const user = a.user, site = a.site;
  const titles = storyTitles(a);
  const avoid = S.seen.slice(-80).join('\n');
  try {
    const res = await callModel(storyPrompt(pk, titles, STORY_N[pk], avoid));
    const list = extractJson(res.text);
    const now = S.al[slot];
    if (!now || now.user !== user || now.site !== site) return;
    now.story = now.story || { qa: [], board: [] };
    const queued = new Set(now.story[pk].map(x => qKey(x.q)));
    let added = 0;
    for (const x of Array.isArray(list) ? list : []) {
      const it = toItem(pk === 'board' ? 'board' : 'cash', x);
      if (!it || seenSet.has(qKey(it.q)) || queued.has(qKey(it.q))) continue;
      const an = typeof x.anime === 'string' ? x.anime.trim().slice(0, 120) : '';
      const m = an && titles.find(t => qKey(t.t) === qKey(an) || qKey(t.r) === qKey(an));
      it.note = alNote(slot, 'story question about ' + (m ? m.t : an || 'an anime on this list') + ', written by ' + PROV_NAME[res.by] + ' (check the answer)') + (it.note ? ' · ' + it.note : '');
      it.story = 1;
      it.fk = m ? fk(m) : seriesKey(an);
      queued.add(qKey(it.q)); now.story[pk].push(it); added++;
    }
    shuffle(now.story[pk]);
    if (added) { S.gen.err = ''; commit(); }
  } catch (e) {
    S.gen.err = 'Story questions: ' + String((e && e.message) || e).slice(0, 160) + '. It will try again in a minute.';
    genBackoff = Date.now() + 60000;
    commit();
  }
}
/* the round queue mixes the lists in turn */
function refillRound(kind) {
  const src = roundSources(kind), sig = src.join(',');
  const qq = S.rq[kind];
  if (S.rq.sig[kind] !== sig) {
    /* the question on screen stays only if it still belongs to this round's lists */
    const keep = qq.length && S.phase === kind && src.includes(qq[0].al) && !(qq[0].story && !genActive()) ? qq.slice(0, 1) : [];
    qq.slice(keep.length).forEach(it => {
      if (it.story && it.al && S.al[it.al] && S.al[it.al].story) { unSeen(it.q); S.al[it.al].story[it.ch ? 'board' : 'qa'].unshift(it); }
      else if (it.src === 'anilist' || it.src === 'bank') unSeen(it.q);
    });
    qq.length = 0; qq.push(...keep);
    S.rq.sig[kind] = sig; S.rq.turn[kind] = 0;
  }
  if (!src.length) return;
  let misses = 0;
  while (qq.length < RQ_AHEAD && misses < src.length) {
    const slot = src[S.rq.turn[kind]++ % src.length];
    const it = alQuestion(slot, kind);
    if (it) { qq.push(it); misses = 0; } else misses++;
  }
  if (!qq.length) {
    /* the lists have run out of new questions: use a general one */
    refill(kind, '');
    const g = S.q[kind].shift();
    if (g) qq.push(g);
    S.gen.warn = 'The AniList and MyAnimeList questions for this round have run out, so general questions are being used.';
  }
}

/* ---------- optional generator: writes new questions with the Claude API ---------- */
function qaPrompt(n, topic, avoid) {
  return 'You are writing questions for a fast quiz show. Write ' + n + ' extremely hard trivia questions about ' + topic + '.\n' +
    'Rules:\n' +
    '- Each question has exactly one short correct answer (1 to 6 words) that a host can check instantly.\n' +
    '- Aim for deep-cut knowledge that only real experts know: minor characters, names of techniques and items, studios and staff, episode and chapter details, release facts. Nothing a casual fan would know.\n' +
    '- Only include a question if you are certain the answer is correct and unambiguous. Never guess.\n' +
    '- Keep every question SHORT: at most 12 words. It is read aloud against a 60-second clock, so get straight to the point (for example "What is Byakuya Kuchiki\'s Zanpakuto called?"). No multiple choice and no "which of these".\n' +
    '- Do not repeat or rephrase any of these questions that were already used:\n' + (avoid || '(none)') + '\n' +
    'Reply with only a JSON array and no other text, in this form:\n' +
    '[{"q": "question", "a": "answer", "note": "one short sentence the host can use to double-check the answer"}]';
}
function boardPrompt(n, topic, avoid) {
  return 'You are writing head-to-head questions for a quiz show. Write ' + n + ' extremely hard multiple-choice trivia questions about ' + topic + ', each with three options.\n' +
    'Rules:\n' +
    '- Exactly one option is correct. The two wrong options must be plausible, of the same kind as the right one, and definitely wrong.\n' +
    '- Aim for deep-cut knowledge that only real experts know. Nothing a casual fan would know.\n' +
    '- Only include a question if you are certain the answer is correct and unambiguous. Never guess.\n' +
    '- Questions under 25 words, options under 6 words.\n' +
    '- Do not repeat or rephrase any of these questions that were already used:\n' + (avoid || '(none)') + '\n' +
    'Reply with only a JSON array and no other text, in this form:\n' +
    '[{"q": "question", "correct": "right option", "wrong": ["wrong option", "wrong option"], "note": "one short sentence the host can use to double-check the answer"}]';
}
async function callGemini(prompt) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 120000);
  try {
    const r = await fetch(GEMINI_BASE + '/v1beta/models/' + encodeURIComponent(GEMINI_MODEL) + ':generateContent', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 1 } })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (j.error && j.error.message) || ('the API answered ' + r.status);
      const e = new Error(r.status === 429 ? 'the free Gemini limit was reached for now (' + msg.slice(0, 80) + ')' : msg); e.status = r.status; throw e;
    }
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const text = parts.filter(p => !p.thought).map(p => p.text || '').join('');
    if (!text) throw new Error('Gemini sent back no text' + (j.promptFeedback && j.promptFeedback.blockReason ? ' (' + j.promptFeedback.blockReason + ')' : ''));
    return text;
  } finally { clearTimeout(tm); }
}
async function callGroq(prompt) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 120000);
  try {
    const body = { model: GROQ_MODEL, messages: [{ role: 'user', content: prompt }], temperature: 1, max_completion_tokens: 8000 };
    if (/gpt-oss|qwen3/i.test(GROQ_MODEL)) body.reasoning_effort = 'low';  /* thinking uses up the daily token allowance */
    const r = await fetch(GROQ_BASE + '/chat/completions', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + GROQ_KEY },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (j.error && j.error.message) || ('the API answered ' + r.status);
      const e = new Error(r.status === 429 ? 'the free Groq limit was reached for now (' + msg.slice(0, 80) + ')' : msg); e.status = r.status; throw e;
    }
    const text = (((j.choices || [])[0] || {}).message || {}).content || '';
    if (!text) throw new Error('Groq sent back no text');
    return text;
  } finally { clearTimeout(tm); }
}
const CALLS = { gemini: callGemini, claude: callClaude, groq: callGroq };
/* tries each generator in turn; a generator that hits its limit rests (10 minutes), one that errors rests 2 minutes */
async function callModel(prompt) {
  const errs = [];
  for (const p of PROVIDERS) {
    if (provRest[p] && provRest[p] > Date.now()) { errs.push(PROV_NAME[p] + ' is resting'); continue; }
    try {
      const text = await CALLS[p](prompt);
      provRest[p] = 0; provWhy[p] = '';
      return { text, by: p };
    } catch (e) {
      const msg = String((e && e.message) || e);
      const limit = e && (e.status === 429 || e.status === 402) || /quota|limit|exhausted/i.test(msg);
      provRest[p] = Date.now() + (limit ? 10 : 2) * 60000;
      provWhy[p] = limit ? 'limit reached' : msg.slice(0, 60);
      errs.push(PROV_NAME[p] + ': ' + msg.slice(0, 100));
    }
  }
  const e = new Error(errs.join('; ') || 'no generator is set up');
  e.allResting = true;
  throw e;
}
async function callClaude(prompt) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 120000);
  try {
    const r = await fetch(API_BASE + '/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: API_MODEL, max_tokens: 8000, messages: [{ role: 'user', content: prompt }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('the API answered ' + r.status));
    return (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  } finally { clearTimeout(tm); }
}
function extractJson(text) {
  const i = text.indexOf('['), j = text.lastIndexOf(']');
  if (i < 0 || j <= i) throw new Error('no question list came back');
  return JSON.parse(text.slice(i, j + 1));
}
function toItem(kind, x) {
  if (!x || typeof x.q !== 'string') return null;
  const q = x.q.trim().slice(0, 300), note = typeof x.note === 'string' ? x.note.trim().slice(0, 240) : '';
  if (!q) return null;
  if (kind === 'board') {
    if (typeof x.correct !== 'string' || !Array.isArray(x.wrong) || x.wrong.length < 2) return null;
    const r = x.correct.trim().slice(0, 80), w1 = String(x.wrong[0]).trim().slice(0, 80), w2 = String(x.wrong[1]).trim().slice(0, 80);
    if (!r || !w1 || !w2 || r === w1 || r === w2 || w1 === w2) return null;
    return boardItem(q, r, w1, w2, note, 'ai');
  }
  if (typeof x.a !== 'string' || !x.a.trim()) return null;
  if (!shortQ(q)) return null;
  return qaItem(q, x.a.trim().slice(0, 120), note, 'ai');
}
async function generate(kind, force, gk) {
  gk = gk || '';
  const bk = gk + '|' + kind;
  if (!genActive() || genBusy[bk] || (!force && Date.now() < genBackoff)) return;
  genBusy[bk] = true;
  pushHosts();
  const n = kind === 'board' ? 12 : 25;
  const avoid = S.seen.slice(-150).join('\n');
  const topic = topicOf(gk);
  try {
    const res = await callModel(kind === 'board' ? boardPrompt(n, topic, avoid) : qaPrompt(n, topic, avoid));
    const list = extractJson(res.text);
    let added = 0;
    const l = qlist(kind, gk);
    for (const x of Array.isArray(list) ? list : []) {
      const it = toItem(kind, x);
      if (!it || seenSet.has(qKey(it.q))) continue;
      markSeen(it.q); l.push(it); added++;
    }
    if (!added) throw new Error('no new questions came back');
    S.gen.err = ''; S.gen.warn = '';
  } catch (e) {
    S.gen.err = 'Question generator: ' + String((e && e.message) || e).slice(0, 160) + '. It will try again in a minute.';
    genBackoff = Date.now() + 60000;
  } finally {
    genBusy[bk] = false;
    commit();
  }
}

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
    rev: { p: false, a: false, c: false }, result: null, started: false, votes: {}, pred: false
  };
}
function mkFinal(s) {
  return {
    round: null, left: s.cfg.finalSecs, running: false, pc: 0, cc: 0, qi: s.ptr.final,
    rev: null, call: null, push: false, over: null, rdone: false
  };
}
function mk() {
  const s = {
    v: 0, phase: 'table',
    cfg: { cur: '$', cashSecs: 60, perCorrect: 500, finalSecs: 120, answerSecs: 5, topic: DEFAULT_TOPIC, showClock: false, ai: true },
    chaser: 'The Chaser',
    players: [1, 2, 3, 4].map(i => ({ n: 'Player ' + i, cb: 0, m: 0, played: false, out: false, genre: '' })),
    sel: 0, ptr: { cash: 0, board: 0, final: 0 }, imgs: {}, own: { cash: [], board: [], final: [] }, aiHold: { cash: [], board: [], final: [] }, inv: invNormal(), q: { cash: [], board: [], final: [] }, rq: { cash: [], board: [], final: [], sig: {}, turn: {} }, al: { p0: alBlank(), p1: alBlank(), p2: alBlank(), p3: alBlank(), chaser: alBlank() }, gq: {}, gtext: {}, seen: [], pscore: {}, gen: { err: '', warn: '' }
  };
  s.cash = { left: 60, running: false, money: 0, qi: 0, rev: null, done: false };
  s.board = mkBoardFor(s, 0);
  s.final = mkFinal(s);
  return s;
}
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (s && Array.isArray(s.players) && s.cash && s.board && s.final && s.cfg) {
      s.imgs = s.imgs || {}; s.board.show = s.board.show || { hi: false, lo: false };
      s.board.cd = null; s.cfg.answerSecs = s.cfg.answerSecs || 5;
      s.players.forEach(p => { if (p.cb == null) p.cb = p.m || 0; if (p.played == null) p.played = false; });
      if (!s.q) s.q = { cash: [], board: [], final: [] };
      s.gq = s.gq || {}; s.gtext = s.gtext || {}; s.pscore = s.pscore || {};
      s.board.votes = s.board.votes || {}; s.board.pred = !!s.board.pred;
      if (s.cfg.showClock == null) s.cfg.showClock = false;
      s.players.forEach(p => { p.genre = ''; });
      s.gq = {}; s.gtext = {};
      s.inv = invNormal(s.inv);
      s.own = s.own && Array.isArray(s.own.cash) ? s.own : { cash: [], board: [], final: [] };
      s.aiHold = s.aiHold && Array.isArray(s.aiHold.cash) ? s.aiHold : { cash: [], board: [], final: [] };
      if (s.cfg.ai == null) s.cfg.ai = true;
      s.al = s.al || {}; for (const k of AL_SLOTS) { s.al[k] = Object.assign(alBlank(), s.al[k] || {}); if (s.al[k].status === 'loading') s.al[k].status = s.al[k].media.length ? 'ok' : ''; }
      s.rq = s.rq && s.rq.sig ? s.rq : { cash: [], board: [], final: [], sig: {}, turn: {} };
      if (!Array.isArray(s.seen)) s.seen = [];
      s.gen = { err: '', warn: '' }; s.cfg.topic = s.cfg.topic || DEFAULT_TOPIC;
      delete s.raw; delete s.qs;
      s.cash.running = false; s.final.running = false;
      s.cash.rev = null; s.final.rev = null;
      return s;
    }
  } catch (e) { /* no saved game */ }
  return null;
}
const INV_ROLES = ['c0', 'c1', 'c2', 'c3', 'chaser', 'host'];
function invNormal(v) {
  const o = {};
  for (const r of INV_ROLES) {
    const x = (v && v[r]) || {};
    o[r] = { t: typeof x.t === 'string' ? x.t : '', k: typeof x.k === 'string' ? x.k : '', made: Number(x.made) || 0, used: Number(x.used) || 0 };
  }
  return o;
}
let S = loadState() || mk();
rebuildSeen();

let saveTimer = null;
function saveNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(S));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (e) { console.error('Could not save game state:', e.message); }
}
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }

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
      x.rev = null; x.qi++; nextQ(kind);
      if (resume && x.left > 0 && !x.over) x.running = true;
      commit();
    }
  }, 700); /* move on quickly; the clock keeps running */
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
    case 'showClock': S.cfg.showClock = !!v; return true;
    case 'al': case 'mal': { const slot = String(d.i) === 'chaser' ? 'chaser' : (pi(i) ? 'p' + i : ''); if (!slot) return false; return alSet(slot, v, f === 'mal' ? 'mal' : 'anilist'); }
    case 'offer': {
      const k = String(d.k);
      if (!(k in ROW)) return false;
      S.board.offer[k] = clampInt(v, -1e9, 1e9, 0);
      if (S.board.start === k) S.board.amt = S.board.offer[k];
      return true;
    }
    case 'topic': {
      const t = clip(v, 120).trim() || DEFAULT_TOPIC;
      if (t === S.cfg.topic) return false;
      S.cfg.topic = t; S.gen.warn = ''; S.gen.err = '';
      for (const k of KINDS) dropList(S.q[k], S.phase === k && curKey(k) === '');
      refillAll();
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
    case 'toTable': retire(); S.phase = 'table'; c.running = false; f.running = false; return true;
    case 'edit': return edit(d);
    case 'photo': return setPhoto(d.k, d.v);
    case 'photoClear': { const k = String(d.v); if (!IMG_KEYS.includes(k) || !S.imgs[k]) return false; delete S.imgs[k]; return true; }
    case 'revOffer': if (v !== 'hi' && v !== 'lo') return false; b.show[v] = !b.show[v]; return true;
    case 'negOffer': if (v !== 'hi' && v !== 'lo') return false; b.offer[v] = -b.offer[v]; if (b.start === v) b.amt = b.offer[v]; return true;
    case 'invite': return makeInvite(String(d.v));
    case 'uninvite': return dropInvite(String(d.v));
    case 'reset': { const n = mk(); n.v = S.v; n.q = S.q; n.seen = S.seen; n.cfg.topic = S.cfg.topic; n.al = S.al; n.inv = S.inv; n.own = S.own; n.aiHold = S.aiHold; n.cfg.ai = S.cfg.ai; S = n; rebuildSeen(); refillAll(); return true; }
    case 'qSkip': return skipQ(String(d.k));
    case 'qEdit': return editQ(d);
    case 'qDel': return delQ(String(d.k), String(d.v));
    case 'qAdd': return addQ(String(d.k), d.text);
    case 'ownClear': case 'ownShuffle': {
      const k = String(d.k);
      if (!KINDS.includes(k)) return false;
      const l = S.own[k], cur = curQ(k);
      const onScreen = l.length && l[0] === cur ? l.shift() : null;   /* the question being asked stays */
      if (!l.length) { if (onScreen) l.unshift(onScreen); return false; }
      if (a === 'ownClear') { l.forEach(x => unSeen(x.q)); l.length = 0; }
      else shuffle(l);
      if (onScreen) l.unshift(onScreen);
      return true;
    }
    case 'aiToggle': return setAI(!(S.cfg.ai !== false));
    case 'qGen': for (const k of KINDS) generate(k, true); return true;
    case 'qHistory': rebuildSeen(true); S.gen.warn = ''; refillAll(); return true;
    case 'alReload': { const slot = String(v); if (!AL_SLOTS.includes(slot) || !S.al[slot] || !S.al[slot].user) return false; const u = S.al[slot].user, st = S.al[slot].site; S.al[slot] = Object.assign(alBlank(), { site: st, user: u }); alLoad(slot); return true; }

    case 'cashStart':
      if (!pi(i)) return false;
      S.sel = i; S.cash = { left: S.cfg.cashSecs, running: false, money: 0, qi: S.ptr.cash, rev: null, done: false };
      S.phase = 'cash'; refill('cash', curKey('cash')); return true;
    case 'boardStart':
      if (!pi(i)) return false;
      S.sel = i; S.board = mkBoardFor(S, i); S.phase = 'board'; refill('board', curKey('board')); return true;
    case 'finalStart': S.final = mkFinal(S); S.phase = 'final'; refill('final', curKey('final')); return true;

    /* cash builder */
    case 'clockShow': S.cfg.showClock = !S.cfg.showClock; return true;
    case 'cashToggle': if (!c.done && c.left > 0) { c.running = !c.running; return true; } return false;
    case 'cashOk': case 'cashBad':
      if (!c.running || c.rev || c.done) return false;
      q = curQ('cash'); c.rev = { ok: a === 'cashOk', a: q ? q.a : '' };
      if (a === 'cashOk') c.money += S.cfg.perCorrect;
      advance('cash', false); return true;
    case 'cashReset': if (c.rev || c.left < S.cfg.cashSecs) nextQ('cash'); S.cash = { left: S.cfg.cashSecs, running: false, money: 0, qi: c.qi, rev: null, done: false }; return true;
    case 'cashSave': retire(); S.players[S.sel].cb = c.money; S.ptr.cash = c.qi + (c.rev ? 1 : 0); S.phase = 'table'; c.running = false; return true;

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
      q = curQ('board'); b.rev.a = true; b.pred = true;
      if (q) for (const [key, n] of Object.entries(b.votes)) {
        const sc = S.pscore[key] || (S.pscore[key] = { r: 0, n: 0 });
        sc.n++; if (n === q.c) sc.r++;
      }
      if (q && b.pick.p === q.c) { b.prow = Math.min(HOME, b.prow + 1); if (b.prow >= HOME) b.result = 'home'; }
      return true;
    case 'revC':
      if (!b.rev.a || b.rev.c || b.pick.c == null) return false;
      q = curQ('board'); b.rev.c = true;
      if (q && b.pick.c === q.c) { b.crow = Math.min(b.prow, b.crow + 1); if (!b.result && b.crow >= b.prow) b.result = 'caught'; }
      return true;
    case 'revPred':
      if (!b.shown.c || b.pred || b.rev.a || b.result || b.pick.p == null || b.pick.c == null || b.cd) return false;
      b.pred = true; return true;
    case 'bnext':
      if (b.result || !(b.rev.p && b.rev.a && b.rev.c)) return false;
      b.qi++; b.shown = { q: false, c: false }; b.pick = { p: null, c: null }; b.rev = { p: false, a: false, c: false }; b.cd = null; resetVotes(b); return true;
    case 'boardSave': {
      retire();
      const pl = S.players[S.sel];
      if (b.result === 'home') { pl.m = b.amt; pl.out = false; pl.played = true; } else if (b.result === 'caught') { pl.out = true; pl.m = 0; pl.played = true; }
      S.ptr.board = b.qi + 1; S.phase = 'table'; return true;
    }

    /* final chase */
    case 'fround':
      if (v !== 'players' && v !== 'chaser') return false;
      if (f.rev || f.push || (f.round && f.left < S.cfg.finalSecs)) nextQ('final');
      f.round = v; f.left = S.cfg.finalSecs; f.running = false; f.rev = null; f.push = false; f.call = null; f.over = null; f.rdone = false; f.cc = 0;
      if (v === 'players') f.pc = 0;
      refill('final', curKey('final'));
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
      if (d.buzz) { if (f.call != null) return false; f.call = i; f.buzz = (f.buzz || 0) + 1; return true; } /* first to buzz gets the question */
      f.call = (f.call === i) ? null : i; if (f.call != null) f.buzz = (f.buzz || 0) + 1; return true;
    case 'fsave': retire(); S.ptr.final = f.qi + 1; S.phase = 'table'; f.running = false; return true;
  }
  return false;
}

/* ---------- clients and what each may see ---------- */
const clients = new Map();
const tokens = new Set();
/* ---------- personal one-time links ----------
   The host makes a link for a contestant, the chaser or a second host device. The first device to open it
   gets a private key (kept in that browser) and the link stops working. Making a new link for the same
   person cuts off the old device. Only hashes of keys are stored. */
const sha = x => crypto.createHash('sha256').update(String(x)).digest('hex');
function sameHex(a, b) { if (!a || !b || a.length !== b.length) return false; return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); }
const hostTokRole = new Map(); /* host token -> invite it came from */
function kick(r) {
  for (const cl of [...clients.values()]) if (cl.inv === r) { sse(cl, 'revoked', {}); try { cl.res.end(); } catch (e) { } clients.delete(cl.id); }
  for (const [t, rr] of [...hostTokRole]) if (rr === r) { tokens.delete(t); hostTokRole.delete(t); }
}
function makeInvite(r) {
  if (!INV_ROLES.includes(r)) return false;
  kick(r);
  S.inv[r] = { t: crypto.randomBytes(18).toString('base64url'), k: '', made: Date.now(), used: 0 };
  return true;
}
function dropInvite(r) {
  if (!INV_ROLES.includes(r)) return false;
  kick(r);
  S.inv[r] = { t: '', k: '', made: 0, used: 0 };
  return true;
}
function invByKey(key) {
  if (typeof key !== 'string' || key.length < 20 || key.length > 80) return null;
  const h = sha(key);
  for (const r of INV_ROLES) if (sameHex(S.inv[r].k, h)) return r;
  return null;
}
function invTarget(r) {
  if (r === 'host') return { role: 'host', idx: -1 };
  if (r === 'chaser') return { role: 'chaser', idx: -1 };
  return { role: 'contestant', idx: Number(r.slice(1)) };
}
function invInfo() {
  const on = {};
  for (const cl of clients.values()) if (cl.inv) on[cl.inv] = true;
  const o = {};
  for (const r of INV_ROLES) { const x = S.inv[r]; o[r] = { state: x.k ? 'used' : x.t ? 'waiting' : 'none', t: x.k ? '' : x.t, used: x.used, on: !!on[r] }; }
  return o;
}
let nextId = 1;

function viewOf(cl) {
  if (cl.role === 'host') return 'host';
  if (cl.role === 'chaser') return (S.phase === 'board' || S.phase === 'final') ? 'chaser' : 'audience';
  if (cl.role === 'spectator') return 'audience';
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
  const o = { host: 0, player: 0, chaser: 0, audience: 0, spectator: 0, c: S.players.map(() => false) };
  for (const cl of clients.values()) {
    if (cl.role === 'contestant') { if (cl.idx >= 0 && cl.idx < o.c.length) o.c[cl.idx] = true; }
    else o[cl.role]++;
  }
  return o;
}
function voteKey(cl) { return cl.role === 'contestant' ? 'c' + cl.idx : cl.role === 'spectator' ? 's' + cl.sid : null; }
function tally(b) { const t = [0, 0, 0]; for (const n of Object.values(b.votes)) if (n >= 0 && n <= 2) t[n]++; return t; }
function stateFor(cl) {
  const vw = viewOf(cl), b = S.board, f = S.final;
  const out = {
    v: S.v, phase: S.phase, sel: S.sel, cfg: Object.assign({}, S.cfg), chaser: S.chaser,
    players: S.players.map((p, i) => ({ n: p.n, cb: p.cb, m: p.m, played: p.played, out: p.out, img: imgHash('p' + i) })),
    chaserImg: imgHash('chaser')
  };
  if (vw === 'host') {
    out.counts = { cash: S.q.cash.length, board: S.q.board.length, final: S.q.final.length };
    const al = k => qlist(k, curKey(k));
    out.acount = { cash: al('cash').length, board: al('board').length, final: al('final').length };
    const nxt = k => { const o = S.own[k].filter(x => x !== curQ(k)); if (o.length) return o[0]; const l = al(k); return curQ(k) === l[0] ? (l[1] || null) : (l[0] || null); };
    out.next = { cash: nxt('cash'), final: nxt('final') };
    out.own = { cash: S.own.cash, board: S.own.board, final: S.own.final };
    out.al = {};
    for (const k of AL_SLOTS) { const a = S.al[k] || alBlank(); out.al[k] = { site: a.site || 'anilist', user: a.user, status: a.status, err: a.err, count: (a.titles && a.titles.length) || a.media.length, story: a.story ? a.story.qa.length + a.story.board.length : 0, clues: a.media.reduce((t, m) => t + m.ch.filter(c => c.ds).length, 0), detail: a.detail, detailOf: Math.min(AL_DETAIL, a.media.length), sample: a.media.length }; }
    out.alSrc = { cash: roundSources('cash'), board: roundSources('board'), final: roundSources('final') };
    out.queue = { cash: S.q.cash.slice(0, 8), board: S.q.board.slice(0, 8), final: S.q.final.slice(0, 8) };
    out.gen = { ai: GEN_ON, on: genActive(), held: S.aiHold.cash.length + S.aiHold.board.length + S.aiHold.final.length, provider: genLabelNow(), working: Object.values(genBusy).some(Boolean), err: S.gen.err, warn: S.gen.warn, bankLeft: bankLeft() };
    out.online = onlineInfo();
    out.inv = invInfo();
    out.cash = S.cash;
    out.board = Object.assign({}, b, { lock: boardLock(b), to: { p: b.pick.p === -1, c: b.pick.c === -1 }, votes: { n: Object.keys(b.votes).length, tally: tally(b) } });
    out.final = f;
    out.cur = { cash: curQ('cash'), board: curQ('board'), final: curQ('final') };
    return out;
  }
  /* Everyone else: nothing hidden. Picks and the correct answer appear only once revealed. */
  out.cash = { left: S.cash.left, running: S.cash.running, money: S.cash.money, rev: pubRev(S.cash.rev), done: S.cash.done };
  out.board = {
    start: b.start, prow: b.prow, crow: b.crow, qi: b.qi, offer: { hi: (b.show.hi || b.start === 'hi') ? b.offer.hi : null, mid: b.offer.mid, lo: (b.show.lo || b.start === 'lo') ? b.offer.lo : null },
    show: b.show, amt: b.amt, shown: b.shown,
    rev: b.rev, result: b.result, started: b.started, pred: b.pred,
    pick: { p: b.rev.p ? b.pick.p : null, c: b.rev.c ? b.pick.c : null },
    lock: boardLock(b), to: { p: b.pick.p === -1, c: b.pick.c === -1 },
    cd: b.cd ? { who: b.cd.who, left: b.cd.left, running: b.cd.running } : null,
    mine: vw === 'chaser' ? b.pick.c : vw === 'player' ? b.pick.p : null,
    votes: { n: Object.keys(b.votes).length, tally: b.pred ? tally(b) : null, mine: voteKey(cl) && b.votes[voteKey(cl)] != null ? b.votes[voteKey(cl)] : null }
  };
  out.pscore = voteKey(cl) ? (S.pscore[voteKey(cl)] || null) : null;
  out.final = {
    round: f.round, left: f.left, running: f.running, pc: f.pc, cc: f.cc, call: f.call, buzz: f.buzz || 0,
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
const claimFails = new Map();
function tooMany(req) {
  const key = clientIp(req), now = Date.now(), f = claimFails.get(key) || { n: 0, t: now };
  if (now - f.t > 60000) { f.n = 0; f.t = now; }
  claimFails.set(key, f);
  return f;
}
function doClaim(req, res, body) {
  const f = tooMany(req);
  if (f.n >= 20) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
  const t = String(body.t || '');
  let r = null;
  if (/^[A-Za-z0-9_-]{16,40}$/.test(t)) for (const x of INV_ROLES) if (S.inv[x].t && sameHex(sha(S.inv[x].t), sha(t))) r = x;
  if (!r) { f.n++; return json(res, 410, { error: 'This link has already been used or was replaced. Ask the host for a new one.' }); }
  const key = crypto.randomBytes(24).toString('base64url');
  S.inv[r] = { t: '', k: sha(key), made: S.inv[r].made, used: Date.now() };
  commit();
  json(res, 200, { key });
}
function doSession(req, res, body) {
  const f = tooMany(req);
  if (f.n >= 20) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
  const r = invByKey(body.key);
  if (!r) { f.n++; return json(res, 403, { error: 'This device no longer has access. Ask the host for a new link.' }); }
  const tg = invTarget(r), out = { role: tg.role, idx: tg.idx };
  if (tg.role === 'host') { const tok = crypto.randomBytes(24).toString('hex'); tokens.add(tok); hostTokRole.set(tok, r); out.token = tok; }
  json(res, 200, out);
}
const lastVote = new Map();
function doVote(req, res, body) {
  const cl = clients.get(String(body.cid || ''));
  const n = parseInt(body.v, 10), b = S.board;
  if (!cl || !voteKey(cl) || viewOf(cl) !== 'audience') return json(res, 403, { error: 'Not allowed' });
  if (S.phase !== 'board' || !b.shown.c || b.pred || b.rev.a || b.result || !(n >= 0 && n <= 2)) return json(res, 409, { error: 'Predictions are closed' });
  const now = Date.now();
  if (now - (lastVote.get(cl.id) || 0) < 250) return json(res, 429, { error: 'Slow down' });
  lastVote.set(cl.id, now);
  if (b.votes[voteKey(cl)] === n) return json(res, 200, { ok: true });
  b.votes[voteKey(cl)] = n;
  commit();
  json(res, 200, { ok: true });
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
  const changed = act('fcall', { i, buzz: body.buzz === true });
  if (changed) commit();
  json(res, 200, { ok: true, changed });
}
function events(req, res, u) {
  let role = u.searchParams.get('role');
  if (!['host', 'audience', 'spectator', 'key'].includes(role)) { res.writeHead(403, SECURITY); return res.end(); }
  let idx = -1, inv = '', htok = '';
  if (role === 'host') { htok = u.searchParams.get('token') || ''; if (!tokens.has(htok)) { res.writeHead(401, SECURITY); return res.end(); } inv = hostTokRole.get(htok) || ''; }
  if (role === 'key') {
    const r = invByKey(u.searchParams.get('key') || '');
    if (!r || r === 'host') { res.writeHead(403, SECURITY); return res.end(); }
    const tg = invTarget(r); role = tg.role; idx = tg.idx; inv = r;
  }
  const sid = String(u.searchParams.get('sid') || '');
  if (role === 'spectator' && !/^[a-z0-9]{8,32}$/.test(sid)) { res.writeHead(400, SECURITY); return res.end(); }
  if (clients.size >= MAX_CLIENTS) { res.writeHead(503, SECURITY); return res.end(); }
  res.writeHead(200, Object.assign({
    'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive', 'x-accel-buffering': 'no'
  }, SECURITY));
  res.write('retry: 2000\n\n');
  const cl = { id: (nextId++) + crypto.randomBytes(4).toString('hex'), res, role, idx, sid, inv };
  clients.set(cl.id, cl);
  sse(cl, 'hello', { cid: cl.id });
  pushState(cl);
  if (role !== 'host') pushHosts();
  req.on('close', () => { clients.delete(cl.id); lastCall.delete(cl.id); lastVote.delete(cl.id); pushHosts(); });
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
  if (req.method === 'POST' && p === '/api/claim') return readBody(req, res, body => doClaim(req, res, body));
  if (req.method === 'POST' && p === '/api/session') return readBody(req, res, body => doSession(req, res, body));
  if (req.method === 'POST' && p === '/api/act') return readBody(req, res, body => doAct(req, res, body));
  if (req.method === 'POST' && p === '/api/vote') return readBody(req, res, body => doVote(req, res, body));
  if (req.method === 'POST' && p === '/api/pick') return readBody(req, res, body => doPick(req, res, body));
  if (req.method === 'POST' && p === '/api/call') return readBody(req, res, body => doCall(req, res, body));
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

function shutdown() { saveNow(); process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, '0.0.0.0', () => {
  refillAll();
  setInterval(refillAll, 30000);
  console.log('\nAnime Chase is running on port ' + PORT + '\n');
  if (INDEX_FILE) console.log('  Page file: ' + path.relative(__dirname, INDEX_FILE) + '\n');
  else console.log('  WARNING: index.html not found. Upload it inside a folder called "public" next to server.js.\n');
  console.log('  This computer:  http://localhost:' + PORT + '/#host');
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) console.log('  Same Wi-Fi:     http://' + n.address + ':' + PORT + '/#host');
  }
  if (passwordGenerated) console.log('\n  Host password for this run: ' + HOST_PASSWORD + '\n  (set the HOST_PASSWORD environment variable to choose your own)\n');
  else console.log('\n  Host password: taken from HOST_PASSWORD\n');
  console.log(GEN_ON ? '  Question generator: on, ' + GEN_LABEL + '\n' : '  Question generator: off (set GEMINI_API_KEY or GROQ_API_KEY for a free generator, or ANTHROPIC_API_KEY)\n');
});
