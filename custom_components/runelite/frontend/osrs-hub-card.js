/*
 * OSRS Hub Card: an Old School RuneScape style dashboard for the RuneLite integration.
 *
 * Layout (like the fixed-mode game client):
 *   +--------------------------------+--------------+
 *   | game screen                    | orbs         |
 *   |  - hover text (top left)       +--------------+
 *   |  - notifications (top centre)  | tabs (top)   |
 *   |  - XP counter (top right)      | side panel   |
 *   |  - interface windows (centre)  | tabs (bottom)|
 *   +--------------------------------+              |
 *   | chatbox (+ level-up dialog)    |              |
 *   +--------------------------------+--------------+
 *
 * Config:
 *   type: custom:osrs-hub-card
 *   username: thebossim          # as used in the sensor entity ids
 *   asset_base: /local/osrs-card/ # optional, defaults to the folder this script is loaded from
 *   startup_messages: ["..."]     # optional, extra help lines in the chat at startup
 */

const CARD_VERSION = "0.6.2";
// Assets live next to this script, wherever it is served from (/local/osrs-card/ or the integration).
const DEFAULT_BASE = new URL("./", import.meta.url).pathname;
// Item icons come from the integration's local cache (downloaded once, then served by Home Assistant).
// If that fails (e.g. the card is used without the integration's icon cache), images fall back to RuneLite's server.
const ITEM_ICON = (id) => `/runelite_items/${id}.png`;
const ITEM_ICON_REMOTE = (id) => `https://static.runelite.net/cache/item/icon/${id}.png`;

// In-game order of the skills tab (3 columns).
const SKILL_ORDER = [
  "attack", "hitpoints", "mining",
  "strength", "agility", "smithing",
  "defence", "herblore", "fishing",
  "ranged", "thieving", "cooking",
  "prayer", "crafting", "firemaking",
  "magic", "fletching", "woodcutting",
  "runecraft", "slayer", "farming",
  "construction", "hunter", "sailing",
];

// Side panel tabs. icon = file in img/ui.
const TABS_TOP = [
  { id: "combat", icon: "combat_icon", title: "Boss log" },
  { id: "skills", icon: "skills_icon", title: "Skills" },
  { id: "quests", icon: "quest_list_tab_icon", title: "Quest List" },
  { id: "inventory", icon: "inventory", title: "Inventory" },
  { id: "equipment", icon: "worn_equipment", title: "Worn Equipment" },
  { id: "prayer", icon: "prayer_tab_icon", title: "Status" },
  { id: "slayer", icon: "slayer_icon", title: "Slayer" },
];
const TABS_BOTTOM = [
  { id: "collection", icon: "collection_log_icon", title: "Collection Log" },
  { id: "diaries", icon: "achievement_diaries_icon", title: "Achievement Diaries" },
  { id: "tasks", icon: "combat_achievements_icon", title: "Combat Achievements" },
  { id: "summary", icon: "character_summary_icon", title: "Character Summary" },
  { id: "farming", icon: "../skills/farming", title: "Farming" },
  { id: "settings", icon: "settings", title: "Settings" },
  { id: "chat", icon: "chat-channel", title: "Chat", mobileOnly: true },
];

// Worn equipment layout: slot -> [column, row] on a 3x5 grid, like the game.
const EQUIP_SLOTS = {
  head: [2, 1], cape: [1, 2], amulet: [2, 2], ammo: [3, 2],
  weapon: [1, 3], body: [2, 3], shield: [3, 3],
  legs: [2, 4],
  gloves: [1, 5], boots: [2, 5], ring: [3, 5],
};
const EQUIP_SLOT_ICON = {
  head: "head_slot", cape: "cape_slot", amulet: "neck_slot", ammo: "ammo_slot",
  weapon: "weapon_slot", body: "body_slot", shield: "shield_slot", legs: "legs_slot",
  gloves: "hands_slot", boots: "feet_slot", ring: "ring_slot",
};

// Activity sensors that are not bosses, grouped like the collection log tabs.
const RAIDS = ["chambers_of_xeric", "theatre_of_blood", "tombs_of_amascut"];
const OTHER_ACTIVITIES = [
  "bounty_hunter", "lms_rank", "pvp_arena_rank", "soul_wars_zeal", "rifts_closed",
  "colosseum_glory", "league_points", "deadman_points", "grid_points",
  "collections_logged", "lunar_chests", "barrows_chests",
];

// ---------- Farming ----------
// Crops that need to be picked when planting (patches without a fixed number of growth cycles).
// [crop_type as the integration knows it, display name, item id for the icon]
const FARM_CROPS = {
  allotment: [["potato", "Potato", 1942], ["onion", "Onion", 1957], ["cabbage", "Cabbage", 1965], ["tomato", "Tomato", 1982],
    ["sweetcorn", "Sweetcorn", 5986], ["strawberry", "Strawberry", 5504], ["watermelon", "Watermelon", 5982], ["snape_grass", "Snape grass", 231]],
  hops: [["barley", "Barley", 6006], ["hammerstone", "Hammerstone", 5994], ["asgarnian", "Asgarnian", 5996], ["jute", "Jute", 5931],
    ["yanillian", "Yanillian", 5998], ["krandorian", "Krandorian", 6000], ["wildblood", "Wildblood", 6002]],
  bush: [["redberry", "Redberry", 1951], ["cadavaberry", "Cadavaberry", 753], ["dwellberry", "Dwellberry", 2126],
    ["jangerberry", "Jangerberry", 247], ["whiteberry", "Whiteberry", 239], ["poison_ivy", "Poison ivy", 6018]],
  tree: [["oak", "Oak", 1521], ["willow", "Willow", 1519], ["maple", "Maple", 1517], ["yew", "Yew", 1515], ["magic", "Magic", 1513]],
  hardwood: [["teak", "Teak", 6333], ["mahogany", "Mahogany", 6332]],
};
// Every patch the integration tracks. group = tab of the farming window, contract = can be a Farming Guild contract.
const FARM_PATCHES = [
  { id: "herb", name: "Herb patch", group: "Crops", icon: 207, contract: true },
  { id: "allotment", name: "Allotment", group: "Crops", icon: 5504, contract: true },
  { id: "flower", name: "Flower patch", group: "Crops", icon: 6010, contract: true },
  { id: "hops", name: "Hops patch", group: "Crops", icon: 5994 },
  { id: "bush", name: "Bush patch", group: "Crops", icon: 1951, contract: true },
  { id: "grape", name: "Grape vines", group: "Crops", icon: 1987 },
  { id: "belladonna", name: "Belladonna", group: "Crops", icon: 5281 },
  { id: "mushroom", name: "Mushroom patch", group: "Crops", icon: 6004 },
  { id: "cactus", name: "Cactus patch", group: "Crops", icon: 6016, contract: true },
  { id: "potato_cactus", name: "Potato cactus", group: "Crops", icon: 3138, contract: true },
  { id: "seaweed", name: "Seaweed patch", group: "Crops", icon: 21504 },
  { id: "tree", name: "Tree patch", group: "Trees", icon: 1515, contract: true },
  { id: "fruit_tree", name: "Fruit tree", group: "Trees", icon: 22929, contract: true },
  { id: "hardwood", name: "Hardwood", group: "Trees", icon: 6332 },
  { id: "redwood", name: "Redwood", group: "Trees", icon: 19669, contract: true },
  { id: "celastrus", name: "Celastrus", group: "Trees", icon: 22935, contract: true },
  { id: "calquat", name: "Calquat", group: "Trees", icon: 5980 },
  { id: "crystal_tree", name: "Crystal tree", group: "Trees", icon: 23661 },
  { id: "spirit_tree", name: "Spirit tree", group: "Trees", icon: 5317 },
  { id: "hespori", name: "Hespori", group: "Trees", icon: 22875 },
  { id: "anima", name: "Anima patch", group: "Trees", icon: 22885 },
];
// Other timers on the farming tab. service = what "Start" calls.
const FARM_TIMERS = [
  { id: "birdhouses", name: "Bird houses", icon: 21512, service: "reset_birdhouses", minutes: 50 },
  { id: "compost_bin", name: "Big compost bin", icon: 21483, service: "reset_big_compost", minutes: 90 },
];
const FARM_DAILIES = [
  { id: "herb_boxes", name: "Herb boxes (NMZ)", icon: 11738 },
  { id: "staves", name: "Battlestaves (Zaff)", icon: 1391 },
  { id: "essence", name: "Pure essence (Wizard Cromperty)", icon: 7936 },
  { id: "sand", name: "Buckets of sand (Bert)", icon: 1783 },
  { id: "flax", name: "Bow strings (Flax keeper)", icon: 1779 },
  { id: "arrows", name: "Arrows", icon: 892 },
  { id: "dynamite", name: "Dynamite (Thirus)", icon: 13573 },
];
const FARM_TABS = ["Crops", "Trees", "Contract", "Runs"];

// "Maple tree", "maple" and "snape_grass" all become a readable name.
const cropName = (c) => (c ? cap(String(c).replace(/_/g, " ")) : "");
// Remaining time like the game's timers: 2d 4h, 3h 12m, 12m 05s.
function etaText(ms) {
  if (ms <= 0) return "Ready";
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}
// Local clock time of a completion, with the day when it is not today.
function clockText(t) {
  const d = new Date(t), now = new Date();
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return hm;
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return `tomorrow ${hm}`;
  return `${d.toLocaleDateString([], { weekday: "short" })} ${hm}`;
}

// XP needed for each level (index = level).
const XP_TABLE = (() => {
  const t = [0, 0];
  let points = 0;
  for (let lvl = 1; lvl < 127; lvl++) {
    points += Math.floor(lvl + 300 * Math.pow(2, lvl / 7));
    t.push(Math.floor(points / 4));
  }
  return t;
})();

const fmt = (n) => (n === undefined || n === null || isNaN(n) ? "–" : Number(n).toLocaleString("en-US"));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
// Stack sizes like in game: 1-99999, then 100K, then 10M.
const shortQty = (n) => (n >= 1e7 ? `${Math.floor(n / 1e6)}M` : n >= 1e5 ? `${Math.floor(n / 1e3)}K` : String(n));

// Item stack text, coloured like the game: yellow < 100K, white K, green M.
function stackText(q) {
  if (q < 100000) return { text: String(q), cls: "q-yellow" };
  if (q < 10000000) return { text: `${Math.floor(q / 1000)}K`, cls: "q-white" };
  return { text: `${Math.floor(q / 1000000)}M`, cls: "q-green" };
}

// Orb number colour: green when full, through yellow, to red when empty.
function orbColor(frac) {
  const f = Math.max(0, Math.min(1, frac));
  const r = f > 0.5 ? Math.round(255 * (1 - f) * 2) : 255;
  const g = f > 0.5 ? 255 : Math.round(255 * f * 2);
  return `rgb(${r},${g},0)`;
}

let fontsLoaded = false;
function loadFonts(base) {
  if (fontsLoaded) return;
  fontsLoaded = true;
  const fonts = [
    ["RS Plain 12", "RuneScape-Plain-12.ttf"],
    ["RS Plain 11", "RuneScape-Plain-11.ttf"],
    ["RS Bold 12", "RuneScape-Bold-12.ttf"],
    ["RS Quill 8", "RuneScape-Quill-8.ttf"],
  ];
  for (const [family, file] of fonts) {
    const face = new FontFace(family, `url(${base}fonts/${file})`);
    face.load().then((f) => document.fonts.add(f)).catch((e) => console.warn("osrs-hub-card: font failed", file, e));
  }
}

