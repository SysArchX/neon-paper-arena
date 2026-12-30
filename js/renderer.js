(function () {
  'use strict';

  const NP = window.NP;
  const CELL = NP.CELL;
  const COLS = NP.COLS;
  const ROWS = NP.ROWS;
  const WORLD = NP.WORLD;
  const TAU = Math.PI * 2;

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  class Renderer {
    constructor(canvas, miniCanvas) {
      this.canvas = canvas;
      // Opaque + low-latency context: the canvas is fully repainted every frame.
      this.ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
      this.mini = miniCanvas;
      this.mctx = miniCanvas.getContext('2d');
      this.lowFx = false;
      this.dpr = 1;
      this.w = 0;
      this.h = 0;
      this.zoom = 1;
      this.cam = { x: WORLD / 2, y: WORLD / 2 };
      this.camReady = false;
      this.focusId = 1;
      this.lastFocus = { x: WORLD / 2, y: WORLD / 2 };

      // Supersampled territory bitmap: smoother edges when scaled up to the arena.
      this.gridCanvas = document.createElement('canvas');
      this.gridCanvas.width = COLS * 2;
      this.gridCanvas.height = ROWS * 2;
      this.gctx = this.gridCanvas.getContext('2d');
      this.miniGridCanvas = document.createElement('canvas');
      this.miniGridCanvas.width = COLS;
      this.miniGridCanvas.height = ROWS;
      this.mgctx = this.miniGridCanvas.getContext('2d');

      this.territoryVersion = -1;
      this.miniVersion = -1;
      this.contourVersion = -1;
      this.territoryContours = null;
      this.ownerColors = new Map();
      this.miniColors = new Map();

      this.particles = [];
      this.particleRng = NP.mulberry32(0x51f15e);
      this.shakeT = 0;
      this.shakeAmp = 0;
      this.shakeX = 0;
      this.shakeY = 0;
      this.mapName = 'circle';
      this.floorCanvas = this._buildFloor();
      this.wallPattern = this.ctx.createPattern(this._buildWallTile(), 'repeat');
      this.waterCanvas = this._buildWaterCanvas(this.mapName);
      this.resize();
    }

    _buildFloor() {
      const size = 384;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      const base = g.createRadialGradient(size * 0.5, size * 0.42, size * 0.02, size * 0.5, size * 0.5, size * 0.74);
      base.addColorStop(0, '#17255c');
      base.addColorStop(0.45, '#0d1638');
      base.addColorStop(1, '#070b1d');
      g.fillStyle = base;
      g.fillRect(0, 0, size, size);
      const clouds = [
        [0.2, 0.24, 0.26, 'rgba(34,230,255,0.20)'],
        [0.8, 0.2, 0.28, 'rgba(123,92,255,0.24)'],
        [0.72, 0.82, 0.3, 'rgba(255,61,184,0.16)'],
        [0.16, 0.8, 0.26, 'rgba(87,255,154,0.10)'],
      ];
      clouds.forEach((cl) => {
        const rg = g.createRadialGradient(cl[0] * size, cl[1] * size, 0, cl[0] * size, cl[1] * size, cl[2] * size);
        rg.addColorStop(0, cl[3]);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg;
        g.fillRect(0, 0, size, size);
      });
      return c;
    }

    _buildWallTile() {
      const size = 36;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      g.fillStyle = 'rgba(17,11,38,0.94)';
      g.fillRect(0, 0, size, size);
      g.strokeStyle = 'rgba(255,79,216,0.5)';
      g.lineWidth = 9;
      for (let o = -size; o < size * 2; o += 18) {
        g.beginPath();
        g.moveTo(o, 0);
        g.lineTo(o + size, size);
        g.stroke();
      }
      return c;
    }

    _isBlocked(col, row) {
      if (this.mapName !== 'circle') return false;
      const cx = (COLS - 1) / 2;
      const cy = (ROWS - 1) / 2;
      const r = Math.min(COLS, ROWS) / 2 - 1.5;
      const dx = col - cx;
      const dy = row - cy;
      return dx * dx + dy * dy > r * r;
    }

    _buildWaterCanvas(mapName) {
      const size = COLS * 2;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      g.fillStyle = '#0a2a5a';
      g.fillRect(0, 0, size, size);
      // subtle water gradient
      const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grad.addColorStop(0, 'rgba(30,90,180,0.0)');
      grad.addColorStop(1, 'rgba(0,20,60,0.35)');
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
      // mark non-blocked (playable) cells transparent so floor shows through
      g.globalCompositeOperation = 'destination-out';
      for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
          if (this._isBlockedForMap(mapName, col, row)) continue;
          g.fillRect(col * 2, row * 2, 2, 2);
        }
      }
      g.globalCompositeOperation = 'source-over';
      return c;
    }

    _isBlockedForMap(mapName, col, row) {
      if (mapName !== 'circle') return false;
      const cx = (COLS - 1) / 2;
      const cy = (ROWS - 1) / 2;
      const r = Math.min(COLS, ROWS) / 2 - 1.5;
      const dx = col - cx;
      const dy = row - cy;
      return dx * dx + dy * dy > r * r;
    }

    _updateContours(grid, version) {
      if (version === this.contourVersion) return;
      this.contourVersion = version;
      const contours = new Map();
      const ids = new Set();
      for (let i = 0; i < NP.TOTAL; i++) {
        const id = grid[i];
        if (id) ids.add(id);
      }
      ids.forEach((id) => {
        const col = this.ownerColors.get(id);
        if (!col) return;
        const loops = this._extractContours(grid, id);
        const smoothed = loops.map((loop) => this._chaikin(loop, 3));
        contours.set(id, { loops: smoothed, color: col });
      });
      this.territoryContours = contours;
    }

    _extractContours(grid, id) {
      const segs = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const idx = r * COLS + c;
          if (grid[idx] !== id) continue;
          // top
          if (r === 0 || grid[idx - COLS] !== id) segs.push({ x0: c, y0: r, x1: c + 1, y1: r });
          // right
          if (c === COLS - 1 || grid[idx + 1] !== id) segs.push({ x0: c + 1, y0: r, x1: c + 1, y1: r + 1 });
          // bottom
          if (r === ROWS - 1 || grid[idx + COLS] !== id) segs.push({ x0: c + 1, y0: r + 1, x1: c, y1: r + 1 });
          // left
          if (c === 0 || grid[idx - 1] !== id) segs.push({ x0: c, y0: r + 1, x1: c, y1: r });
        }
      }
      // Link segments into closed loops by matching endpoints.
      const key = (x, y) => x + ',' + y;
      const byStart = new Map();
      segs.forEach((s, i) => {
        const k = key(s.x0, s.y0);
        if (!byStart.has(k)) byStart.set(k, []);
        byStart.get(k).push(i);
      });
      const used = new Array(segs.length).fill(false);
      const loops = [];
      for (let i = 0; i < segs.length; i++) {
        if (used[i]) continue;
        const loop = [];
        let cur = i;
        let guard = 0;
        while (!used[cur] && guard < segs.length + 5) {
          used[cur] = true;
          const s = segs[cur];
          loop.push({ x: s.x0, y: s.y0 });
          const nk = key(s.x1, s.y1);
          const candidates = byStart.get(nk) || [];
          let next = -1;
          for (let j = 0; j < candidates.length; j++) {
            if (!used[candidates[j]]) { next = candidates[j]; break; }
          }
          if (next === -1) break;
          cur = next;
          guard++;
        }
        if (loop.length >= 3) loops.push(loop);
      }
      return loops;
    }

    _chaikin(pts, iterations) {
      let p = pts.slice();
      for (let it = 0; it < iterations; it++) {
        const n = p.length;
        if (n < 3) return p;
        const out = [];
        for (let i = 0; i < n; i++) {
          const a = p[i];
          const b = p[(i + 1) % n];
          out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
          out.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
        }
        p = out;
      }
      return p;
    }

    shakeScreen(amp, time) {
      this.shakeAmp = Math.max(this.shakeAmp, amp || 8);
      this.shakeT = Math.max(this.shakeT, time || 0.35);
    }

    resize() {
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
      // Cap the backing store (~6M pixels) so huge screens never exhaust canvas memory.
      const area = Math.max(1, this.w * this.h);
      this.dpr = Math.max(1, Math.min(rawDpr, Math.sqrt(6000000 / area)));
      this.canvas.width = Math.max(1, Math.round(this.w * this.dpr));
      this.canvas.height = Math.max(1, Math.round(this.h * this.dpr));
      // Keep a useful view of the arena on every screen shape.
      const raw = Math.min(this.w / 1350, this.h / 1000);
      this.zoom = NP.clamp(raw, 0.48, 1.04);
    }

    snapCamera() {
      this.camReady = false;
    }

    resetForMatch(focusId) {
      this.focusId = focusId;
      this.camReady = false;
      this.territoryVersion = -1;
      this.miniVersion = -1;
      this.contourVersion = -1;
      this.territoryContours = null;
      this.particles.length = 0;
    }

    _updateColors(players) {
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        const skin = NP.getSkin(p.skinId);
        const rgb = NP.hexToRgb(skin.base);
        const alpha = p.id === this.focusId ? 0.56 : 0.46;
        this.ownerColors.set(p.id, {
          fill: `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`,
          fill2: `rgba(${rgb.r},${rgb.g},${rgb.b},${(alpha - 0.1).toFixed(2)})`,
          mini: `rgba(${rgb.r},${rgb.g},${rgb.b},0.9)`,
          base: skin.base,
          glow: skin.glow || skin.base,
          rgb,
        });
      }
    }

    _updateTerritoryCache(grid, version, players) {
      if (version === this.territoryVersion) return;
      this._updateColors(players);
      const g = this.gctx;
      g.clearRect(0, 0, COLS * 2, ROWS * 2);
      for (let i = 0; i < NP.TOTAL; i++) {
        const id = grid[i];
        if (!id) continue;
        const col = this.ownerColors.get(id);
        if (!col) continue;
        const c = i % COLS;
        const r = (i / COLS) | 0;
        g.fillStyle = ((c + r) & 1) ? col.fill2 : col.fill;
        g.fillRect(c * 2, r * 2, 2, 2);
      }
      this.territoryVersion = version;
    }

    _updateMiniCache(grid, version, players) {
      if (version === this.miniVersion) return;
      this._updateColors(players);
      const g = this.mgctx;
      g.clearRect(0, 0, COLS, ROWS);
      for (let i = 0; i < NP.TOTAL; i++) {
        const c = i % COLS;
        const r = (i / COLS) | 0;
        if (this._isBlocked(c, r)) {
          g.fillStyle = 'rgba(10,40,90,0.9)';
          g.fillRect(c, r, 1, 1);
          continue;
        }
        const id = grid[i];
        if (!id) continue;
        const col = this.miniColors.get(id) || this.ownerColors.get(id);
        if (!col) continue;
        g.fillStyle = col.mini;
        g.fillRect(c, r, 1, 1);
      }
      this.miniVersion = version;
    }

    // -------------------------------------------------------------------------
    // Particles
    // -------------------------------------------------------------------------
    _pushParticle(p) {
      this.particles.push(p);
      if (this.particles.length > 700) this.particles.splice(0, this.particles.length - 700);
    }

    burst(x, y, opts) {
      const o = opts || {};
      const count = o.count || 24;
      const colors = o.colors || ['#ffffff', '#8be9ff'];
      const speedMin = o.speedMin != null ? o.speedMin : 60;
      const speedMax = o.speedMax != null ? o.speedMax : 320;
      const lifeMin = o.lifeMin != null ? o.lifeMin : 0.45;
      const lifeMax = o.lifeMax != null ? o.lifeMax : 0.95;
      const sizeMin = o.sizeMin != null ? o.sizeMin : 1.8;
      const sizeMax = o.sizeMax != null ? o.sizeMax : 4.4;
      const confetti = o.confetti || 0;
      const spread = o.spread != null ? o.spread : Math.PI * 2;
      const baseAngle = o.angle != null ? o.angle : 0;
      const rng = this.particleRng;

      for (let i = 0; i < count; i++) {
        const a = baseAngle + (rng() - 0.5) * spread;
        const sp = speedMin + rng() * (speedMax - speedMin);
        const life = lifeMin + rng() * (lifeMax - lifeMin);
        this._pushParticle({
          type: 'spark',
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life, maxLife: life,
          size: sizeMin + rng() * (sizeMax - sizeMin),
          color: colors[Math.floor(rng() * colors.length)],
          drag: 2.1 + rng() * 1.6,
        });
      }
      for (let i = 0; i < confetti; i++) {
        const a = rng() * TAU;
        const sp = 50 + rng() * (speedMax * 0.65);
        const life = 0.7 + rng() * 0.7;
        this._pushParticle({
          type: 'confetti',
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 70,
          life, maxLife: life,
          w: 4 + rng() * 5,
          h: 2.2 + rng() * 3,
          rot: rng() * TAU,
          vr: (rng() - 0.5) * 14,
          color: colors[Math.floor(rng() * colors.length)],
          drag: 0.6,
        });
      }
      if (o.ring) {
        const rings = Array.isArray(o.ring) ? o.ring : [o.ring];
        rings.forEach((r, idx) => {
          this._pushParticle({
            type: 'ring',
            x, y,
            r0: r.r0 || 10,
            r1: r.r1 || 80,
            life: r.life || 0.5,
            maxLife: r.life || 0.5,
            color: r.color || colors[0],
            width: r.width || 3,
            delay: idx * 0.06,
          });
        });
      }
    }

    spawnCapture(p, size) {
      const skin = NP.getSkin(p.skinId);
      const cells = size || 0;
      const count = Math.round(20 + Math.min(34, cells * 0.22));
      this.burst(p.x, p.y, {
        count,
        confetti: 6,
        colors: [skin.base, skin.accent, '#ffffff', '#ffe27a'],
        speedMin: 50,
        speedMax: 230 + Math.min(160, cells * 1.2),
        sizeMin: 1.8,
        sizeMax: 4.2,
        ring: { r0: 18, r1: 72 + Math.min(70, cells * 0.35), life: 0.48, color: skin.accent, width: 3 },
      });
      if (cells >= 60) this.shakeScreen(4, 0.22);
    }

    spawnElimination(x, y, skinId) {
      const skin = NP.getSkin(skinId);
      this.shakeScreen(9, 0.34);
      this.burst(x, y, {
        count: 44,
        confetti: 16,
        colors: [skin.base, skin.accent, '#ff5b6e', '#ffd166', '#ffffff'],
        speedMin: 70,
        speedMax: 390,
        sizeMin: 2,
        sizeMax: 5.2,
        lifeMin: 0.5,
        lifeMax: 1.1,
        ring: [
          { r0: 14, r1: 110, life: 0.5, color: '#ffffff', width: 4 },
          { r0: 8, r1: 80, life: 0.64, color: skin.base, width: 3 },
        ],
      });
    }

    spawnRespawn(p) {
      const skin = NP.getSkin(p.skinId);
      this.burst(p.x, p.y, {
        count: 16,
        colors: [skin.base, skin.accent, '#ffffff'],
        speedMin: 40,
        speedMax: 150,
        sizeMin: 1.5,
        sizeMax: 3.4,
        ring: { r0: 10, r1: 64, life: 0.55, color: skin.base, width: 3 },
      });
    }

    spawnRankUp(p) {
      this.burst(p.x, p.y, {
        count: 46,
        confetti: 26,
        colors: ['#ffe27a', '#ffffff', '#ffb347', '#b9f3ff'],
        speedMin: 70,
        speedMax: 360,
        lifeMin: 0.7,
        lifeMax: 1.4,
        ring: { r0: 16, r1: 130, life: 0.7, color: '#ffe27a', width: 4 },
      });
    }

    _updateParticles(dt) {
      const list = this.particles;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (p.type === 'ring') {
          if (p.delay > 0) { p.delay -= dt; continue; }
          p.life -= dt;
          if (p.life <= 0) list.splice(i, 1);
          continue;
        }
        p.life -= dt;
        if (p.life <= 0) { list.splice(i, 1); continue; }
        const drag = Math.exp(-p.drag * dt);
        p.vx *= drag;
        p.vy *= drag;
        if (p.type === 'confetti') p.vy += 230 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.rot != null) p.rot += p.vr * dt;
      }
    }

    _drawParticles(ctx) {
      const list = this.particles;
      if (!list.length) return;
      // Expanding rings
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.type !== 'ring' || p.delay > 0) continue;
        const t = 1 - Math.max(0, p.life) / p.maxLife;
        const ease = 1 - Math.pow(1 - t, 3);
        const r = p.r0 + (p.r1 - p.r0) * ease;
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.8, p.width * (1 - t * 0.65));
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Confetti
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.type !== 'confetti') continue;
        const a = Math.min(1, p.life / p.maxLife * 1.6);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // Glowing sparks
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.type !== 'spark') continue;
        const t = p.life / p.maxLife;
        ctx.globalAlpha = Math.min(1, t * 1.5);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.4, p.size * (0.35 + t * 0.65)), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    // -------------------------------------------------------------------------
    // Main render
    // -------------------------------------------------------------------------
    render(frame) {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      const zoom = this.zoom;
      const grid = frame.grid;
      const players = frame.players;
      const localId = frame.localId;
      const time = frame.time || 0;
      const dt = frame.dt || 0;

      if (frame.map && frame.map !== this.mapName) {
        this.mapName = frame.map;
        this.waterCanvas = this._buildWaterCanvas(this.mapName);
        this.territoryVersion = -1;
        this.miniVersion = -1;
        this.contourVersion = -1;
        this.territoryContours = null;
      }

      this._updateTerritoryCache(grid, frame.gridVersion, players);
      this._updateMiniCache(grid, frame.gridVersion, players);
      this._updateContours(grid, frame.gridVersion);

      // Camera follows the local token while alive; holds the last spot after death.
      let me = null;
      for (let i = 0; i < players.length; i++) {
        if (players[i].id === this.focusId) { me = players[i]; break; }
      }
      if (me && me.alive) this.lastFocus = { x: me.x, y: me.y };
      const targetX = this.lastFocus.x;
      const targetY = this.lastFocus.y;
      if (!this.camReady) {
        this.cam.x = targetX;
        this.cam.y = targetY;
        this.camReady = true;
      } else {
        const k = 1 - Math.exp(-(dt || 0.016) * 8);
        this.cam.x += (targetX - this.cam.x) * k;
        this.cam.y += (targetY - this.cam.y) * k;
      }
      const halfW = w / (2 * zoom);
      const halfH = h / (2 * zoom);
      if (halfW * 2 >= WORLD) this.cam.x = WORLD / 2;
      else this.cam.x = NP.clamp(this.cam.x, halfW, WORLD - halfW);
      if (halfH * 2 >= WORLD) this.cam.y = WORLD / 2;
      else this.cam.y = NP.clamp(this.cam.y, halfH, WORLD - halfH);

      if (this.shakeT > 0 && !frame.paused) {
        this.shakeT = Math.max(0, this.shakeT - dt);
        const k = this.shakeAmp * (this.shakeT / 0.4);
        this.shakeX = (Math.random() * 2 - 1) * k;
        this.shakeY = (Math.random() * 2 - 1) * k;
        if (this.shakeT <= 0) {
          this.shakeAmp = 0;
          this.shakeX = 0;
          this.shakeY = 0;
        }
      } else if (this.shakeT <= 0) {
        this.shakeX = 0;
        this.shakeY = 0;
      }

      if (!frame.paused) this._updateParticles(dt);

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#04060e';
      ctx.fillRect(0, 0, w, h);

      // ---- World space ----
      ctx.save();
      ctx.translate(w / 2 + this.shakeX, h / 2 + this.shakeY);
      ctx.scale(zoom, zoom);
      ctx.translate(-this.cam.x, -this.cam.y);

      const viewX0 = this.cam.x - halfW;
      const viewY0 = this.cam.y - halfH;
      const viewX1 = this.cam.x + halfW;
      const viewY1 = this.cam.y + halfH;

      // Arena floor (cached artwork with soft colour clouds)
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.floorCanvas, 0, 0, COLS, ROWS, 0, 0, WORLD, WORLD);

      // Grid lines (fine + major)
      ctx.lineWidth = 1 / zoom;
      const startX = Math.max(0, viewX0);
      const endX = Math.min(WORLD, viewX1);
      const startY = Math.max(0, viewY0);
      const endY = Math.min(WORLD, viewY1);
      ctx.strokeStyle = 'rgba(135,175,255,0.07)';
      ctx.beginPath();
      for (let gx = Math.floor(startX / CELL) * CELL; gx <= endX; gx += CELL) {
        ctx.moveTo(gx, startY);
        ctx.lineTo(gx, endY);
      }
      for (let gy = Math.floor(startY / CELL) * CELL; gy <= endY; gy += CELL) {
        ctx.moveTo(startX, gy);
        ctx.lineTo(endX, gy);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(140,185,255,0.14)';
      ctx.beginPath();
      const major = CELL * 8;
      for (let gx = Math.floor(startX / major) * major; gx <= endX; gx += major) {
        ctx.moveTo(gx, startY);
        ctx.lineTo(gx, endY);
      }
      for (let gy = Math.floor(startY / major) * major; gy <= endY; gy += major) {
        ctx.moveTo(startX, gy);
        ctx.lineTo(endX, gy);
      }
      ctx.stroke();
      // Bright dots at the major crossings.
      ctx.fillStyle = 'rgba(160,200,255,0.3)';
      const dot = 3.2 / zoom;
      for (let gx = Math.floor(startX / major) * major; gx <= endX; gx += major) {
        for (let gy = Math.floor(startY / major) * major; gy <= endY; gy += major) {
          ctx.fillRect(gx - dot / 2, gy - dot / 2, dot, dot);
        }
      }

      // Water for blocked (non-playable) cells, e.g. outside a circular arena.
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.waterCanvas, 0, 0, COLS * 2, ROWS * 2, 0, 0, WORLD, WORLD);

      // Territory fills: vectorized from the cell grid and smoothed so the area
      // follows the curves of the trails instead of looking like square blocks.
      if (this.territoryContours) {
        this.territoryContours.forEach((data) => {
          ctx.fillStyle = data.color.fill;
          ctx.beginPath();
          data.loops.forEach((loop) => {
            if (loop.length < 3) return;
            ctx.moveTo(loop[0].x * CELL, loop[0].y * CELL);
            for (let i = 1; i < loop.length; i++) ctx.lineTo(loop[i].x * CELL, loop[i].y * CELL);
            ctx.closePath();
          });
          ctx.fill();
          // Soft outline so each territory reads clearly.
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(6,9,24,0.45)';
          ctx.lineWidth = Math.max(4, 5 / zoom);
          data.loops.forEach((loop) => {
            if (loop.length < 3) return;
            ctx.beginPath();
            ctx.moveTo(loop[0].x * CELL, loop[0].y * CELL);
            for (let i = 1; i < loop.length; i++) ctx.lineTo(loop[i].x * CELL, loop[i].y * CELL);
            ctx.closePath();
            ctx.stroke();
          });
          ctx.strokeStyle = NP.rgba(data.color.base, 0.55);
          ctx.lineWidth = Math.max(1.6, 2.2 / zoom);
          data.loops.forEach((loop) => {
            if (loop.length < 3) return;
            ctx.beginPath();
            ctx.moveTo(loop[0].x * CELL, loop[0].y * CELL);
            for (let i = 1; i < loop.length; i++) ctx.lineTo(loop[i].x * CELL, loop[i].y * CELL);
            ctx.closePath();
            ctx.stroke();
          });
        });
      }

      // Territory borders, batched per owner
      this._drawTerritoryBorders(ctx, grid, viewX0, viewY0, viewX1, viewY1, zoom);

      // Trails
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (!p.alive || !p.poly || !p.poly.length) continue;
        const skin = NP.getSkin(p.skinId);
        const path = new Path2D();
        path.moveTo(p.poly[0].x, p.poly[0].y);
        for (let j = 1; j < p.poly.length; j++) path.lineTo(p.poly[j].x, p.poly[j].y);
        path.lineTo(p.x, p.y);
        ctx.globalAlpha = (p.trailCells && p.trailCells.length) || p.trailing ? 1 : 0.85;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (!this.lowFx) {
          ctx.save();
          ctx.shadowColor = skin.glow || skin.base;
          ctx.shadowBlur = 20;
          ctx.strokeStyle = NP.rgba(skin.base, 0.9);
          ctx.lineWidth = 10;
          ctx.stroke(path);
          ctx.restore();
        }
        ctx.strokeStyle = 'rgba(6,9,24,0.5)';
        ctx.lineWidth = 15.5;
        ctx.stroke(path);
        ctx.strokeStyle = skin.base;
        ctx.lineWidth = 11;
        ctx.stroke(path);
        ctx.strokeStyle = skin.accent;
        ctx.lineWidth = 4.2;
        ctx.stroke(path);
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 1.6;
        ctx.stroke(path);
      }
      ctx.globalAlpha = 1;

      // Players
      const ordered = players.slice().sort((a, b) => (a.id === localId ? 1 : 0) - (b.id === localId ? 1 : 0));
      for (let i = 0; i < ordered.length; i++) {
        const p = ordered[i];
        if (!p.alive) continue;
        const skin = NP.getSkin(p.skinId);
        // soft shadow
        ctx.fillStyle = 'rgba(0,0,0,0.36)';
        ctx.beginPath();
        ctx.ellipse(p.x + 2, p.y + 8, 20, 10, 0, 0, TAU);
        ctx.fill();
        // shield ring
        if (p.shield > 0) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 10 + p.id);
          ctx.strokeStyle = NP.rgba(skin.accent, 0.25 + 0.35 * pulse);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 25 + pulse * 3, 0, TAU);
          ctx.stroke();
        }
        if (p.id === localId) {
          const a0 = time * 1.8;
          ctx.lineCap = 'round';
          ctx.strokeStyle = NP.rgba(skin.glow || skin.base, 0.5);
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 26, 0, TAU);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.95)';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 22.5, a0, a0 + 1.35);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(p.x, p.y, 22.5, a0 + Math.PI, a0 + Math.PI + 1.35);
          ctx.stroke();
        }
        NP.drawSkin(ctx, skin, p.x, p.y, NP.PLAYER_RADIUS, p.angle, time, { glow: 0.8, eyes: true });
      }

      // Particles
      this._drawParticles(ctx);

      // Arena wall: the border is a solid neon wall, not a death zone.
      ctx.save();
      if (this.mapName === 'circle') {
        const cx = WORLD / 2;
        const cy = WORLD / 2;
        const r = (Math.min(COLS, ROWS) / 2 - 1.5) * CELL;
        if (!this.lowFx) {
          ctx.shadowColor = '#ff4fd8';
          ctx.shadowBlur = 26;
        }
        ctx.strokeStyle = 'rgba(255,79,216,0.95)';
        ctx.lineWidth = this.lowFx ? 10 : 7;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(110,230,255,0.8)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(cx, cy, r - 6, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([CELL * 0.9, CELL * 0.9]);
        ctx.lineDashOffset = -time * 70;
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(cx, cy, r - 14, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const wallW = CELL * 2;
        if (this.wallPattern) {
          ctx.fillStyle = this.wallPattern;
          ctx.fillRect(-wallW, -wallW, WORLD + wallW * 2, wallW);
          ctx.fillRect(-wallW, WORLD, WORLD + wallW * 2, wallW);
          ctx.fillRect(-wallW, 0, wallW, WORLD);
          ctx.fillRect(WORLD, 0, wallW, WORLD);
        }
        if (!this.lowFx) {
          ctx.shadowColor = '#ff4fd8';
          ctx.shadowBlur = 26;
        }
        ctx.strokeStyle = 'rgba(255,79,216,0.95)';
        ctx.lineWidth = this.lowFx ? 10 : 7;
        ctx.strokeRect(0, 0, WORLD, WORLD);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(110,230,255,0.8)';
        ctx.lineWidth = 2.4;
        ctx.strokeRect(6, 6, WORLD - 12, WORLD - 12);
        ctx.setLineDash([CELL * 0.9, CELL * 0.9]);
        ctx.lineDashOffset = -time * 70;
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 2.6;
        ctx.strokeRect(17, 17, WORLD - 34, WORLD - 34);
        ctx.setLineDash([]);
      }
      ctx.restore();

      ctx.restore();

      // ---- Screen-space labels ----
      this._drawLabels(ctx, ordered, localId, zoom, w, h);

      // Corner vignette
      if (!this.lowFx) {
        const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.36, w / 2, h / 2, Math.max(w, h) * 0.74);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(0,0,0,0.42)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }

      this._drawMinimap(grid, players, localId, zoom, time);
    }

    _drawTerritoryBorders(ctx, grid, x0, y0, x1, y1, zoom) {
      const c0 = Math.max(0, Math.floor(x0 / CELL) - 1);
      const c1 = Math.min(COLS - 1, Math.floor(x1 / CELL) + 1);
      const r0 = Math.max(0, Math.floor(y0 / CELL) - 1);
      const r1 = Math.min(ROWS - 1, Math.floor(y1 / CELL) + 1);
      if (c1 < c0 || r1 < r0) return;
      const paths = new Map();
      const getPath = (id) => {
        let path = paths.get(id);
        if (!path) {
          path = new Path2D();
          paths.set(id, path);
        }
        return path;
      };
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const idx = r * COLS + c;
          const id = grid[idx];
          if (!id) continue;
          const x = c * CELL;
          const y = r * CELL;
          let path = null;
          if (c === 0 || grid[idx - 1] !== id) {
            path = path || getPath(id);
            path.moveTo(x, y);
            path.lineTo(x, y + CELL);
          }
          if (c === COLS - 1 || grid[idx + 1] !== id) {
            path = path || getPath(id);
            path.moveTo(x + CELL, y);
            path.lineTo(x + CELL, y + CELL);
          }
          if (r === 0 || grid[idx - COLS] !== id) {
            path = path || getPath(id);
            path.moveTo(x, y);
            path.lineTo(x + CELL, y);
          }
          if (r === ROWS - 1 || grid[idx + COLS] !== id) {
            path = path || getPath(id);
            path.moveTo(x, y + CELL);
            path.lineTo(x + CELL, y + CELL);
          }
        }
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      paths.forEach((path, id) => {
        const col = this.ownerColors.get(id);
        if (!col) return;
        if (!this.lowFx) {
          ctx.save();
          ctx.shadowColor = col.glow;
          ctx.shadowBlur = 16;
          ctx.strokeStyle = NP.rgba(col.base, 0.8);
          ctx.lineWidth = Math.max(3.4, 4 / zoom);
          ctx.stroke(path);
          ctx.restore();
        }
        ctx.strokeStyle = 'rgba(6,9,24,0.6)';
        ctx.lineWidth = Math.max(6, 7.5 / zoom);
        ctx.stroke(path);
        ctx.strokeStyle = col.base;
        ctx.lineWidth = Math.max(3, 4 / zoom);
        ctx.stroke(path);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = Math.max(1, 1.4 / zoom);
        ctx.stroke(path);
      });
    }

    _drawLabels(ctx, players, localId, zoom, w, h) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (!p.alive) continue;
        const sx = (p.x - this.cam.x) * zoom + w / 2 + this.shakeX;
        const sy = (p.y - this.cam.y) * zoom + h / 2 + this.shakeY;
        if (sx < -140 || sx > w + 140 || sy < -40 || sy > h + 60) continue;
        const elite = p.id === localId;
        const skin = NP.getSkin(p.skinId);
        const rank = NP.RANKS[NP.clamp(p.rankIndex || 0, 0, NP.RANKS.length - 1)];
        const font = elite ? '800 12.5px "Segoe UI", system-ui, sans-serif' : '700 12px "Segoe UI", system-ui, sans-serif';
        ctx.font = font;
        const label = p.name;
        const tw = ctx.measureText(label).width;
        const pillH = 23;
        const pillW = 24 + tw + 9;
        const pillX = sx - pillW / 2;
        const labelY = sy - 36 - Math.min(10, NP.PLAYER_RADIUS * zoom * 0.25);
        const pillY = labelY - pillH / 2;

        // Rounded pill behind the label.
        roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
        ctx.fillStyle = elite ? 'rgba(6,11,30,0.9)' : 'rgba(5,9,24,0.72)';
        ctx.fill();
        ctx.lineWidth = elite ? 1.6 : 1;
        ctx.strokeStyle = elite ? NP.rgba(skin.base, 0.9) : 'rgba(126,156,255,0.28)';
        ctx.stroke();

        // rank chip
        const bx = pillX + 12.5;
        const bg = ctx.createLinearGradient(bx - 7, labelY - 7, bx + 7, labelY + 7);
        bg.addColorStop(0, rank.color);
        bg.addColorStop(1, rank.color2);
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, labelY, 8, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#0b0d18';
        ctx.font = '900 7px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(rank.short, bx, labelY + 0.5);

        // name
        ctx.textAlign = 'left';
        ctx.font = font;
        ctx.fillStyle = elite ? '#ffffff' : 'rgba(236,242,255,0.96)';
        ctx.fillText(label, pillX + 24, labelY + 0.5);
      }
    }

    _drawMinimap(grid, players, localId, zoom, time) {
      const canvas = this.mini;
      if (!canvas) return;
      const cssW = canvas.clientWidth || 150;
      const cssH = canvas.clientHeight || cssW;
      const size = Math.min(cssW, cssH);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.max(1, Math.round(size * dpr));
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      const m = this.mctx;
      m.setTransform(dpr, 0, 0, dpr, 0, 0);
      m.clearRect(0, 0, size, size);

      const bg = m.createLinearGradient(0, 0, size, size);
      bg.addColorStop(0, '#0c1430');
      bg.addColorStop(1, '#070a18');
      m.fillStyle = bg;
      m.fillRect(0, 0, size, size);

      // faint grid
      m.strokeStyle = 'rgba(140,170,255,0.09)';
      m.lineWidth = 1;
      m.beginPath();
      for (let i = 1; i < 4; i++) {
        const pos = (i / 4) * size;
        m.moveTo(pos, 0);
        m.lineTo(pos, size);
        m.moveTo(0, pos);
        m.lineTo(size, pos);
      }
      m.stroke();

      m.imageSmoothingEnabled = true;
      m.drawImage(this.miniGridCanvas, 0, 0, COLS, ROWS, 0, 0, size, size);

      // trails
      m.lineCap = 'round';
      m.lineJoin = 'round';
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (!p.alive || !p.poly || !p.poly.length) continue;
        const skin = NP.getSkin(p.skinId);
        const k = size / WORLD;
        m.strokeStyle = skin.accent;
        m.globalAlpha = 0.9;
        m.lineWidth = 1.2;
        m.beginPath();
        m.moveTo(p.poly[0].x * k, p.poly[0].y * k);
        for (let j = 1; j < p.poly.length; j++) m.lineTo(p.poly[j].x * k, p.poly[j].y * k);
        m.lineTo(p.x * k, p.y * k);
        m.stroke();
      }
      m.globalAlpha = 1;

      // camera viewport
      const k = size / WORLD;
      const vx0 = NP.clamp((this.cam.x - this.w / (2 * zoom)) * k, 0, size);
      const vy0 = NP.clamp((this.cam.y - this.h / (2 * zoom)) * k, 0, size);
      const vx1 = NP.clamp((this.cam.x + this.w / (2 * zoom)) * k, 0, size);
      const vy1 = NP.clamp((this.cam.y + this.h / (2 * zoom)) * k, 0, size);
      m.strokeStyle = 'rgba(255,255,255,0.55)';
      m.lineWidth = 1;
      m.strokeRect(vx0 + 0.5, vy0 + 0.5, Math.max(1, vx1 - vx0 - 1), Math.max(1, vy1 - vy0 - 1));

      // players
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (!p.alive) continue;
        const skin = NP.getSkin(p.skinId);
        const x = NP.clamp(p.x * k, 3, size - 3);
        const y = NP.clamp(p.y * k, 3, size - 3);
        const isLocal = p.id === localId;
        if (isLocal) {
          const pulse = 5.5 + Math.sin(time * 6) * 1.2;
          m.strokeStyle = 'rgba(255,255,255,0.9)';
          m.lineWidth = 1.6;
          m.beginPath();
          m.arc(x, y, pulse, 0, TAU);
          m.stroke();
        }
        m.fillStyle = skin.base;
        m.beginPath();
        m.arc(x, y, isLocal ? 3.6 : 2.8, 0, TAU);
        m.fill();
        m.strokeStyle = 'rgba(4,7,18,0.85)';
        m.lineWidth = 1;
        m.stroke();
      }
    }
  }

  NP.Renderer = Renderer;
})();
