(function () {
  'use strict';

  const NP = (window.NP = window.NP || {});

  // ---------------------------------------------------------------------------
  // World / gameplay constants
  // ---------------------------------------------------------------------------
  NP.CELL = 7;
  NP.COLS = 384;
  NP.ROWS = 384;
  NP.WORLD = NP.CELL * NP.COLS; // 2688 x 2688 world units
  NP.TOTAL = NP.COLS * NP.ROWS;
  NP.PLAYER_RADIUS = 15;
  NP.PLAYER_SPEED = 198;
  NP.BOT_SPEED = 170;
  NP.TURN_RATE = 7.4;
  NP.BOT_TURN_RATE = 6.2;
  NP.BASE_RADIUS = 10; // ~21 x 21 starting base (mesmo tamanho em unidades)
  NP.MIN_TRAIL_CELLS = 24;
  NP.MIN_ENCLOSED_CELLS = 12;
  NP.RESPAWN_TIME = 2.4;
  NP.SPAWN_SHIELD = 1.8;
  NP.BOT_COUNT = 8;
  NP.ROOM_SIZE = 8;
  NP.XP_PER_CELL = 0.044;
  NP.XP_PER_KILL = 60;
  NP.BOT_NAMES = [
    'Bot Luna', 'Bot Trovão', 'Bot Nina', 'Bot Zeca',
    'Bot Kira', 'Bot Pixel', 'Bot Maya', 'Bot Vento',
  ];
  NP.ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  NP.PEER_PREFIX = 'neonpaper-arena-v1-';
  NP.STORAGE_KEY = 'neon-paper-profile-v1';

  // ---------------------------------------------------------------------------
  // Ranks
  // ---------------------------------------------------------------------------
  NP.RANKS = [
    { id: 'bronze', name: 'Bronze', short: 'BR', minXp: 0, color: '#f0b27a', color2: '#8a4b22', glow: 'rgba(240,178,122,.45)' },
    { id: 'prata', name: 'Prata', short: 'PR', minXp: 300, color: '#e6edf7', color2: '#7b879c', glow: 'rgba(214,226,242,.45)' },
    { id: 'ouro', name: 'Ouro', short: 'OU', minXp: 800, color: '#ffe17a', color2: '#b5780d', glow: 'rgba(255,209,102,.5)' },
    { id: 'platina', name: 'Platina', short: 'PT', minXp: 1600, color: '#9ffbf3', color2: '#249e9e', glow: 'rgba(126,240,230,.5)' },
    { id: 'diamante', name: 'Diamante', short: 'DI', minXp: 2800, color: '#8bc8ff', color2: '#255dcc', glow: 'rgba(105,183,255,.55)' },
    { id: 'mestre', name: 'Mestre', short: 'ME', minXp: 4500, color: '#e3b8ff', color2: '#7c2bd6', glow: 'rgba(192,132,252,.6)' },
  ];

  NP.getRankIndex = function (xp) {
    const value = Math.max(0, Number(xp) || 0);
    let index = 0;
    for (let i = 0; i < NP.RANKS.length; i++) {
      if (value >= NP.RANKS[i].minXp) index = i;
    }
    return index;
  };

  NP.getRank = function (xp) {
    return NP.RANKS[NP.getRankIndex(xp)];
  };

  NP.getRankProgress = function (xp) {
    const value = Math.max(0, Number(xp) || 0);
    const index = NP.getRankIndex(value);
    const rank = NP.RANKS[index];
    const next = NP.RANKS[index + 1] || null;
    if (!next) {
      return { index, rank, next: null, progress: 1, into: value - rank.minXp, need: 0 };
    }
    const span = next.minXp - rank.minXp;
    const into = value - rank.minXp;
    return { index, rank, next, progress: Math.max(0, Math.min(1, into / span)), into, need: next.minXp - value };
  };

  // ---------------------------------------------------------------------------
  // Skins (17 total; base + accent colours are also used for trail / territory)
  // ---------------------------------------------------------------------------
  NP.SKINS = [
    { id: 'neon-cyan', name: 'Ciano Neon', base: '#22e6ff', accent: '#d4fdff', glow: '#00d5ff', pattern: 'solid', rarity: 'comum', unlock: { type: 'default', label: 'Disponível desde o início' } },
    { id: 'neon-pink', name: 'Rosa Choque', base: '#ff3db8', accent: '#ffd6f2', glow: '#ff1fa8', pattern: 'solid', rarity: 'comum', unlock: { type: 'default', label: 'Disponível desde o início' } },
    { id: 'neon-lime', name: 'Verde Ácido', base: '#8dff3a', accent: '#efffd6', glow: '#7dff1f', pattern: 'solid', rarity: 'comum', unlock: { type: 'default', label: 'Disponível desde o início' } },
    { id: 'stripes-sunset', name: 'Pôr do Sol', base: '#ff7a2f', accent: '#ffe45c', glow: '#ff8a2a', pattern: 'stripes', rarity: 'raro', unlock: { type: 'bestCapture', value: 40, label: 'Capture 40 células em um único loop' } },
    { id: 'stripes-ocean', name: 'Listras Oceano', base: '#2a7bff', accent: '#63f3ff', glow: '#3e8cff', pattern: 'stripes', rarity: 'raro', unlock: { type: 'totalKills', value: 3, label: 'Faça 3 eliminações' } },
    { id: 'flag-br', name: 'Brasil', base: '#00c853', accent: '#ffd600', glow: '#19e36e', pattern: 'flag-br', rarity: 'raro', unlock: { type: 'bestPct', value: 5, label: 'Alcance 5% do mapa em uma partida' } },
    { id: 'flag-jp', name: 'Japão', base: '#f4f7ff', accent: '#ff2d55', glow: '#ff9db2', pattern: 'flag-jp', rarity: 'épico', unlock: { type: 'totalKills', value: 10, label: 'Faça 10 eliminações' } },
    { id: 'flag-fr', name: 'França', base: '#2f6bff', accent: '#ff4d6d', glow: '#5f8dff', pattern: 'flag-fr', rarity: 'raro', unlock: { type: 'totalCaptures', value: 12, label: 'Feche 12 loops' } },
    { id: 'geo-chevron', name: 'Chevron', base: '#a855f7', accent: '#22d3ee', glow: '#b06bff', pattern: 'chevron', rarity: 'raro', unlock: { type: 'bestPct', value: 3, label: 'Alcance 3% do mapa em uma partida' } },
    { id: 'geo-grid', name: 'Grade Neon', base: '#0f766e', accent: '#2ff7d4', glow: '#14f1c8', pattern: 'grid', rarity: 'raro', unlock: { type: 'totalCells', value: 1200, label: 'Conquiste 1.200 células no total' } },
    { id: 'geo-dots', name: 'Polca Neon', base: '#ff5fd2', accent: '#3c1045', glow: '#ff4dd0', pattern: 'dots', rarity: 'épico', unlock: { type: 'bestCapture', value: 100, label: 'Capture 100 células em um único loop' } },
    { id: 'rank-silver', name: 'Prata Cromada', base: '#cfd8e3', accent: '#ffffff', glow: '#dfe9f5', pattern: 'metal', rarity: 'patente', unlock: { type: 'rank', value: 1, label: 'Alcance a patente Prata' } },
    { id: 'rank-gold', name: 'Ouro Real', base: '#ffc233', accent: '#fff3b0', glow: '#ffd24a', pattern: 'metal', rarity: 'patente', unlock: { type: 'rank', value: 2, label: 'Alcance a patente Ouro' } },
    { id: 'rank-platinum', name: 'Platina Glacial', base: '#7af5ee', accent: '#e6ffff', glow: '#8ffcf4', pattern: 'metal', rarity: 'patente', unlock: { type: 'rank', value: 3, label: 'Alcance a patente Platina' } },
    { id: 'rank-diamond', name: 'Diamante', base: '#57a8ff', accent: '#d6ecff', glow: '#6fb7ff', pattern: 'crystal', rarity: 'patente', unlock: { type: 'rank', value: 4, label: 'Alcance a patente Diamante' } },
    { id: 'rank-master', name: 'Mestre Cósmico', base: '#b16cff', accent: '#ff8af0', glow: '#c084fc', pattern: 'cosmic', rarity: 'patente', unlock: { type: 'rank', value: 5, label: 'Alcance a patente Mestre' } },
    { id: 'conqueror', name: 'Conquistador', base: '#ff4d4d', accent: '#ffd166', glow: '#ff6b5e', pattern: 'crown', rarity: 'lendário', unlock: { type: 'bestPct', value: 10, label: 'Alcance 10% do mapa em uma partida' } },
  ];

  NP.getSkin = function (id) {
    return NP.SKINS.find((skin) => skin.id === id) || NP.SKINS[0];
  };

  NP.BOT_SKIN_IDS = [
    'neon-cyan', 'neon-pink', 'neon-lime', 'stripes-sunset', 'stripes-ocean',
    'flag-br', 'flag-jp', 'flag-fr', 'geo-chevron', 'geo-grid', 'geo-dots',
    'rank-silver', 'rank-gold', 'rank-platinum', 'rank-diamond', 'rank-master', 'conqueror',
  ];

  NP.getUnlockState = function (skin, profile) {
    const u = skin.unlock || { type: 'default', label: 'Disponível' };
    if (u.type === 'default') return { unlocked: true, label: u.label };
    if (u.type === 'rank') {
      const idx = NP.getRankIndex(profile.xp);
      const rank = NP.RANKS[u.value];
      return { unlocked: idx >= u.value, label: u.label };
    }
    const value = Number(profile[u.type]) || 0;
    const unlocked = value >= u.value;
    let progress;
    switch (u.type) {
      case 'bestCapture': progress = `${Math.min(value, u.value)}/${u.value} células`; break;
      case 'totalKills': progress = `${Math.min(value, u.value)}/${u.value} eliminações`; break;
      case 'bestPct': progress = `${Math.min(value, u.value).toFixed(1).replace('.', ',')}%/${u.value}%`; break;
      case 'totalCaptures': progress = `${Math.min(value, u.value)}/${u.value} loops`; break;
      case 'totalCells': progress = `${Math.min(Math.round(value), u.value)}/${u.value} células`; break;
      default: progress = '';
    }
    return { unlocked, label: u.label, progress };
  };

  NP.isSkinUnlocked = function (skin, profile) {
    return NP.getUnlockState(skin, profile).unlocked;
  };

  // ---------------------------------------------------------------------------
  // Profile persistence
  // ---------------------------------------------------------------------------
  NP.DEFAULT_PROFILE = {
    name: 'Jogador',
    xp: 0,
    skin: 'neon-cyan',
    totalKills: 0,
    deaths: 0,
    totalCaptures: 0,
    totalCells: 0,
    bestPct: 0,
    bestCapture: 0,
    matches: 0,
    sound: true,
    daily: null,
  };

  // Daily goals: small, reachable objectives that reset every day.
  NP.DAILY_GOALS = [
    { id: 'cells', label: 'Capture 250 células', target: 250, xp: 120 },
    { id: 'kills', label: 'Elimine 2 oponentes', target: 2, xp: 150 },
    { id: 'loops', label: 'Feche 4 loops', target: 4, xp: 100 },
  ];

  NP.todayKey = function () {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  };

  NP.ensureDaily = function (profile) {
    const today = NP.todayKey();
    if (!profile.daily || typeof profile.daily !== 'object' || profile.daily.date !== today) {
      profile.daily = { date: today, cells: 0, kills: 0, loops: 0, done: [] };
    }
    const d = profile.daily;
    d.cells = Math.max(0, Math.floor(Number(d.cells) || 0));
    d.kills = Math.max(0, Math.floor(Number(d.kills) || 0));
    d.loops = Math.max(0, Math.floor(Number(d.loops) || 0));
    if (!Array.isArray(d.done)) d.done = [];
    return d;
  };

  NP.sanitizeName = function (raw) {
    const clean = String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 14);
    return clean || 'Jogador';
  };

  NP.ProfileStore = {
    load() {
      const base = Object.assign({}, NP.DEFAULT_PROFILE);
      try {
        const raw = window.localStorage.getItem(NP.STORAGE_KEY);
        if (!raw) {
          NP.ensureDaily(base);
          return base;
        }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return base;
        base.name = NP.sanitizeName(parsed.name);
        base.xp = Math.max(0, Math.floor(Number(parsed.xp) || 0));
        base.totalKills = Math.max(0, Math.floor(Number(parsed.totalKills) || 0));
        base.deaths = Math.max(0, Math.floor(Number(parsed.deaths) || 0));
        base.totalCaptures = Math.max(0, Math.floor(Number(parsed.totalCaptures) || 0));
        base.totalCells = Math.max(0, Math.floor(Number(parsed.totalCells) || 0));
        base.bestPct = Math.max(0, Number(parsed.bestPct) || 0);
        base.bestCapture = Math.max(0, Math.floor(Number(parsed.bestCapture) || 0));
        base.matches = Math.max(0, Math.floor(Number(parsed.matches) || 0));
        base.sound = parsed.sound !== false;
        const skin = NP.SKINS.find((s) => s.id === parsed.skin);
        if (skin && NP.isSkinUnlocked(skin, base)) base.skin = skin.id;
        base.daily = parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : null;
        NP.ensureDaily(base);
        return base;
      } catch (err) {
        NP.ensureDaily(base);
        return base;
      }
    },
    save(profile) {
      try {
        NP.ensureDaily(profile);
        window.localStorage.setItem(NP.STORAGE_KEY, JSON.stringify(profile));
        return true;
      } catch (err) {
        return false;
      }
    },
  };

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  NP.clamp = function (v, min, max) {
    return v < min ? min : (v > max ? max : v);
  };

  NP.lerp = function (a, b, t) {
    return a + (b - a) * t;
  };

  NP.dist = function (ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  };

  NP.dist2 = function (ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    return dx * dx + dy * dy;
  };

  NP.angleDiff = function (from, to) {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  NP.turnToward = function (from, to, maxStep) {
    const diff = NP.angleDiff(from, to);
    if (Math.abs(diff) <= maxStep) return to;
    return from + Math.sign(diff) * maxStep;
  };

  NP.hexToRgb = function (hex) {
    let h = String(hex || '#ffffff').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const num = parseInt(h, 16);
    if (Number.isNaN(num)) return { r: 255, g: 255, b: 255 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  };

  NP.rgba = function (hex, alpha) {
    const c = NP.hexToRgb(hex);
    return `rgba(${c.r},${c.g},${c.b},${alpha})`;
  };

  NP.mixHex = function (hexA, hexB, t) {
    const a = NP.hexToRgb(hexA);
    const b = NP.hexToRgb(hexB);
    const k = NP.clamp(t, 0, 1);
    const r = Math.round(a.r + (b.r - a.r) * k);
    const g = Math.round(a.g + (b.g - a.g) * k);
    const bl = Math.round(a.b + (b.b - a.b) * k);
    return `rgb(${r},${g},${bl})`;
  };

  NP.lighten = function (hex, amount) {
    return NP.mixHex(hex, '#ffffff', amount);
  };

  NP.darken = function (hex, amount) {
    return NP.mixHex(hex, '#000000', amount);
  };

  NP.formatPct = function (value) {
    return `${(Number(value) || 0).toFixed(1).replace('.', ',')}%`;
  };

  NP.formatInt = function (value) {
    return Math.round(Number(value) || 0).toLocaleString('pt-BR');
  };

  NP.escapeHtml = function (value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  };

  NP.randomRoomCode = function () {
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += NP.ROOM_ALPHABET[Math.floor(Math.random() * NP.ROOM_ALPHABET.length)];
    }
    return out;
  };

  NP.normalizeRoomCode = function (raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  };

  // Deterministic PRNG for cosmetic bits and bot variety.
  NP.mulberry32 = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
})();