const STYLE = `
:host { display: block; }
* { box-sizing: border-box; }
ha-card { position: relative; background: #000; overflow: hidden; border-radius: var(--ha-card-border-radius, 12px); }
.scaler { transform-origin: top left; }
img { image-rendering: pixelated; }

.client {
  --orange: #ff981f; --yellow: #ffff00; --green: #0dc10d; --red: #ff0000; --cyan: #00ffff;
  --stone: #3e3529; --stone-dark: #2b2620; --stone-light: #5b5143; --line: #1c1813;
  width: 765px; display: grid;
  grid-template-columns: 519px 246px;
  grid-template-rows: 30px 338px 135px;
  grid-template-areas: "header side" "game side" "chat side";
  font-family: "RS Plain 12", Verdana, sans-serif; font-size: 16px; color: #fff;
  background: var(--stone-dark);
  text-shadow: 1px 1px 0 #000;
  user-select: none;
}
.client.stacked {
  width: 260px;
  grid-template-columns: 260px;
  grid-template-rows: 30px auto 300px;
  grid-template-areas: "header" "side" "game";
}
/* On narrow screens the chatbox lives in the side panel, behind the Chat tab. */
.panel > .chat { position: absolute; inset: 8px 9px; display: none; border: 2px solid var(--stone); }
.panel.chat-open > .chat { display: flex; }
.panel.chat-open > .panel-inner { display: none; }

/* Header */
.header { grid-area: header; display: flex; align-items: center; gap: 10px; padding: 0 10px;
  background: linear-gradient(#4a4033, #2f2920); border-bottom: 2px solid var(--line); }
.header .name { color: var(--orange); font-family: "RS Bold 12"; }
.header .world { color: #fff; }
.header .dot { width: 8px; height: 8px; border-radius: 50%; background: #7a1e12; box-shadow: 0 0 0 1px #000; }
.header .dot.on { background: var(--green); }
.header .spacer { flex: 1; }
.header .activity { color: var(--cyan); }

/* Game screen */
.game { grid-area: game; position: relative; overflow: hidden;
  background:
    radial-gradient(ellipse at 50% 120%, rgba(255,152,31,0.10), transparent 60%),
    repeating-linear-gradient(45deg, #1a1713 0 6px, #1d1a15 6px 12px);
  border: 3px solid var(--stone); border-right: none; }
.hover-text { position: absolute; left: 6px; top: 4px; z-index: 5; pointer-events: none; white-space: nowrap; }
.hover-text .target { color: var(--orange); }
.xp-counter { position: absolute; right: 6px; top: 6px; z-index: 5; display: flex; align-items: center; gap: 4px;
  background: rgba(0,0,0,0.55); border: 1px solid #6b5f4c; padding: 1px 6px 1px 3px; }
.xp-counter img { width: 18px; height: 18px; }
.game-home { position: absolute; inset: 40px 20px 20px 20px; display: flex; align-items: center; justify-content: center;
  color: #8a7d68; text-align: center; font-size: 16px; }

/* Notification popups (top centre of the game screen) */
.notify-area { position: absolute; top: 34px; left: 50%; transform: translateX(-50%); z-index: 20;
  display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
.notify { pointer-events: auto; min-width: 260px; max-width: 420px; padding: 8px 14px 10px; text-align: center;
  background: #2f2a22ee; border: 2px solid #110f0c; outline: 2px solid #5b5143; outline-offset: -4px;
  animation: notify-in 0.35s ease-out; cursor: pointer; }
.notify.out { animation: notify-out 0.4s ease-in forwards; }
.notify .title { color: var(--orange); font-family: "RS Bold 12"; margin-bottom: 4px; display: flex; gap: 6px; justify-content: center; align-items: center; }
.notify .title img { height: 18px; }
.notify .body { color: #fff; }
.notify .body .hl { color: var(--orange); }
@keyframes notify-in { from { transform: translateY(-30px); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes notify-out { to { transform: translateY(-30px); opacity: 0; } }

/* Interface windows (modal, centred over the game screen) */
.window-layer { position: absolute; inset: 0; z-index: 30; display: none; align-items: center; justify-content: center;
  background: rgba(0,0,0,0.35); }
.window-layer.open { display: flex; }
.window { width: 488px; max-width: calc(100% - 12px); height: 300px; max-height: calc(100% - 12px);
  display: flex; flex-direction: column;
  background: #494034; border: 2px solid #110f0c; box-shadow: inset 0 0 0 1px #6e6352, 0 4px 18px #000; }
.window .w-title { position: relative; text-align: center; color: var(--orange); font-family: "RS Bold 12"; padding: 4px 28px;
  border-bottom: 1px solid #110f0c; }
.window .w-close { position: absolute; right: 4px; top: 2px; width: 20px; height: 20px; line-height: 18px; text-align: center;
  color: #c9b98f; background: var(--stone-dark); border: 1px solid #110f0c; cursor: pointer; }
.window .w-close:hover { color: #fff; }
.window .w-tabs { display: flex; gap: 2px; padding: 4px 4px 0; }
.window .w-tab { flex: 1; text-align: center; padding: 2px 0; color: var(--orange); background: var(--stone);
  border: 1px solid #110f0c; border-bottom: none; cursor: pointer; }
.window .w-tab.active { background: #5a4e3e; color: #fff; }
.window .w-body { flex: 1; overflow-y: auto; margin: 0 4px 4px; padding: 4px 6px; background: #3a332a; border: 1px solid #110f0c; }
.window .w-body::-webkit-scrollbar { width: 14px; }
.window .w-body::-webkit-scrollbar-track { background: #2b2620; }
.window .w-body::-webkit-scrollbar-thumb { background: #6b5f4c; border: 1px solid #110f0c; }
.kc-list { display: grid; grid-template-columns: 1fr 1fr; column-gap: 16px; }
.kc-row { display: flex; justify-content: space-between; padding: 1px 0; border-bottom: 1px solid #2f2a22; }
.kc-row .n { color: var(--orange); }
.kc-row .v { color: #fff; }
.kc-row .v.zero { color: #8a7d68; }

/* Chatbox */
.chat { grid-area: chat; position: relative; display: flex; flex-direction: column;
  background: #c4b089; border: 3px solid var(--stone); border-top: 2px solid var(--stone); text-shadow: none; }
.chat-log { flex: 1; overflow-y: auto; padding: 2px 6px; color: #000; display: flex; flex-direction: column-reverse; }
.chat-log .msg { line-height: 15px; }
.chat-log .msg .t { color: #5e4f33; margin-right: 4px; }
.chat-log .msg.game { color: #000; }
.chat-log .msg.notice { color: #7f0000; }
.chat-log .msg.good { color: #005f00; }
.chat-log .msg.info { color: #00007f; }
.chat-tabs { display: flex; height: 22px; background: var(--stone); border-top: 1px solid var(--line); }
.chat-tab { flex: 1; text-align: center; font-family: "RS Plain 11"; color: var(--orange); line-height: 22px; cursor: pointer;
  text-shadow: 1px 1px 0 #000; border-right: 1px solid var(--line); }
.chat-tab.active { color: #fff; background: #5a4e3e; }

/* Level-up dialog (replaces the chatbox, like the game) */
.levelup { position: absolute; inset: 0 0 22px 0; display: none; align-items: center; gap: 12px; padding: 6px 16px;
  background: #c4b089; z-index: 10; cursor: pointer; }
.levelup.open { display: flex; animation: lvl-in 0.25s ease-out; }
.levelup img { width: 50px; height: 50px; object-fit: contain; }
.levelup .txt { flex: 1; text-align: center; line-height: 18px; }
.levelup .l1 { color: #000080; font-family: "RS Bold 12"; }
.levelup .l2 { color: #000; }
.levelup .l3 { color: #0000ff; margin-top: 8px; }
.levelup .l3:hover { color: #fff; text-shadow: 1px 1px 0 #000; }
@keyframes lvl-in { from { opacity: 0; } to { opacity: 1; } }
.fireworks { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.fireworks span { position: absolute; width: 4px; height: 4px; border-radius: 50%; animation: spark 1.1s ease-out forwards; }
@keyframes spark { from { transform: translate(0,0); opacity: 1; } to { transform: translate(var(--dx), var(--dy)); opacity: 0; } }

/* Side: orbs + tabs + panel */
.side { grid-area: side; display: flex; flex-direction: column; background: var(--stone-dark); border-left: 2px solid var(--line); }
.orbs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 4px; padding: 8px 8px 6px; }
.client.stacked .orbs { grid-template-columns: repeat(4, 1fr); }
.orb { display: flex; align-items: center; justify-content: flex-end; cursor: default; }
.orb .num { min-width: 30px; height: 20px; line-height: 20px; padding: 0 4px; margin-right: -4px; text-align: right;
  background: #000; border: 1px solid #3b342a; border-radius: 9px 0 0 9px; font-family: "RS Plain 11"; }
.orb img { width: 34px; height: 34px; position: relative; }
.orb-fill { position: relative; width: 34px; height: 34px; }
.orb-fill .drain { position: absolute; left: 5px; right: 5px; top: 5px; border-radius: 12px 12px 0 0; background: rgba(0,0,0,0.6); pointer-events: none; }

.tabs { display: flex; height: 36px; background: var(--stone); border-top: 2px solid var(--line); border-bottom: 2px solid var(--line); }
.tab.mobile-only { display: none; }
.client.stacked .tab.mobile-only { display: flex; }
.tab.flash { animation: tab-flash 1s steps(1) infinite; }
@keyframes tab-flash { 50% { background: linear-gradient(#7a2a1e, #5a1d14); } }
.tab { flex: 1; display: flex; align-items: center; justify-content: center; cursor: pointer; border-right: 1px solid var(--line);
  background: linear-gradient(#4b4134, #3a3227); }
.tab:last-child { border-right: none; }
.tab:hover { background: linear-gradient(#56493a, #43392d); }
.tab.active { background: linear-gradient(#7a2a1e, #5a1d14); box-shadow: inset 0 0 0 1px #a2442f; }
.tab img { max-width: 26px; max-height: 28px; }

.panel { flex: 1; min-height: 275px; padding: 8px 9px; position: relative; overflow: hidden;
  background: url(BASE/img/ui/inventory_tab.png) center / 100% 100% no-repeat; image-rendering: pixelated; }
.panel-inner { position: absolute; inset: 8px 9px; overflow-y: auto; image-rendering: auto; }
.panel-inner::-webkit-scrollbar { width: 6px; }
.panel-inner::-webkit-scrollbar-thumb { background: #6b5f4c; }
.p-title { color: var(--orange); font-family: "RS Bold 12"; text-align: center; margin-bottom: 6px; }
.p-sub { color: #c9b98f; text-align: center; margin: 6px 0; }
.p-row { display: flex; justify-content: space-between; padding: 1px 2px; }
.p-row .k { color: var(--orange); }
.p-row .v { color: #fff; }
.p-empty { color: #8a7d68; text-align: center; margin-top: 40px; }
.stone-btn { display: block; width: 100%; margin-top: 8px; padding: 4px; text-align: center; color: var(--orange); cursor: pointer;
  background: linear-gradient(#5a4e3e, #3e3529); border: 1px solid #110f0c; box-shadow: inset 0 0 0 1px #6e6352; font: inherit; text-shadow: 1px 1px 0 #000; }
.stone-btn:hover { color: #fff; }

/* Skills tab */
.skills { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; }
.skill { position: relative; height: 32px; display: flex; align-items: center; padding-left: 3px; cursor: default;
  background: #3c3428; border: 1px solid #1f1b15; box-shadow: inset 1px 1px 0 #564b3c; }
.skill:hover { background: #4a4033; }
.skill img { width: 25px; height: 25px; object-fit: contain; }
.skill .lv { position: absolute; right: 2px; top: 0; bottom: 0; width: 34px; color: var(--yellow); font-family: "RS Plain 11"; line-height: 13px; }
.skill .lv .top { position: absolute; left: 0; top: 1px; }
.skill .lv .bot { position: absolute; right: 0; bottom: 1px; }
.skill .lv .slash { position: absolute; left: 14px; top: 8px; }
.total { grid-column: 1 / -1; height: 24px; text-align: center; line-height: 22px; color: var(--yellow);
  background: #000; border: 1px solid #3b342a; margin-top: 1px; }

/* Inventory tab */
.inv { display: grid; grid-template-columns: repeat(4, 42px); grid-auto-rows: 36px; justify-content: center; gap: 0 0; }
.slot { position: relative; display: flex; align-items: center; justify-content: center; cursor: default; }
.slot img { max-width: 36px; max-height: 32px; }
.slot .q { position: absolute; left: 1px; top: -2px; font-family: "RS Plain 11"; }
.q-yellow { color: var(--yellow); } .q-white { color: #fff; } .q-green { color: #00ff80; }

/* Quest list, diaries, combat achievements, collection log */
.qs-done { color: #0dc10d; } .qs-prog { color: var(--yellow); } .qs-todo { color: #ff2a2a; }
.p-list { margin-top: 6px; line-height: 15px; }
.p-list > div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 2px; }
.p-legend { text-align: center; margin: 2px 0; }
.p-synced { color: #8a7d68; text-align: center; margin-top: 8px; font-size: 0.9em; }
.d-row { display: flex; justify-content: space-between; align-items: center; padding: 1px 2px; }
.d-row .pips { display: flex; gap: 2px; flex: none; }
.pip { width: 13px; height: 13px; line-height: 13px; text-align: center; font-size: 10px; color: #8a7d68; background: #2b2620; border: 1px solid #110f0c; cursor: default; }
.pip.on { color: #000; background: #0dc10d; }
.bar { position: relative; height: 16px; margin: 4px 2px; background: #2b2620; border: 1px solid #110f0c; }
.bar > div { position: absolute; inset: 0 auto 0 0; background: #0b7a0b; }
.bar > span { position: relative; display: block; text-align: center; line-height: 16px; color: #fff; text-shadow: 1px 1px 0 #000; }
.window .w-body:has(.clog) { display: flex; flex-direction: column; overflow: hidden; }
.clog { flex: 1; min-height: 0; display: grid; grid-template-columns: 150px 1fr; gap: 6px; }
.clog-pages, .clog-main { overflow-y: auto; min-height: 0; background: #2b2620; border: 1px solid #110f0c; }
.clog-page { padding: 1px 4px; color: var(--orange); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.clog-page:hover { background: #3e3529; }
.clog-page.active { background: #5a4e3e; color: #fff; }
.clog-page.qs-done:not(.active) { color: #0dc10d; }
.clog-main { padding: 4px 6px; }
.clog-title { color: var(--orange); font-family: "RS Bold 12"; }
.clog-meta { color: var(--orange); margin-bottom: 4px; } .clog-meta .v { color: #fff; }
.clog-grid { display: grid; grid-template-columns: repeat(auto-fill, 40px); grid-auto-rows: 36px; gap: 2px; }
.clog-item { position: relative; display: flex; align-items: center; justify-content: center; cursor: default; }
.clog-item img { max-width: 36px; max-height: 32px; opacity: 0.3; filter: grayscale(0.6); }
.clog-item.got img { opacity: 1; filter: none; }
.clog-item .q { position: absolute; left: 1px; top: -2px; font-family: "RS Plain 11"; text-shadow: 1px 1px 0 #000; }
.window-layer.fullscreen .clog { grid-template-columns: 1fr; grid-template-rows: minmax(0, 35%) minmax(0, 1fr); }
.window-layer.fullscreen .clog-page { padding: 6px; }

/* Equipment tab */
.equip { position: relative; width: 186px; height: 200px; margin: 4px auto 0; }
.equip .eslot { position: absolute; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; }
.equip .eslot.filled { background: #3c3428; border: 1px solid #1f1b15; box-shadow: inset 1px 1px 0 #564b3c, inset -1px -1px 0 #2a241c; }
.equip .eslot.filled img { max-width: 32px; max-height: 30px; }
.equip .lines { position: absolute; inset: 0; pointer-events: none; }

/* Tooltip (yellow box, like the skills tab) */
.tooltip { position: absolute; z-index: 50; pointer-events: none; display: none; padding: 2px 4px;
  background: #ffffa0; color: #000; border: 1px solid #000; text-shadow: none; font-family: "RS Plain 11"; line-height: 13px; white-space: pre; }
.tooltip.on { display: block; }

/* Farming */
.f-row { display: flex; align-items: center; gap: 4px; padding: 1px 2px; min-height: 24px; cursor: pointer; border-bottom: 1px solid #2f2a22; }
.f-row:hover { background: rgba(255,255,255,0.05); }
.f-row img { width: 22px; height: 20px; object-fit: contain; flex: none; }
.f-row .n { flex: 1; color: var(--orange); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.f-row .n small { color: #c9b98f; font-family: "RS Plain 11"; }
.f-row .v { white-space: nowrap; text-align: right; }
.f-grow { color: var(--yellow); } .f-ready { color: #00ff00; } .f-empty { color: #8a7d68; } .f-done { color: #00ff00; } .f-todo { color: #ff4040; }
.f-head { color: #c9b98f; font-family: "RS Bold 12"; margin: 8px 0 2px; border-bottom: 1px solid #6b5f4c; }
.f-head:first-child { margin-top: 0; }
.f-contract { margin: 2px 0 6px; padding: 4px; background: rgba(0,0,0,0.25); border: 1px solid #1f1b15; text-align: center; }
.f-contract .c1 { color: var(--orange); font-family: "RS Bold 12"; }
.f-contract .c2 { color: #fff; }
.f-list { display: grid; grid-template-columns: 1fr; }
.window .f-list { grid-template-columns: 1fr; }
.f-patch { display: grid; grid-template-columns: 34px 1fr auto; align-items: center; gap: 2px 6px; padding: 3px 2px; border-bottom: 1px solid #2f2a22; }
.f-patch > img { width: 30px; height: 28px; object-fit: contain; grid-column: 1; grid-row: 1 / span 2; }
.f-patch .n { grid-column: 2; grid-row: 1; }
.f-patch .s { grid-column: 2; grid-row: 2; }
.f-patch .n { color: var(--orange); }
.f-patch .s { font-family: "RS Plain 11"; }
.f-patch .ctl { grid-column: 3; grid-row: 1 / span 2; display: flex; gap: 3px; align-items: center; justify-content: flex-end; flex-wrap: wrap; max-width: 210px; }
.f-sel { font: inherit; font-family: "RS Plain 11"; color: #fff; background: #2b2620; border: 1px solid #110f0c; padding: 1px; max-width: 110px; }
.f-btn { font: inherit; font-family: "RS Plain 11"; color: var(--orange); cursor: pointer; padding: 2px 6px; white-space: nowrap;
  background: linear-gradient(#5a4e3e, #3e3529); border: 1px solid #110f0c; box-shadow: inset 0 0 0 1px #6e6352; text-shadow: 1px 1px 0 #000; }
.f-btn:hover { color: #fff; }
.f-btn.green { color: #00ff00; }
.f-btn.busy { opacity: 0.5; pointer-events: none; }
.f-top { display: flex; gap: 4px; margin: 0 0 6px; }
.f-top .stone-btn { margin: 0; flex: 1; }
.f-icon-btn { width: 30px; flex: none; display: flex; align-items: center; justify-content: center; color: var(--orange); cursor: pointer;
  background: linear-gradient(#5a4e3e, #3e3529); border: 1px solid #110f0c; box-shadow: inset 0 0 0 1px #6e6352; }
.f-icon-btn:hover { color: #fff; }
.f-big { display: grid; grid-template-columns: 34px 1fr auto; column-gap: 6px; align-items: center; margin: 2px 0 4px; padding: 4px;
  cursor: pointer; background: rgba(0,0,0,0.25); border: 1px solid #1f1b15; box-shadow: inset 0 0 0 1px #4a4033; }
.f-big:hover { background: rgba(255,255,255,0.05); }
.f-big > img { grid-column: 1; grid-row: 1 / span 3; width: 32px; height: 30px; object-fit: contain; }
.f-big .b-n { grid-column: 2; grid-row: 1; color: var(--orange); font-family: "RS Bold 12"; }
.f-big .b-v { grid-column: 3; grid-row: 1; text-align: right; white-space: nowrap; }
.f-big .b-c { grid-column: 2 / -1; grid-row: 2; color: #fff; }
.f-big .b-t { grid-column: 2 / -1; grid-row: 3; color: #c9b98f; font-family: "RS Plain 11"; }
.f-big .b-p { grid-column: 1 / -1; grid-row: 4; margin-top: 3px; padding-top: 2px; border-top: 1px solid #3a332a; font-family: "RS Plain 11"; }
.f-big .b-l { display: flex; justify-content: space-between; gap: 6px; color: #c9b98f; line-height: 14px; }
.f-seg { display: flex; }
.f-seg .f-btn + .f-btn { border-left: none; }
.f-btn.on { color: #fff; background: linear-gradient(#7a2a1e, #5a1d14); box-shadow: inset 0 0 0 1px #a2442f; }
.f-pref.off img, .f-pref.off .n { opacity: 0.45; }
.f-pref .f-btn { min-width: 54px; }
.f-note { color: #c9b98f; font-family: "RS Plain 11"; margin: 4px 0; line-height: 13px; }
.f-off { display: flex; align-items: center; gap: 6px; }
.f-off .val { min-width: 34px; text-align: center; color: #fff; }
.client.stacked .f-patch, .window-layer.fullscreen .f-patch { grid-template-columns: 34px 1fr; }
.client.stacked .f-patch .ctl, .window-layer.fullscreen .f-patch .ctl { grid-row: 3; grid-column: 1 / -1; max-width: none; justify-content: flex-start; }

/* Mobile: interface windows cover the whole screen instead of the game area at the bottom.
   The layer is moved out of the scaled client, so it needs the client's colours and font. */
.window-layer.fullscreen { position: fixed; inset: 0; z-index: 1000; display: none;
  padding: env(safe-area-inset-top, 0) env(safe-area-inset-right, 0) env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0);
  background: #2b2620;
  --orange: #ff981f; --yellow: #ffff00; --green: #0dc10d; --red: #ff0000; --cyan: #00ffff;
  --stone: #3e3529; --stone-dark: #2b2620; --stone-light: #5b5143; --line: #1c1813;
  font-family: "RS Plain 12", Verdana, sans-serif; font-size: 16px; color: #fff; text-shadow: 1px 1px 0 #000; user-select: none; }
.window-layer.fullscreen.open { display: flex; }
.window-layer.fullscreen .window { width: 100%; max-width: none; height: 100%; max-height: none; border: none; box-shadow: none; }
.window-layer.fullscreen .w-title { padding: 12px 52px; font-size: 18px; }
.window-layer.fullscreen .w-close { width: 40px; height: 40px; line-height: 38px; font-size: 22px; top: 3px; right: 6px; }
.window-layer.fullscreen .w-tabs { padding: 6px 6px 0; }
.window-layer.fullscreen .w-tab { padding: 9px 0; }
.window-layer.fullscreen .w-body { margin: 0 6px 6px; padding: 6px 8px; }
.window-layer.fullscreen .f-btn { padding: 7px 12px; font-size: 15px; }
.window-layer.fullscreen .f-sel { padding: 6px 4px; max-width: none; font-size: 15px; }
.window-layer.fullscreen .f-patch { padding: 6px 2px; }
.window-layer.fullscreen .kc-list { grid-template-columns: 1fr; }
`;

class OsrsHubCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    // Error events don't bubble, so listen in the capture phase: retry failed local item icons from RuneLite.
    this.shadowRoot.addEventListener("error", (e) => {
      const img = e.target;
      const m = img?.tagName === "IMG" && !img.dataset.retried && /\/runelite_items\/(\d+)\.png$/.exec(img.getAttribute("src") || "");
      if (m) { img.dataset.retried = "1"; img.src = ITEM_ICON_REMOTE(m[1]); }
    }, true);
    this._tab = "skills";
    this._chatFilter = "all";
    this._chat = [];
    this._seenEvents = {};
    this._seenLevels = {};
    this._initialised = false;
    this._sig = "";
    this._notifyQueue = [];
    this._levelQueue = [];
    this._farmSel = {};
  }

  static getStubConfig() {
    return { username: "your_username" };
  }

  setConfig(config) {
    if (!config || !config.username) throw new Error("osrs-hub-card: set 'username' (as used in the sensor entity ids)");
    this._config = config;
    this._base = (config.asset_base || DEFAULT_BASE).replace(/\/?$/, "/");
    this._user = String(config.username).toLowerCase().replace(/[\s-]+/g, "_");
    loadFonts(this._base);
    this._build();
  }

  getCardSize() { return 10; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  // ---------- entity helpers ----------
  _id(suffix) { return `sensor.runelite_${this._user}_${suffix}`; }
  _st(suffix) { return this._hass?.states[this._id(suffix)]; }
  _attr(suffix, key) { return this._st(suffix)?.attributes?.[key]; }
  _img(path) { return `${this._base}img/${path}.png`; }

  _runeliteEntities() {
    if (!this._hass) return [];
    const pre1 = `sensor.runelite_${this._user}_`;
    const pre2 = `event.runelite_${this._user}_`;
    return Object.keys(this._hass.states).filter((e) => e.startsWith(pre1) || e.startsWith(pre2));
  }

  // ---------- skeleton ----------
  _build() {
    const root = this.shadowRoot;
    root.innerHTML = `
      <style>${STYLE.replaceAll("BASE/", this._base)}</style>
      <ha-card>
        <div class="scaler">
          <div class="client">
            <div class="header">
              <span class="dot"></span><span class="name"></span><span class="world"></span>
              <span class="spacer"></span><span class="activity"></span>
            </div>
            <div class="game">
              <div class="hover-text"></div>
              <div class="xp-counter"><img src="${this._img("ui/skills_icon")}"><span class="xp"></span></div>
              <div class="game-home"></div>
              <div class="notify-area"></div>
              <div class="window-layer"><div class="window">
                <div class="w-title"><span class="w-name"></span><div class="w-close" title="Close">✕</div></div>
                <div class="w-tabs"></div>
                <div class="w-body"></div>
              </div></div>
            </div>
            <div class="chat">
              <div class="chat-log"></div>
              <div class="levelup"><img><div class="txt"><div class="l1"></div><div class="l2"></div><div class="l3">Click here to continue</div></div><div class="fireworks"></div></div>
              <div class="chat-tabs">
                <div class="chat-tab active" data-f="all">All</div>
                <div class="chat-tab" data-f="game">Game</div>
                <div class="chat-tab" data-f="drops">Collection</div>
                <div class="chat-tab" data-f="tasks">Tasks</div>
                <div class="chat-tab" data-f="clear">Clear</div>
              </div>
            </div>
            <div class="side">
              <div class="orbs"></div>
              <div class="tabs top">${TABS_TOP.map((t) => this._tabHtml(t)).join("")}</div>
              <div class="panel"><div class="panel-inner"></div></div>
              <div class="tabs bottom">${TABS_BOTTOM.map((t) => this._tabHtml(t)).join("")}</div>
            </div>
          </div>
        </div>
        <div class="tooltip"></div>
      </ha-card>`;

    this.$ = (sel) => root.querySelector(sel);
    root.querySelectorAll(".tab").forEach((el) => el.addEventListener("click", () => this._selectTab(el.dataset.tab)));
    root.querySelectorAll(".chat-tab").forEach((el) => el.addEventListener("click", () => this._chatTab(el.dataset.f)));
    this.$(".w-close").addEventListener("click", () => this.closeWindow());
    this.$(".window-layer").addEventListener("click", (e) => { if (e.target === e.currentTarget) this.closeWindow(); });
    this.$(".levelup").addEventListener("click", () => this._nextLevelUp());

    // Hover text + tooltips, driven by data attributes on elements.
    root.addEventListener("mouseover", (e) => this._onHover(e));
    root.addEventListener("mousemove", (e) => this._moveTooltip(e));
    root.addEventListener("mouseout", (e) => { if (!e.relatedTarget || !this.shadowRoot.contains(e.relatedTarget)) this._clearHover(); });
    root.addEventListener("click", (e) => this._onAction(e));
    root.addEventListener("change", (e) => {
      const s = e.target.closest?.("[data-crop-for]");
      if (s) this._farmSel[s.dataset.cropFor] = s.value;
    });
    this._startTicker();

    this._ro = new ResizeObserver(() => this._fit());
    this._ro.observe(this);
    this._selectTab(this._tab, true);
  }

  _tabHtml(t) {
    return `<div class="tab ${t.mobileOnly ? "mobile-only" : ""}" data-tab="${t.id}" data-hover="${esc(t.title)}"><img src="${this._img("ui/" + t.icon)}" alt=""></div>`;
  }

  // Scale the fixed-size client to the card width, and stack it on narrow screens.
  _fit() {
    const client = this.$(".client");
    const scaler = this.$(".scaler");
    const card = this.$("ha-card");
    const w = this.clientWidth;
    if (!w || !client) return;
    const stacked = w < 560;
    if (stacked !== this._stacked) {
      this._stacked = stacked;
      client.classList.toggle("stacked", stacked);
      // Move the chatbox into the side panel on narrow screens, and back below the game screen on wide ones.
      const chat = this.$(".chat");
      if (stacked) this.$(".panel").appendChild(chat);
      else client.insertBefore(chat, this.$(".side"));
      if (!stacked && this._tab === "chat") this._selectTab("skills");
      // Windows open full screen on narrow screens, and over the game screen on wide ones.
      const layer = this.$(".window-layer");
      layer.classList.toggle("fullscreen", stacked);
      if (stacked) this.$("ha-card").appendChild(layer);
      else this.$(".game").appendChild(layer);
    }
    const native = stacked ? 260 : 765;
    const scale = Math.min(this._config.max_scale || 2, w / native);
    scaler.style.transform = `scale(${scale})`;
    card.style.height = `${client.offsetHeight * scale}px`;
    this._scale = scale;
  }

  // ---------- hass updates ----------
  set hass(hass) {
    this._hass = hass;
    if (!this.$) return;
    const ents = this._runeliteEntities();
    const sig = ents.map((e) => hass.states[e]?.last_updated).join("|");
    if (sig === this._sig) return;
    this._sig = sig;
    this._detectChanges(ents);
    this._renderHeader();
    this._renderOrbs();
    this._renderXp();
    this._renderPanel();
    this._farmCheckReady();
    if (this._windowRender && !this._selectFocused()) this._windowRender();
    if (!this._initialised) {
      this._initialised = true;
      this._chatMsg("game", "Welcome to Old School RuneScape.");
      this._chatMsg("help", "This chat shows what your RuneLite plugin reports while this dashboard is open: collection log items, combat tasks, achievement diaries, quests, level-ups, idle alerts and the Gem Crab.", "info");
      this._chatMsg("help", "Use the tabs below to filter: Game (level-ups, idle, Gem Crab), Collection (new log items) and Tasks (combat tasks, diaries, quests).", "info");
      for (const m of [].concat(this._config.startup_messages || [])) this._chatMsg("help", String(m), "info");
      requestAnimationFrame(() => this._fit());
    }
  }

  // Turn new event-entity states and level increases into chat messages and popups.
  _detectChanges(ents) {
    const first = !this._initialised;
    for (const e of ents) {
      const st = this._hass.states[e];
      if (e.startsWith("event.")) {
        const prev = this._seenEvents[e];
        this._seenEvents[e] = st.state;
        if (first || prev === st.state || !st.state || st.state === "unknown" || st.state === "unavailable") continue;
        this._handleEvent(e.split(`runelite_${this._user}_`)[1], st.attributes);
      } else if (e.includes("_skill_") && !e.endsWith("_skill_total")) {
        const lvl = Number(st.attributes?.level);
        const prev = this._seenLevels[e];
        this._seenLevels[e] = lvl;
        if (!first && prev && lvl > prev) {
          this.levelUp(e.split("_skill_")[1], lvl);
        }
      }
    }
  }

  _handleEvent(kind, a) {
    switch (kind) {
      case "collection_log":
        this.notify({ title: "Collection log", icon: "ui/collection_log_icon", body: `New item:<br><span class="hl">${esc(a.item_name)}</span>` });
        this._chatMsg("drops", `New item added to your collection log: ${esc(a.item_name)}`, "notice");
        break;
      case "combat_task":
        this.notify({ title: "Combat Task Completed!", icon: "ui/combat_achievements_icon", body: `Task Completed: <span class="hl">${esc(a.task_name)}</span>${a.tier && a.tier !== "unknown" ? `<br>(${esc(cap(a.tier))})` : ""}` });
        this._chatMsg("tasks", `Congratulations, you've completed ${a.tier && a.tier !== "unknown" ? esc(a.tier) + " " : ""}combat task: ${esc(a.task_name)}.`, "good");
        break;
      case "achievement_diary":
        this.notify({ title: "Achievement Diary", icon: "ui/achievement_diaries_icon", body: `Well done! You have completed:<br><span class="hl">${esc(a.task_name)}</span>` });
        this._chatMsg("tasks", `Well done! You have completed ${a.tier ? esc(a.tier) + " " : ""}task: ${esc(a.task_name)}.`, "good");
        break;
      case "quest":
        this.notify({ title: "Quest complete!", icon: "ui/quest_point_icon", body: `Congratulations! You have completed<br><span class="hl">${esc(a.quest)}</span>` });
        this._chatMsg("tasks", `Congratulations, you've completed a quest: ${esc(a.quest)}`, "good");
        break;
      case "idle":
        this._chatMsg("game", a.event_type === "active" ? "You are no longer idle." : "You are now idle.", "info");
        break;
      case "gem_crab":
        if (a.event_type === "can_mine") {
          this.notify({ title: "Gem Crab", body: `The Gem Crab can be mined${a.world ? ` on world <span class="hl">${esc(a.world)}</span>` : ""}!` });
          this._chatMsg("game", "The Gem Crab has been defeated and can be mined.", "notice");
        } else {
          this._chatMsg("game", `Gem Crab health: ${esc(a.hp_percent)}%`, "info");
        }
        break;
      default:
        break; // varbit etc.: not shown
    }
  }

  // ---------- popups (public, so they can be tested) ----------
  notify({ title, body, icon, timeout = 6000 }) {
    const area = this.$(".notify-area");
    const el = document.createElement("div");
    el.className = "notify";
    el.innerHTML = `<div class="title">${icon ? `<img src="${this._img(icon)}">` : ""}${esc(title)}</div><div class="body">${body}</div>`;
    const remove = () => { el.classList.add("out"); setTimeout(() => el.remove(), 400); };
    el.addEventListener("click", remove);
    area.appendChild(el);
    while (area.children.length > 3) area.firstChild.remove();
    setTimeout(remove, timeout);
  }

  levelUp(skill, level) {
    this._levelQueue.push({ skill, level });
    const name = cap(skill);
    this._chatMsg("game", `Congratulations, you've just advanced your ${name} level. You are now level ${level}.`, "info");
    // On narrow screens the level-up dialog lives in the chat tab, so bring it forward.
    if (this._stacked) this._selectTab("chat");
    if (this._levelQueue.length === 1) this._showLevelUp();
  }

  _showLevelUp() {
    const next = this._levelQueue[0];
    const box = this.$(".levelup");
    if (!next) { box.classList.remove("open"); return; }
    const name = cap(next.skill);
    const an = /^[aeiou]/i.test(name) ? "an" : "a";
    box.querySelector("img").src = this._img(`skills/${next.skill}`);
    box.querySelector(".l1").textContent = `Congratulations, you just advanced ${an} ${name} level.`;
    box.querySelector(".l2").textContent = `Your ${name} level is now ${next.level}.`;
    box.classList.add("open");
    this._fireworks();
  }

  _nextLevelUp() {
    this._levelQueue.shift();
    this._showLevelUp();
  }

  _fireworks() {
    const fw = this.$(".fireworks");
    fw.innerHTML = "";
    const colours = ["#ff981f", "#ffff00", "#00ffff", "#ff4040", "#40ff40"];
    for (let i = 0; i < 36; i++) {
      const s = document.createElement("span");
      const ang = Math.random() * Math.PI * 2;
      const dist = 30 + Math.random() * 60;
      s.style.left = `${8 + Math.random() * 10}%`;
      s.style.top = "50%";
      s.style.background = colours[i % colours.length];
      s.style.setProperty("--dx", `${Math.cos(ang) * dist}px`);
      s.style.setProperty("--dy", `${Math.sin(ang) * dist}px`);
      s.style.animationDelay = `${Math.random() * 0.3}s`;
      fw.appendChild(s);
    }
  }

  openWindow(title, render, tabs, startTab) {
    this._windowTabs = tabs || null;
    this._windowTab = tabs ? (tabs.includes(startTab) ? startTab : tabs[0]) : null;
    this._windowTitle = title;
    this._windowRenderFn = render;
    this._windowRender = () => {
      this.$(".w-name").textContent = this._windowTitle;
      const tabEl = this.$(".w-tabs");
      tabEl.innerHTML = this._windowTabs
        ? this._windowTabs.map((t) => `<div class="w-tab ${t === this._windowTab ? "active" : ""}" data-wtab="${esc(t)}">${esc(t)}</div>`).join("")
        : "";
      tabEl.querySelectorAll(".w-tab").forEach((el) => el.addEventListener("click", () => { this._windowTab = el.dataset.wtab; this._windowRender(); }));
      const body = this.$(".w-body");
      const keep = {};
      body.querySelectorAll("[data-scroll]").forEach((el) => { keep[el.dataset.scroll] = el.scrollTop; });
      body.innerHTML = this._windowRenderFn(this._windowTab);
      body.querySelectorAll("[data-scroll]").forEach((el) => { if (keep[el.dataset.scroll]) el.scrollTop = keep[el.dataset.scroll]; });
    };
    this._windowRender();
    this.$(".window-layer").classList.add("open");
  }

  closeWindow() {
    this.$(".window-layer").classList.remove("open");
    this._windowRender = null;
  }

  // ---------- chat ----------
  _chatMsg(channel, html, cls = "game") {
    const now = new Date();
    const t = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    this._chat.unshift({ channel, html, cls, t });
    this._chat.length = Math.min(this._chat.length, 100);
    this._renderChat();
    // Flash the Chat tab for new messages when the chat is out of sight, like a game tab does.
    if (this._initialised && this._stacked && this._tab !== "chat") {
      this.shadowRoot.querySelector('.tab[data-tab="chat"]')?.classList.add("flash");
    }
  }

  _chatTab(f) {
    if (f === "clear") { this._chat = []; this._renderChat(); return; }
    this._chatFilter = f;
    this.shadowRoot.querySelectorAll(".chat-tab").forEach((el) => el.classList.toggle("active", el.dataset.f === f));
    this._renderChat();
  }

  _renderChat() {
    const list = this._chat.filter((m) => this._chatFilter === "all" || m.channel === this._chatFilter);
    const empty = {
      all: "No messages yet. Events from your RuneLite plugin will appear here.",
      game: "No game messages yet. Level-ups, idle alerts and the Gem Crab appear here.",
      drops: "No new collection log items yet.",
      tasks: "No completed combat tasks, diary tasks or quests yet.",
    }[this._chatFilter];
    this.$(".chat-log").innerHTML = list.length
      ? list.map((m) => `<div class="msg ${m.cls}"><span class="t">[${m.t}]</span>${m.html}</div>`).join("")
      : `<div class="msg" style="color:#5e4f33">${empty}</div>`;
  }

  // ---------- header / orbs / xp ----------
  _renderHeader() {
    const online = this._attr("status", "is_online");
    const world = this._attr("status", "world");
    this.$(".dot").classList.toggle("on", !!online);
    this.$(".dot").dataset.hover = online ? "Online" : "Offline";
    this.$(".name").textContent = this._config.username;
    this.$(".world").textContent = online && world && world !== "N/A" ? `World ${world}` : "Logged out";
    const act = this._st("current_activity")?.state;
    this.$(".activity").textContent = act && act !== "unknown" && act !== "unavailable" ? act : "";
    this.$(".game-home").textContent = this._config.home_text ?? "";
  }

  _renderOrbs() {
    const hpMax = Number(this._attr("skill_hitpoints", "level")) || Number(this._attr("health", "max_health")) || 99;
    const prMax = Number(this._attr("skill_prayer", "level")) || Number(this._attr("prayer", "max_prayer")) || 99;
    const orbs = [
      { key: "health", icon: "hitpoints_orb", cur: this._attr("health", "current_health"), max: hpMax, label: "Hitpoints" },
      { key: "prayer", icon: "prayer_orb", cur: this._attr("prayer", "current_prayer"), max: prMax, label: "Prayer" },
      { key: "run_energy", icon: "run_energy_orb", cur: this._attr("run_energy", "current_run_energy"), max: 100, label: "Run energy" },
      { key: "special_attack", icon: "special_attack_orb", cur: this._attr("special_attack", "current_special_attack"), max: 100, label: "Special attack" },
    ];
    this.$(".orbs").innerHTML = orbs.map((o) => {
      const cur = Number(o.cur);
      const known = !isNaN(cur) && o.cur !== undefined && o.cur !== null;
      const frac = known ? cur / o.max : 1;
      const drained = Math.round((1 - Math.max(0, Math.min(1, frac))) * 24);
      return `<div class="orb" data-hover="${o.label}: ${known ? `${cur}/${o.max}` : "unknown"}">
        <div class="num" style="color:${known ? orbColor(frac) : "#888"}">${known ? cur : "–"}</div>
        <div class="orb-fill"><img src="${this._img("ui/" + o.icon)}"><div class="drain" style="height:${drained}px"></div></div>
      </div>`;
    }).join("");
  }

  _renderXp() {
    const total = this._st("skill_total");
    this.$(".xp").textContent = total ? fmt(total.attributes?.xp ?? total.state) : "–";
    this.$(".xp-counter").dataset.hover = "Total XP";
  }

  // ---------- side panel ----------
  _selectTab(id, silent) {
    this._tab = id;
    this.shadowRoot.querySelectorAll(".tab").forEach((el) => el.classList.toggle("active", el.dataset.tab === id));
    this.$(".panel").classList.toggle("chat-open", id === "chat");
    if (id === "chat") this.shadowRoot.querySelector('.tab[data-tab="chat"]')?.classList.remove("flash");
    if (!silent || this._hass) this._renderPanel();
  }

  _renderPanel() {
    const inner = this.$(".panel-inner");
    if (!inner || this._tab === "chat") return;
    if (!this._hass) { inner.innerHTML = `<div class="p-empty">Loading…</div>`; return; }
    const r = {
      skills: () => this._panelSkills(),
      inventory: () => this._panelInventory(),
      equipment: () => this._panelEquipment(),
      combat: () => this._panelCombat(),
      slayer: () => this._panelSlayer(),
      prayer: () => this._panelStatus(),
      quests: () => this._panelQuests(),
      collection: () => this._panelCollection(),
      diaries: () => this._panelDiaries(),
      tasks: () => this._panelTasks(),
      summary: () => this._panelSummary(),
      farming: () => this._panelFarming(),
      settings: () => this._panelSettings(),
    }[this._tab];
    inner.innerHTML = r ? r() : "";
  }

  _panelPlaceholder(title, text) {
    return `<div class="p-title">${esc(title)}</div><div class="p-empty">${esc(text)}</div>`;
  }

  _panelSkills() {
    const cells = SKILL_ORDER.map((s) => {
      const a = this._st(`skill_${s}`)?.attributes;
      if (!a) return `<div class="skill" data-hover="${cap(s)}"><img src="${this._img("skills/" + s)}"></div>`;
      const lvl = a.level ?? 1;
      const xp = Number(a.xp ?? 0);
      const next = lvl < 99 ? XP_TABLE[lvl + 1] : null;
      const tip = [`${cap(s)} XP: ${fmt(xp)}`];
      if (next) tip.push(`Next level at: ${fmt(next)}`, `Remaining XP: ${fmt(next - xp)}`);
      if (a.rank && a.rank > 0) tip.push(`Rank: ${fmt(a.rank)}`);
      return `<div class="skill" data-tip="${esc(tip.join("\n"))}">
        <img src="${this._img("skills/" + s)}">
        <div class="lv"><span class="top">${lvl}</span><span class="slash">/</span><span class="bot">${lvl}</span></div>
      </div>`;
    }).join("");
    const total = this._st("skill_total")?.attributes;
    return `<div class="skills">${cells}<div class="total" data-tip="${esc(`Total XP: ${fmt(total?.xp)}`)}">Total level: ${fmt(total?.level)}</div></div>`;
  }

  _panelInventory() {
    const a = this._st("inventory")?.attributes;
    if (!a) return this._panelPlaceholder("Inventory", "No inventory data yet.");
    const slots = new Array(a.total_slots || 28).fill(null);
    for (const it of a.items || []) if (it.slot >= 0 && it.slot < slots.length) slots[it.slot] = it;
    return `<div class="inv">${slots.map((it) => {
      if (!it) return `<div class="slot"></div>`;
      const q = it.quantity > 1 || it.noted ? stackText(it.quantity) : null;
      return `<div class="slot" data-hover="Use|${esc(it.name)}" data-tip="${esc(`${it.name}${it.quantity > 1 ? ` x ${fmt(it.quantity)}` : ""}`)}">
        <img src="${ITEM_ICON(it.id)}" alt="${esc(it.name)}" loading="lazy">${q ? `<span class="q ${q.cls}">${q.text}</span>` : ""}
      </div>`;
    }).join("")}</div>`;
  }

  _panelEquipment() {
    const worn = this._st("equipment")?.attributes?.worn || {};
    const cell = 52, off = 23;
    const pos = (slot) => {
      const [c, r] = EQUIP_SLOTS[slot];
      return { x: off + (c - 1) * cell, y: (r - 1) * 40 };
    };
    const slots = Object.keys(EQUIP_SLOTS).map((slot) => {
      const { x, y } = pos(slot);
      const it = worn[slot];
      if (!it) return `<div class="eslot" style="left:${x}px;top:${y}px" data-hover="${cap(slot)} slot"><img src="${this._img("ui/" + EQUIP_SLOT_ICON[slot])}"></div>`;
      const q = it.quantity > 1 ? stackText(it.quantity) : null;
      return `<div class="eslot filled" style="left:${x}px;top:${y}px" data-hover="Remove|${esc(it.name)}" data-tip="${esc(it.name)}">
        <img src="${ITEM_ICON(it.id)}" alt="${esc(it.name)}" loading="lazy">${q ? `<span class="q ${q.cls}" style="position:absolute;left:1px;top:-2px">${q.text}</span>` : ""}
      </div>`;
    }).join("");
    // Connecting lines between slots, like the game.
    const line = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f1b15" stroke-width="3"/>`;
    const mid = (slot) => { const { x, y } = pos(slot); return [x + 18, y + 18]; };
    const lines = [
      [mid("head"), mid("amulet")], [mid("amulet"), mid("body")], [mid("body"), mid("legs")], [mid("legs"), mid("boots")],
      [mid("cape"), mid("amulet")], [mid("amulet"), mid("ammo")],
      [mid("weapon"), mid("body")], [mid("body"), mid("shield")],
      [mid("weapon"), mid("gloves")], [mid("shield"), mid("ring")],
    ].map(([[a, b], [c, d]]) => line(a, b, c, d)).join("");
    return `<div class="equip"><svg class="lines" width="186" height="200">${lines}</svg>${slots}</div>`;
  }

  _activities() {
    const out = [];
    const pre = `sensor.runelite_${this._user}_`;
    for (const [e, st] of Object.entries(this._hass.states)) {
      if (!e.startsWith(pre)) continue;
      const a = st.attributes || {};
      if (!("score" in a) || !("rank" in a) || "level" in a) continue;
      const key = e.slice(pre.length);
      let group = "Bosses";
      if (key.startsWith("clue_scrolls")) group = "Clues";
      else if (RAIDS.some((r) => key.startsWith(r))) group = "Raids";
      else if (OTHER_ACTIVITIES.some((r) => key.startsWith(r)) || ["wintertodt", "tempoross", "zalcano"].includes(key)) group = "Other";
      out.push({ key, name: a.name || key, score: Number(a.score), rank: Number(a.rank), group });
    }
    return out.sort((x, y) => x.name.localeCompare(y.name));
  }

  _kcRows(list) {
    if (!list.length) return `<div class="p-empty">Nothing here yet.</div>`;
    return `<div class="kc-list">${list.map((b) => {
      const has = b.score > 0;
      return `<div class="kc-row" data-tip="${esc(`${b.name}\nKill count: ${has ? fmt(b.score) : "not ranked"}${b.rank > 0 ? `\nRank: ${fmt(b.rank)}` : ""}`)}">
        <span class="n">${esc(b.name)}</span><span class="v ${has ? "" : "zero"}">${has ? fmt(b.score) : "–"}</span></div>`;
    }).join("")}</div>`;
  }

  _panelCombat() {
    const top = this._activities().filter((a) => a.group !== "Other" && a.score > 0).sort((a, b) => b.score - a.score).slice(0, 10);
    return `<div class="p-title">Boss log</div>
      ${top.length ? top.map((b) => `<div class="p-row"><span class="k">${esc(b.name)}</span><span class="v">${fmt(b.score)}</span></div>`).join("") : `<div class="p-empty">No ranked kill counts yet.</div>`}
      <button class="stone-btn" data-action="open-bosslog">Open boss log</button>`;
  }

  _panelSlayer() {
    const a = this._st("slayer_task")?.attributes || {};
    const has = a.task && a.task !== "None";
    return `<div class="p-title">Slayer</div>
      ${has ? `<div class="p-sub">Your task: <span style="color:#fff">${esc(a.remaining_amount)} x ${esc(a.task)}</span>${a.task_location ? `<br>in ${esc(a.task_location)}` : ""}</div>`
            : `<div class="p-sub">You have no slayer task.</div>`}
      <div class="p-row"><span class="k">Task streak</span><span class="v">${fmt(a.streak)}</span></div>
      <div class="p-row"><span class="k">Slayer points</span><span class="v">${fmt(a.points)}</span></div>
      ${has && a.initial_amount ? `<div class="p-row"><span class="k">Progress</span><span class="v">${fmt(a.initial_amount - a.remaining_amount)} / ${fmt(a.initial_amount)}</span></div>` : ""}`;
  }

  _panelStatus() {
    const effects = this._attr("status_effects", "current_status_effects") || [];
    const aggro = this._st("aggression");
    return `<div class="p-title">Status</div>
      ${effects.length ? effects.map((e) => `<div class="p-row"><span class="k">${esc(cap(e.name))}</span><span class="v">${esc(e.number)}</span></div>`).join("") : `<div class="p-sub">No status effects.</div>`}
      <div class="p-row"><span class="k">Aggression</span><span class="v">${esc(aggro?.state ?? "–")}</span></div>`;
  }

  // ---------- account progress (synced by the plugin) ----------
  // Quest list like in game: red not started, yellow in progress, green finished.
  _panelQuests() {
    const a = this._st("quests")?.attributes;
    if (!Array.isArray(a?.quests)) {
      const l = this._st("last_quest")?.attributes || {};
      return `<div class="p-title">Quest List</div>
        <div class="p-row"><span class="k">Quest points</span><span class="v">${fmt(l.quest_points)}</span></div>
        <div class="p-row"><span class="k">Completed</span><span class="v">${fmt(l.completed)} / ${fmt(l.total)}</span></div>
        <div class="p-sub">Last quest: <span style="color:#fff">${esc(l.quest || "–")}</span></div>
        <div class="p-sub">Log in with the RuneLite plugin to sync the full quest list.</div>`;
    }
    const sortKey = (n) => n.replace(/^(The|A|An) /, "").toLowerCase();
    const cls = { FINISHED: "qs-done", IN_PROGRESS: "qs-prog" };
    const list = [...a.quests].sort((x, y) => sortKey(x.name).localeCompare(sortKey(y.name)));
    return `<div class="p-title">Quest List</div>
      <div class="p-row"><span class="k">Quest Points:</span><span class="v">${fmt(a.quest_points)}</span></div>
      <div class="p-row"><span class="k">Completed:</span><span class="v">${fmt(a.completed)} / ${fmt(a.total)}</span></div>
      <div class="p-legend"><span class="qs-done">${fmt(a.completed)}</span> · <span class="qs-prog">${fmt(a.in_progress)}</span> · <span class="qs-todo">${fmt(a.not_started)}</span></div>
      <div class="p-list">${list.map((q) => `<div class="${cls[q.state] || "qs-todo"}">${esc(q.name)}</div>`).join("")}</div>
      ${this._syncedText(a)}`;
  }

  // Achievement diaries: one row per area, coloured like the in-game list, with a pip per tier.
  _panelDiaries() {
    const a = this._st("achievement_diaries")?.attributes;
    if (!a?.diaries) return this._panelPlaceholder("Achievement Diaries", "Log in with the RuneLite plugin to sync your diaries.");
    const tiers = ["easy", "medium", "hard", "elite"];
    const rows = Object.entries(a.diaries).map(([area, t]) => {
      const done = tiers.filter((k) => t?.[k]?.complete).length;
      const cls = done === 4 ? "qs-done" : done ? "qs-prog" : "qs-todo";
      const pips = tiers.map((k) => {
        const d = t?.[k] || {};
        const tip = `${cap(k)}${d.tasks_total ? `: ${d.tasks_completed ?? 0} / ${d.tasks_total}` : d.complete ? ": complete" : ""}`;
        return `<span class="pip ${d.complete ? "on" : ""}" title="${esc(tip)}">${k[0].toUpperCase()}</span>`;
      }).join("");
      return `<div class="d-row"><span class="${cls}">${esc(area)}</span><span class="pips">${pips}</span></div>`;
    }).join("");
    return `<div class="p-title">Achievement Diaries</div>
      <div class="p-row"><span class="k">Tiers completed:</span><span class="v">${fmt(a.completed_tiers)} / ${fmt(a.total_tiers)}</span></div>
      <div class="p-list">${rows}</div>
      ${this._syncedText(a)}`;
  }

  // Combat achievements: points towards the next tier, tasks per tier, then the completed tasks.
  _panelTasks() {
    const a = this._st("combat_achievements")?.attributes;
    if (!a?.tiers) return this._panelPlaceholder("Combat Achievements", "Log in with the RuneLite plugin to sync your combat tasks.");
    const next = a.next_tier ? a.tiers[a.next_tier]?.points_required : null;
    const pct = next ? Math.min(100, Math.round((a.points / next) * 100)) : 100;
    const tiers = Object.entries(a.tiers).map(([k, t]) => {
      const cls = t.completed >= t.total ? "qs-done" : t.completed ? "qs-prog" : "qs-todo";
      const reached = a.points >= t.points_required;
      return `<div class="p-row"><span class="${cls}">${esc(cap(k))}${reached ? " ✓" : ""}</span><span class="v">${fmt(t.completed)} / ${fmt(t.total)}</span></div>`;
    }).join("");
    const done = Array.isArray(a.completed_tasks) ? a.completed_tasks : [];
    return `<div class="p-title">Combat Achievements</div>
      <div class="p-row"><span class="k">Points:</span><span class="v">${fmt(a.points)}</span></div>
      <div class="p-row"><span class="k">Tier:</span><span class="v">${esc(cap(a.current_tier || "none"))}</span></div>
      ${a.next_tier ? `<div class="bar" title="${fmt(a.points_to_next_tier)} points to ${esc(cap(a.next_tier))}"><div style="width:${pct}%"></div><span>${fmt(a.points)} / ${fmt(next)} → ${esc(cap(a.next_tier))}</span></div>` : ""}
      <div class="p-row"><span class="k">Tasks:</span><span class="v">${fmt(a.tasks_completed)} / ${fmt(a.tasks_total)}</span></div>
      ${tiers}
      ${done.length ? `<div class="p-sub">Completed tasks</div><div class="p-list">${[...done].sort().map((n) => `<div class="qs-done">${esc(n)}</div>`).join("")}</div>` : ""}
      ${this._syncedText(a)}`;
  }

  _panelCollection() {
    const ev = this._hass.states[`event.runelite_${this._user}_collection_log`];
    const a = this._st("collection_log")?.attributes;
    const logged = this._st("collections_logged")?.attributes;
    const head = a?.total
      ? `<div class="p-row"><span class="k">Obtained:</span><span class="v">${fmt(a.obtained)} / ${fmt(a.total)}</span></div>
         <div class="bar"><div style="width:${Math.min(100, a.percent ?? (a.obtained / a.total) * 100)}%"></div><span>${a.percent ?? Math.round((a.obtained / a.total) * 1000) / 10}%</span></div>
         ${Object.entries(a.tabs || {}).map(([k, t]) => {
           const cls = t.total && t.obtained >= t.total ? "qs-done" : t.obtained ? "qs-prog" : "qs-todo";
           return `<div class="p-row"><span class="${cls}">${esc(k)}</span><span class="v">${fmt(t.obtained)} / ${fmt(t.total)}</span></div>`;
         }).join("")}`
      : `<div class="p-row"><span class="k">Collections logged</span><span class="v">${logged && logged.score > 0 ? fmt(logged.score) : "–"}</span></div>`;
    return `<div class="p-title">Collection Log</div>
      ${head}
      <div class="p-sub">Latest item: <span style="color:#fff">${esc(ev?.attributes?.item_name || "–")}</span></div>
      <button class="stone-btn" data-action="open-clog">Open collection log</button>
      ${a ? this._syncedText(a) : ""}`;
  }

  _syncedText(a) {
    const t = Date.parse(a?.last_synced);
    return isNaN(t) ? "" : `<div class="p-synced">Synced ${esc(new Date(t).toLocaleString([], { dateStyle: "short", timeStyle: "short" }))}</div>`;
  }

  _panelSummary() {
    const rows = [
      ["Farming contract", this._st("farming_contract")?.state],
      ["Bird houses", this._st("birdhouses")?.state],
      ["Compost bin", this._st("compost_bin")?.state],
      ["Miscellania coffer", this._st("miscellania_coffer")?.state],
      ["Miscellania approval", this._st("miscellania_approval")?.state],
    ];
    return `<div class="p-title">Character Summary</div>
      ${rows.map(([k, v]) => `<div class="p-row"><span class="k">${k}</span><span class="v">${esc(v ?? "–")}</span></div>`).join("")}`;
  }

  // ---------- collection log window ----------
  // Like the in-game log: page list on the left, the selected page's items on the right.
  // Data comes from sensor.runelite_<user>_collection_log_<tab> (pages: {name: {items, item_ids, obtained, total}}).
  _clogWindow(tab) {
    const a = this._st(`collection_log_${tab.toLowerCase()}`)?.attributes;
    const pages = a?.pages || {};
    const names = Object.keys(pages);
    if (!names.length) return `<div class="p-empty">No ${esc(tab)} pages synced yet.<br>Open the collection log in game with the RuneLite plugin running to sync it.</div>`;
    this._clogPage = this._clogPage || {};
    const sel = names.includes(this._clogPage[tab]) ? this._clogPage[tab] : names[0];
    const p = pages[sel] || {};
    const colour = (o, t) => (t && o >= t ? "qs-done" : o ? "qs-prog" : "qs-todo");
    const list = names.map((n) => {
      const q = pages[n] || {};
      return `<div class="clog-page ${n === sel ? "active" : ""} ${q.total && q.obtained >= q.total ? "qs-done" : ""}" data-action="clog-page" data-tab="${esc(tab)}" data-page="${esc(n)}">${esc(n)}</div>`;
    }).join("");
    const got = new Map((p.items || []).map((i) => [Number(i.id), i]));
    const ids = (p.item_ids?.length ? p.item_ids : [...got.keys()]).map(Number);
    const kc = this._activities().find((x) => x.name.toLowerCase() === sel.toLowerCase());
    const grid = ids.map((id) => {
      const it = got.get(id);
      const tip = it ? `${it.name}${it.quantity > 1 ? ` x ${fmt(it.quantity)}` : ""}` : "Not obtained yet";
      return `<div class="clog-item ${it ? "got" : ""}" data-tip="${esc(tip)}"><img src="${ITEM_ICON(id)}" loading="lazy" alt="">${it && it.quantity > 1 ? `<span class="q q-yellow">${esc(shortQty(it.quantity))}</span>` : ""}</div>`;
    }).join("");
    return `<div class="clog">
      <div class="clog-pages" data-scroll="pages-${esc(tab)}">${list}</div>
      <div class="clog-main" data-scroll="items-${esc(tab)}-${esc(sel)}">
        <div class="clog-title">${esc(sel)}</div>
        <div class="clog-meta">Obtained: <span class="${colour(p.obtained, p.total)}">${fmt(p.obtained)}/${fmt(p.total)}</span>${kc && kc.score > 0 ? ` &nbsp; ${esc(tab === "Clues" ? "Completed" : "Kills")}: <span class="v">${fmt(kc.score)}</span>` : ""}</div>
        <div class="clog-grid">${grid || `<div class="p-empty">No items on this page.</div>`}</div>
      </div>
    </div>
    <div class="p-synced">${fmt(a.obtained)}/${fmt(a.total)} in ${esc(tab)} · ${this._syncedText(a).replace(/<[^>]+>/g, "") || "not synced"}</div>`;
  }

  // ---------- farming ----------
  // Where a timer stands: growing (with time t), ready, or a plain text.
  _farmState(suffix) {
    const st = this._st(suffix);
    if (!st) return { cls: "f-empty", text: "Not tracked" };
    const raw = st.attributes?.completion_time;
    const t = raw ? Date.parse(raw) : NaN;
    const valid = !isNaN(t) && t > Date.UTC(2000, 0, 1);
    const s = st.state;
    if (s === "in_progress" && valid) return t > Date.now() ? { cls: "f-grow", growing: true, t } : { cls: "f-ready", ready: true, t };
    if (s === "ready") return { cls: "f-ready", ready: true, t: valid ? t : null };
    if (["unknown", "unavailable", "in_progress", "empty", "", undefined].includes(s)) return { cls: "f-empty", text: "Empty" };
    return { cls: "f-empty", text: cap(String(s).replace(/_/g, " ")) };
  }

  _farmValue(f) {
    if (f.growing) return `<span class="f-grow" data-eta="${f.t}">${etaText(f.t - Date.now())}</span>`;
    if (f.ready) return `<span class="f-ready">Ready</span>`;
    return `<span class="${f.cls}">${esc(f.text)}</span>`;
  }

  _farmTip(name, crop, f) {
    const lines = [name];
    if (crop) lines.push(crop);
    if (f.growing) lines.push(`Fully grown: ${clockText(f.t)}`);
    else if (f.ready && f.t) lines.push(`Fully grown since ${clockText(f.t)}`);
    return lines.join("\n");
  }

  // Every timer on the farming tab: [sensor suffix, name, icon item id, window tab, crop].
  _farmItems() {
    const crops = (id) => {
      const c = this._attr(`${id}_patch`, "crop_type");
      if (!c) return "";
      const known = FARM_CROPS[id]?.find(([k]) => k === c);
      return known ? known[1] : cropName(c);
    };
    return [
      ...FARM_PATCHES.map((p) => [`${p.id}_patch`, p.name, this._attr(`${p.id}_patch`, "crop_item_id") || this._cropIcon(p.id) || p.icon, p.group, crops(p.id)]),
      ...FARM_TIMERS.map((t) => [t.id, t.name, t.icon, "Runs", ""]),
    ];
  }

  _cropIcon(patch) {
    const c = this._attr(`${patch}_patch`, "crop_type");
    return FARM_CROPS[patch]?.find(([k]) => k === c)?.[2];
  }

  _contractLabel() {
    const a = this._st("farming_contract")?.attributes || {};
    if (a.crop_type) return cropName(a.crop_type);
    const p = FARM_PATCHES.find((x) => x.id === a.patch_type);
    return p ? p.name : cropName(a.patch_type);
  }

  // ---------- farming display preferences (which timers show, big or small) ----------
  // Saved to the Home Assistant user (so PC and phone match), with localStorage as a fast first copy.
  _prefsKey() { return `osrs-hub-card-farming-${this._user}`; }

  _loadFarmPrefs() {
    if (this._farmPrefs) return;
    this._farmPrefs = { hidden: {}, size: {} };
    try {
      const local = JSON.parse(localStorage.getItem(this._prefsKey()) || "null");
      if (local) this._farmPrefs = { hidden: local.hidden || {}, size: local.size || {} };
    } catch (e) { /* ignore a broken local copy */ }
    this._hass?.callWS({ type: "frontend/get_user_data", key: this._prefsKey() })
      .then((r) => {
        if (!r?.value) return;
        this._farmPrefs = { hidden: r.value.hidden || {}, size: r.value.size || {} };
        localStorage.setItem(this._prefsKey(), JSON.stringify(this._farmPrefs));
        this._renderPanel();
        if (this._windowRender && !this._selectFocused()) this._windowRender();
      })
      .catch(() => { /* older HA or no access: the local copy is used */ });
  }

  _saveFarmPrefs() {
    localStorage.setItem(this._prefsKey(), JSON.stringify(this._farmPrefs));
    this._hass?.callWS({ type: "frontend/set_user_data", key: this._prefsKey(), value: this._farmPrefs }).catch(() => {});
  }

  _farmShown(suf) { return !this._farmPrefs.hidden[suf]; }
  _farmBig(suf) { return (this._farmPrefs.size[suf] || (suf === "farming_contract" ? "big" : "small")) === "big"; }

  _panelFarming() {
    this._loadFarmPrefs();
    const contractItem = { suf: "farming_contract", name: "Farming contract", icon: this._attr("farming_contract", "crop_item_id") || 22993, tab: "Contract", crop: this._contractLabel(), f: this._farmState("farming_contract") };
    const rows = this._farmItems().map(([suf, name, icon, tab, crop]) => ({ suf, name, icon, tab, crop, f: this._farmState(suf) }));
    const shown = rows.filter((r) => this._farmShown(r.suf));
    const active = shown.filter((r) => r.f.growing).sort((a, b) => a.f.t - b.f.t);
    const ready = shown.filter((r) => r.f.ready);
    const idle = shown.length - active.length - ready.length;
    const item = (r) => (this._farmBig(r.suf) ? this._farmBigCard(r) : this._farmSmallRow(r));
    const contract = this._farmShown("farming_contract") ? item(contractItem) : "";
    return `<div class="p-title">Farming</div>
      <div class="f-top">
        <button class="stone-btn" data-action="open-farming" data-hover="Manually plant">Manually plant</button>
        <button class="f-icon-btn" data-action="farm-filter" data-hover="Filter|Farming" data-tip="Choose which patches show, and big or small">
          <svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/></svg>
        </button>
      </div>${contract}
      ${active.length ? `<div class="f-head">Growing</div>${active.map(item).join("")}` : ""}
      ${ready.length ? `<div class="f-head">Ready to harvest</div>${ready.map(item).join("")}` : ""}
      ${!active.length && !ready.length ? `<div class="p-sub">Nothing is growing.</div>` : ""}
      <div class="f-note" style="text-align:center">${idle} empty patch${idle === 1 ? "" : "es"}${rows.length - shown.length ? ` · ${rows.length - shown.length} hidden` : ""}</div>`;
  }

  _farmSmallRow(r) {
    const empty = !r.f.growing && !r.f.ready;
    const value = empty && r.suf === "farming_contract" ? `<span class="f-empty">No contract</span>` : this._farmValue(r.f);
    return `<div class="f-row" data-action="open-farming" data-ftab="${r.tab}" data-hover="View|${esc(r.name)}" data-tip="${esc(this._farmTip(r.name, r.crop, r.f))}">
      <img src="${ITEM_ICON(r.icon)}" loading="lazy"><span class="n">${esc(r.name)}${r.crop && !empty ? ` <small>${esc(r.crop)}</small>` : ""}</span><span class="v">${value}</span></div>`;
  }

  _farmBigCard(r) {
    const empty = !r.f.growing && !r.f.ready;
    let when = "";
    if (r.f.growing) when = `Ready at ${esc(clockText(r.f.t))}`;
    else if (r.f.ready && r.f.t) when = `Grown since ${esc(clockText(r.f.t))}`;
    const crop = empty
      ? (r.suf === "farming_contract" ? "No contract. Tap to set one." : "Nothing planted")
      : (r.crop || "Unknown crop");
    return `<div class="f-big" data-action="open-farming" data-ftab="${r.tab}" data-hover="View|${esc(r.name)}">
      <img src="${ITEM_ICON(r.icon)}" loading="lazy">
      <div class="b-n">${esc(r.name)}</div>
      <div class="b-v">${empty ? "" : this._farmValue(r.f)}</div>
      <div class="b-c ${empty ? "f-empty" : ""}">${esc(crop)}</div>
      ${when ? `<div class="b-t">${when}</div>` : ""}
      ${empty ? "" : this._farmLocations(r.suf)}
    </div>`;
  }

  // Per-location lines for a big card, when the plugin sends them ("patches" attribute).
  _farmLocations(suf) {
    const list = this._attr(suf, "patches");
    if (!Array.isArray(list) || !list.length) return "";
    const stateText = (p) => {
      const t = p.completion_time ? Date.parse(p.completion_time) : NaN;
      if (!isNaN(t) && t > Date.now()) return `<span class="f-grow" data-eta="${t}">${etaText(t - Date.now())}</span>`;
      const s = String(p.state || "").toLowerCase();
      if (["harvestable", "ready", "completed"].includes(s) || (!isNaN(t) && t <= Date.now())) return `<span class="f-ready">Ready</span>`;
      if (s === "diseased") return `<span style="color:#ff981f">Diseased</span>`;
      if (s === "dead") return `<span class="f-todo">Dead</span>`;
      if (s === "empty" || s === "weeds") return `<span class="f-empty">Empty</span>`;
      return p.stages ? `<span class="f-grow">${p.stage + 1}/${p.stages}</span>` : "";
    };
    return `<div class="b-p">${list.map((p) => `<div class="b-l"><span>${esc(p.name)}${p.crop ? `: <span style="color:#fff">${esc(cropName(p.crop))}</span>` : ""}</span>${stateText(p)}</div>`).join("")}</div>`;
  }

  _openFarmFilter() {
    this.openWindow("Farming display", () => this._farmFilterWindow());
  }

  _farmFilterWindow() {
    const line = (suf, name, icon) => {
      const shown = this._farmShown(suf), big = this._farmBig(suf);
      return `<div class="f-row f-pref ${shown ? "" : "off"}" style="cursor:default">
        <img src="${ITEM_ICON(icon)}" loading="lazy"><span class="n">${esc(name)}</span>
        <button class="f-btn ${shown ? "green" : ""}" data-action="farm-pref-show" data-suffix="${suf}">${shown ? "Shown" : "Hidden"}</button>
        <span class="f-seg">
          <button class="f-btn ${big ? "" : "on"}" data-action="farm-pref-size" data-suffix="${suf}" data-size="small">Small</button><button class="f-btn ${big ? "on" : ""}" data-action="farm-pref-size" data-suffix="${suf}" data-size="big">Big</button>
        </span></div>`;
    };
    const group = (title, list) => `<div class="f-head">${title}</div>${list.map(([s, n, i]) => line(s, n, i)).join("")}`;
    const patches = (g) => FARM_PATCHES.filter((p) => p.group === g).map((p) => [`${p.id}_patch`, p.name, p.icon]);
    return `<div class="f-note">Pick what the Farming tab shows. <b>Big</b> shows the crop and when it is ready. Saved to your Home Assistant user, so your phone and PC match.</div>
      <div class="f-off" style="margin:4px 0">
        <button class="f-btn" data-action="farm-pref-all" data-v="show">Show all</button>
        <button class="f-btn" data-action="farm-pref-all" data-v="hide">Hide all</button>
        <button class="f-btn" data-action="farm-pref-all" data-v="reset">Reset</button>
      </div>
      ${group("Contract and timers", [["farming_contract", "Farming contract", 22993], ...FARM_TIMERS.map((t) => [t.id, t.name, t.icon])])}
      ${group("Crops", patches("Crops"))}
      ${group("Trees", patches("Trees"))}`;
  }

  _farmPrefAction(act, el) {
    const p = this._farmPrefs;
    const suf = el.dataset.suffix;
    if (act === "farm-pref-show") {
      if (p.hidden[suf]) delete p.hidden[suf]; else p.hidden[suf] = true;
    } else if (act === "farm-pref-size") {
      p.size[suf] = el.dataset.size;
    } else if (act === "farm-pref-all") {
      const all = ["farming_contract", ...FARM_TIMERS.map((t) => t.id), ...FARM_PATCHES.map((x) => `${x.id}_patch`)];
      if (el.dataset.v === "reset") { p.hidden = {}; p.size = {}; }
      else p.hidden = el.dataset.v === "hide" ? Object.fromEntries(all.map((s) => [s, true])) : {};
    }
    this._saveFarmPrefs();
    this._renderPanel();
    if (this._windowRender) this._windowRender();
  }

  _openFarming(tab) {
    this.openWindow("Farming", (t) => this._farmWindow(t), FARM_TABS, tab);
  }

  _farmWindow(tab) {
    if (tab === "Contract") return this._farmContractTab();
    if (tab === "Runs") return this._farmRunsTab();
    const patches = FARM_PATCHES.filter((p) => p.group === tab);
    return `<div class="f-note">Plant your seed in game, then press <b>Planted</b>. The finish time is worked out from the next growth tick and your farming tick offset.</div>
      <div class="f-list">${patches.map((p) => this._farmPatchRow(p)).join("")}</div>`;
  }

  _farmPatchRow(p) {
    const suf = `${p.id}_patch`;
    const f = this._farmState(suf);
    const crops = FARM_CROPS[p.id];
    const cur = this._attr(suf, "crop_type");
    const curName = cur ? (crops?.find(([k]) => k === cur)?.[1] || cropName(cur)) : "";
    const sel = this._farmSel[p.id] || (crops?.some(([k]) => k === cur) ? cur : crops?.[0]?.[0]);
    const select = crops
      ? `<select class="f-sel" data-crop-for="${p.id}">${crops.map(([k, n]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`
      : "";
    const status = !this._st(suf)
      ? `<span class="f-empty">Restart Home Assistant to add this patch</span>`
      : `${this._farmValue(f)}${f.growing ? ` <span class="f-empty">· ${esc(clockText(f.t))}</span>` : ""}${curName ? ` <span style="color:#c9b98f">· ${esc(curName)}</span>` : ""}`;
    return `<div class="f-patch">
      <img src="${ITEM_ICON(this._cropIcon(p.id) || p.icon)}" loading="lazy">
      <div class="n">${esc(p.name)}</div>
      <div class="s">${status}</div>
      <div class="ctl">${select}
        <button class="f-btn" data-action="farm-plant" data-patch="${p.id}" data-hover="Planted|${esc(p.name)}">Planted</button>
        ${f.growing || f.ready ? `<button class="f-btn" data-action="farm-clear" data-suffix="${suf}" data-hover="Harvested|${esc(p.name)}">Harvested</button>` : ""}
      </div></div>`;
  }

  _farmContractTab() {
    const cf = this._farmState("farming_contract");
    const label = this._contractLabel();
    const options = FARM_PATCHES.filter((p) => p.contract).map((p) => FARM_CROPS[p.id]
      ? `<optgroup label="${esc(p.name)}">${FARM_CROPS[p.id].map(([k, n]) => `<option value="crop:${k}">${esc(n)}${p.id === "tree" ? " tree" : ""}</option>`).join("")}</optgroup>`
      : `<option value="patch:${p.id}">${esc(p.name)} (any seed)</option>`).join("");
    const sel = this._farmSel.__contract;
    const html = sel ? options.replace(`value="${sel}"`, `value="${sel}" selected`) : options;
    return `<div class="f-contract">
        <div class="c1">Current contract</div>
        ${cf.growing || cf.ready
          ? `<div class="c2">${esc(label || "Unknown crop")}</div>${this._farmValue(cf)}${cf.growing ? ` <span class="f-empty">· ready ${esc(clockText(cf.t))}</span>` : ""}`
          : `<div class="f-empty">No active contract.</div>`}
      </div>
      <div class="f-note">Got a new contract from Jane? Plant the seed, pick the crop here and press <b>Start contract</b>. You get a phone notification when it is fully grown.</div>
      <div class="f-off" style="flex-wrap:wrap">
        <select class="f-sel" style="max-width:none;flex:1" data-crop-for="__contract">${html}</select>
        <button class="f-btn" data-action="farm-contract">Start contract</button>
        ${cf.growing || cf.ready ? `<button class="f-btn" data-action="farm-clear" data-suffix="farming_contract">Handed in</button>` : ""}
      </div>`;
  }

  _farmRunsTab() {
    const timers = FARM_TIMERS.map((t) => {
      const f = this._farmState(t.id);
      return `<div class="f-patch">
        <img src="${ITEM_ICON(t.icon)}" loading="lazy"><div class="n">${esc(t.name)}</div>
        <div class="s">${this._farmValue(f)}${f.growing ? ` <span class="f-empty">· ${esc(clockText(f.t))}</span>` : ""}</div>
        <div class="ctl"><button class="f-btn" data-action="farm-timer" data-service="${t.service}" data-hover="Start|${esc(t.name)}">Start (${t.minutes} min)</button></div></div>`;
    }).join("");
    const off = Number(this._st("farming_tick_offset")?.state);
    const dailies = FARM_DAILIES.map((d) => {
      const done = String(this._st(d.id)?.state) === "1";
      return `<div class="f-row" style="cursor:default"><img src="${ITEM_ICON(d.icon)}" loading="lazy"><span class="n">${esc(d.name)}</span>
        <span class="v ${done ? "f-done" : "f-todo"}">${done ? "Done" : "To do"}</span>
        <button class="f-btn" data-action="farm-daily" data-daily="${d.id}" data-done="${done ? 1 : 0}">${done ? "Undo" : "Done"}</button></div>`;
    }).join("");
    const coffer = this._st("miscellania_coffer");
    const approval = this._st("miscellania_approval");
    return `<div class="f-head">Timers</div>${timers}
      <div class="f-head">Farming tick offset</div>
      <div class="f-off">
        <button class="f-btn" data-action="farm-offset" data-delta="-1">-</button><span class="val">${isNaN(off) ? "–" : off} min</span>
        <button class="f-btn" data-action="farm-offset" data-delta="1">+</button>
      </div>
      <div class="f-note">Growth ticks for your account happen this many minutes off the clock. Every new timer uses it.</div>
      <div class="f-head">Daily tasks</div>${dailies}
      <button class="f-btn" style="margin-top:4px" data-action="farm-call" data-service="reset_all_dailies">Reset all dailies</button>
      <div class="f-head">Miscellania</div>
      <div class="p-row"><span class="k">Coffer (now)</span><span class="v">${coffer ? `${fmt(coffer.state)} gp` : "–"}</span></div>
      <div class="p-row"><span class="k">Approval (now)</span><span class="v">${approval ? `${esc(approval.state)}%` : "–"}</span></div>
      ${coffer?.attributes?.threshold_time ? `<div class="p-row"><span class="k">Coffer low</span><span class="v">${esc(clockText(Date.parse(coffer.attributes.threshold_time)))}</span></div>` : ""}
      ${approval?.attributes?.threshold_time ? `<div class="p-row"><span class="k">Approval low</span><span class="v">${esc(clockText(Date.parse(approval.attributes.threshold_time)))}</span></div>` : ""}
      <button class="f-btn" style="margin-top:4px" data-action="farm-call" data-service="miscellania_visited">Visited Miscellania today</button>`;
  }

  async _farmCall(service, data, btn, done) {
    btn?.classList.add("busy");
    try {
      await this._hass.callService("runelite", service, data || {});
      if (done) this._chatMsg("game", done, "good");
    } catch (err) {
      const msg = esc(err?.message || String(err));
      this._chatMsg("game", `Could not run ${esc(service)}: ${msg}`, "notice");
      this.notify({ title: "Farming", body: `Something went wrong: ${msg}`, icon: "skills/farming" });
    } finally {
      btn?.classList.remove("busy");
    }
  }

  _farmAction(act, el) {
    if (act === "farm-filter") return this._openFarmFilter();
    if (act.startsWith("farm-pref")) return this._farmPrefAction(act, el);
    if (act === "farm-plant") {
      const p = FARM_PATCHES.find((x) => x.id === el.dataset.patch);
      const crops = FARM_CROPS[p.id];
      const data = {};
      let what = p.name.toLowerCase();
      if (crops) {
        data.crop_type = this._farmSel[p.id] || crops[0][0];
        what = `${crops.find(([k]) => k === data.crop_type)?.[1] || data.crop_type} in the ${what}`;
      }
      this._farmCall(`${p.id}_patch`, data, el, `You plant ${esc(what)}.`);
    } else if (act === "farm-clear") {
      const suf = el.dataset.suffix;
      this._farmCall("set_entity_data", { entity_id: this._id(suf), status: "empty" }, el,
        suf === "farming_contract" ? "You hand in your farming contract." : "You harvest the patch.");
    } else if (act === "farm-contract") {
      const v = this._farmSel.__contract || this.shadowRoot.querySelector('[data-crop-for="__contract"]')?.value;
      if (!v) return;
      const [kind, key] = v.split(":");
      const data = kind === "crop" ? { crop_type: key } : { patch_type: key };
      this._farmCall("calculate_farming_contract", data, el, "Your new farming contract is being tracked.");
    } else if (act === "farm-timer") {
      this._farmCall(el.dataset.service, {}, el, "Timer started.");
    } else if (act === "farm-offset") {
      const cur = Number(this._st("farming_tick_offset")?.state) || 0;
      const next = Math.max(-30, Math.min(30, cur + Number(el.dataset.delta)));
      this._farmCall("set_farming_tick_offset", { farming_tick_offset: next }, el);
    } else if (act === "farm-daily") {
      this._farmCall(`${el.dataset.done === "1" ? "daily_reset" : "daily_done"}_${el.dataset.daily}`, {}, el);
    } else if (act === "farm-call") {
      this._farmCall(el.dataset.service, {}, el, el.dataset.service === "miscellania_visited" ? "You collect from Miscellania." : "Daily tasks reset.");
    }
  }

  // Popup + chat message when something finishes growing while the dashboard is open.
  _farmCheckReady() {
    if (!this._hass) return;
    const items = [["farming_contract", "farming contract", null], ...this._farmItems().map(([suf, name, icon]) => [suf, name.toLowerCase(), icon])];
    const first = !this._farmWatch;
    this._farmWatch = this._farmWatch || {};
    for (const [suf, name] of items) {
      const f = this._farmState(suf);
      const was = this._farmWatch[suf];
      this._farmWatch[suf] = f.growing ? f.t : null;
      if (first || !was || !f.ready || f.t !== was) continue;
      const text = suf === "farming_contract"
        ? `Your farming contract (<span class="hl">${esc(this._contractLabel())}</span>) is ready to harvest.`
        : `Your <span class="hl">${esc(name)}</span> has finished growing.`;
      this.notify({ title: "Farming", body: text, icon: "skills/farming", timeout: 10000 });
      this._chatMsg("game", text.replace(/<[^>]+>/g, ""), "good");
    }
  }

  // Count timers down every second, and redraw when one finishes.
  _tickFarming() {
    if (!this._hass || !this.$) return;
    const now = Date.now();
    let finished = false;
    this.shadowRoot.querySelectorAll("[data-eta]").forEach((el) => {
      const ms = Number(el.dataset.eta) - now;
      if (ms <= 0) finished = true;
      else el.textContent = etaText(ms);
    });
    if (!finished) return;
    this._farmCheckReady();
    this._renderPanel();
    if (this._windowRender && !this._selectFocused()) this._windowRender();
  }

  _startTicker() {
    if (!this._ticker) this._ticker = setInterval(() => this._tickFarming(), 1000);
  }

  _selectFocused() {
    return this.shadowRoot.activeElement?.tagName === "SELECT";
  }

  _panelSettings() {
    return `<div class="p-title">Settings</div>
      <div class="p-sub">Preview the popups:</div>
      <button class="stone-btn" data-action="test-clog">Collection log item</button>
      <button class="stone-btn" data-action="test-levelup">Level up</button>
      <button class="stone-btn" data-action="test-task">Combat task</button>
      <button class="stone-btn" data-action="test-quest">Quest complete</button>
      <div class="p-sub" style="margin-top:10px;font-family:'RS Plain 11'">osrs-hub-card v${CARD_VERSION}</div>`;
  }

  // ---------- interactions ----------
  _onAction(e) {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const act = el.dataset.action;
    if (act === "open-farming") {
      this._openFarming(el.dataset.ftab);
    } else if (act.startsWith("farm-")) {
      this._farmAction(act, el);
    } else if (act === "open-bosslog") {
      this.openWindow("Boss Log", (tab) => this._kcRows(this._activities().filter((a) => a.group === tab)), ["Bosses", "Raids", "Clues", "Other"]);
    } else if (act === "open-clog") {
      this.openWindow("Collection Log", (tab) => this._clogWindow(tab), ["Bosses", "Raids", "Clues", "Minigames", "Other"], this._clogTab);
    } else if (act === "clog-page") {
      (this._clogPage = this._clogPage || {})[el.dataset.tab] = el.dataset.page;
      this._clogTab = el.dataset.tab;
      if (this._windowRender) this._windowRender();
    } else if (act === "test-clog") {
      this._handleEvent("collection_log", { item_name: "Dragon pickaxe" });
    } else if (act === "test-levelup") {
      const s = SKILL_ORDER[Math.floor(Math.random() * SKILL_ORDER.length)];
      this.levelUp(s, (Number(this._attr(`skill_${s}`, "level")) || 1) + 1);
    } else if (act === "test-task") {
      this._handleEvent("combat_task", { task_name: "Whack-a-Mole", tier: "easy" });
    } else if (act === "test-quest") {
      this._handleEvent("quest", { quest: "Dragon Slayer I" });
    }
  }

  _onHover(e) {
    const hoverEl = e.target.closest("[data-hover]");
    const ht = this.$(".hover-text");
    if (hoverEl) {
      const [verb, target] = hoverEl.dataset.hover.split("|");
      ht.innerHTML = target ? `${esc(verb)} <span class="target">${esc(target)}</span>` : esc(verb);
    } else {
      ht.innerHTML = "";
    }
    const tipEl = e.target.closest("[data-tip]");
    const tip = this.$(".tooltip");
    if (tipEl) {
      tip.textContent = tipEl.dataset.tip;
      tip.classList.add("on");
    } else {
      tip.classList.remove("on");
    }
  }

  _moveTooltip(e) {
    const tip = this.$(".tooltip");
    if (!tip.classList.contains("on")) return;
    const card = this.$("ha-card").getBoundingClientRect();
    let x = e.clientX - card.left + 12;
    let y = e.clientY - card.top + 14;
    if (x + tip.offsetWidth > card.width) x = e.clientX - card.left - tip.offsetWidth - 8;
    if (y + tip.offsetHeight > card.height) y = e.clientY - card.top - tip.offsetHeight - 8;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  _clearHover() {
    this.$(".hover-text").innerHTML = "";
    this.$(".tooltip").classList.remove("on");
  }

  disconnectedCallback() {
    this._ro?.disconnect();
    clearInterval(this._ticker);
    this._ticker = null;
  }
  connectedCallback() {
    if (this._ro && this.$) { this._ro.observe(this); this._startTicker(); }
  }
}

if (!customElements.get("osrs-hub-card")) customElements.define("osrs-hub-card", OsrsHubCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "osrs-hub-card",
  name: "OSRS Hub Card",
  description: "Old School RuneScape style dashboard for the RuneLite integration.",
});
console.info(`%c OSRS-HUB-CARD %c v${CARD_VERSION} `, "color:#ff981f;background:#2b2620;font-weight:bold", "color:#fff;background:#3e3529");
