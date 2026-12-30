(function () {
  'use strict';

  const NP = window.NP;
  const COLS = NP.COLS;
  const ROWS = NP.ROWS;
  const CELL = NP.CELL;
  const TOTAL = NP.TOTAL;
  const WORLD = NP.WORLD;
  const TAU = Math.PI * 2;
  const BOUND = 5;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const PLAN_MARGIN = 4; // cells kept between planned waypoints and arena border

  function round1(v) { return Math.round(v * 10) / 10; }
  function round2(v) { return Math.round(v * 100) / 100; }

  // Encode the territory grid as run-length pairs "count.owner" in base 36.
  NP.encodeGridRLE = function (grid) {
    const out = [];
    let cur = grid[0];
    let count = 1;
    for (let i = 1; i < grid.length; i++) {
      const v = grid[i];
      if (v === cur) count++;
      else {
        out.push(count.toString(36) + '.' + cur.toString(36));
        cur = v;
        count = 1;
      }
    }
    out.push(count.toString(36) + '.' + cur.toString(36));
    return out.join(',');
  };

  NP.decodeGridRLE = function (str, target) {
    const grid = target || new Uint16Array(TOTAL);
    let pos = 0;
    if (typeof str === 'string' && str.length) {
      const parts = str.split(',');
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const dot = p.indexOf('.');
        if (dot < 0) continue;
        const n = parseInt(p.slice(0, dot), 36);
        const v = parseInt(p.slice(dot + 1), 36);
        if (!(n > 0)) continue;
        const end = Math.min(TOTAL, pos + n);
        grid.fill(v, pos, end);
        pos = end;
      }
    }
    if (pos < TOTAL) grid.fill(0, pos, TOTAL);
    return grid;
  };

  class World {
    /**
     * @param {Array} setup [{id, name, skinId, rankIndex, isBot, isLocal}]
     * @param {Object} opts {seed, onEvent}
     */
    constructor(setup, opts) {
      const options = opts || {};
      this.owner = new Uint16Array(TOTAL);
      this.trailOwner = new Uint16Array(TOTAL);
      this.visitStamp = new Uint32Array(TOTAL);
      this.stamp = 1;
      this.queue = new Int32Array(TOTAL);
      this.events = [];
      this.onEvent = options.onEvent || null;
      this.seed = options.seed || ((Date.now() ^ 0x9e3779b9) >>> 0);
      this.rng = NP.mulberry32(this.seed);
      this.time = 0;
      this.players = [];
      this.byId = new Map();
      this.map = (options && options.map) || 'circle';
      this.blocked = null;
      this._buildMap(this.map);

      (setup || []).forEach((s) => {
        const p = this._makePlayer(s);
        this.players.push(p);
        this.byId.set(p.id, p);
      });
      this.players.forEach((p) => this.spawnPlayer(p, true));
      this.recount();
    }

    _makePlayer(s) {
      const skin = NP.getSkin(s.skinId);
      const isBot = !!s.isBot;
      return {
        id: s.id,
        name: NP.sanitizeName(s.name),
        skinId: skin.id,
        rankIndex: Number.isFinite(s.rankIndex) ? NP.clamp(Math.floor(s.rankIndex), 0, NP.RANKS.length - 1) : 0,
        isBot,
        isLocal: !!s.isLocal,
        // Humans wait for their first direction before moving; bots always move.
        hasInput: isBot,
        x: 0,
        y: 0,
        angle: this.rng() * TAU,
        targetAngle: 0,
        alive: false,
        shield: 0,
        respawnTimer: 0,
        speed: isBot ? NP.BOT_SPEED + this.rng() * 9 : NP.PLAYER_SPEED,
        turnRate: isBot ? NP.BOT_TURN_RATE + this.rng() * 0.55 : NP.TURN_RATE,
        trailCells: [],
        trailSet: new Set(),
        poly: [],
        lastCell: -1,
        cells: 0,
        pct: 0,
        kills: 0,
        deaths: 0,
        ai: isBot ? {
          state: 'idle',
          plan: null,
          wp: 0,
          wasTrailing: false,
          hunt: null,
          huntCooldown: 0.5 + this.rng() * 1.6,
          returnPos: null,
          fallback: null,
        } : null,
      };
    }

    // -------------------------------------------------------------------------
    // Map shapes: a blocked cell is water / wall and can never be owned.
    // -------------------------------------------------------------------------
    _buildMap(name) {
      this.map = name || 'circle';
      this.blocked = new Uint8Array(TOTAL);
      if (this.map === 'circle') {
        const cx = (COLS - 1) / 2;
        const cy = (ROWS - 1) / 2;
        const r = Math.min(COLS, ROWS) / 2 - 1.5;
        const r2 = r * r;
        for (let row = 0; row < ROWS; row++) {
          for (let col = 0; col < COLS; col++) {
            const dx = col - cx;
            const dy = row - cy;
            if (dx * dx + dy * dy > r2) this.blocked[row * COLS + col] = 1;
          }
        }
      }
    }

    _isBlockedCell(col, row) {
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return true;
      return !!this.blocked[row * COLS + col];
    }

    _clampToBounds(p) {
      if (this.map === 'circle') {
        const cx = WORLD / 2;
        const cy = WORLD / 2;
        const maxR = (Math.min(COLS, ROWS) / 2 - 1.5) * CELL;
        const dx = p.x - cx;
        const dy = p.y - cy;
        const d = Math.hypot(dx, dy);
        if (d > maxR && d > 0) {
          const k = maxR / d;
          p.x = cx + dx * k;
          p.y = cy + dy * k;
        }
      } else {
        if (p.x < BOUND || p.x > WORLD - BOUND || p.y < BOUND || p.y > WORLD - BOUND) {
          p.x = NP.clamp(p.x, BOUND, WORLD - BOUND);
          p.y = NP.clamp(p.y, BOUND, WORLD - BOUND);
        }
      }
    }

    // -------------------------------------------------------------------------
    // Spawning and territory bookkeeping
    // -------------------------------------------------------------------------
    spawnPlayer(p, initial) {
      const margin = 8;
      let best = null;
      let bestScore = -Infinity;
      const tries = 90;
      for (let t = 0; t < tries; t++) {
        const cc = margin + Math.floor(this.rng() * (COLS - margin * 2));
        const rr = margin + Math.floor(this.rng() * (ROWS - margin * 2));
        const cx = (cc + 0.5) * CELL;
        const cy = (rr + 0.5) * CELL;
        let occupied = 0;
        let trails = 0;
        for (let dr = -NP.BASE_RADIUS; dr <= NP.BASE_RADIUS; dr++) {
          for (let dc = -NP.BASE_RADIUS; dc <= NP.BASE_RADIUS; dc++) {
            const idx = (rr + dr) * COLS + (cc + dc);
            if (this.blocked && this.blocked[idx]) { occupied += 1000; continue; }
            const own = this.owner[idx];
            if (own !== 0 && own !== p.id) occupied++;
            if (this.trailOwner[idx] !== 0) trails++;
          }
        }
        let minDist = WORLD;
        for (let i = 0; i < this.players.length; i++) {
          const q = this.players[i];
          if (q === p || !q.alive) continue;
          const d = Math.hypot(q.x - cx, q.y - cy);
          if (d < minDist) minDist = d;
        }
        const score = -occupied * 100000 - trails * 1000 + Math.min(minDist, 18 * CELL);
        if (occupied === 0 && trails === 0 && minDist >= 15 * CELL) {
          best = { cc, rr };
          break;
        }
        if (score > bestScore) {
          bestScore = score;
          best = { cc, rr };
        }
      }
      if (!best) best = { cc: COLS >> 1, rr: ROWS >> 1 };

      this._clearTrail(p);
      for (let dr = -NP.BASE_RADIUS; dr <= NP.BASE_RADIUS; dr++) {
        for (let dc = -NP.BASE_RADIUS; dc <= NP.BASE_RADIUS; dc++) {
          const c = best.cc + dc;
          const r = best.rr + dr;
          if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
          this.owner[r * COLS + c] = p.id;
        }
      }
      p.x = (best.cc + 0.5) * CELL;
      p.y = (best.rr + 0.5) * CELL;
      p.angle = this.rng() * TAU;
      p.targetAngle = p.angle;
      p.hasInput = !!p.isBot;
      p.alive = true;
      p.shield = initial ? 1.2 : NP.SPAWN_SHIELD;
      p.respawnTimer = 0;
      p.lastCell = best.rr * COLS + best.cc;
      if (p.ai) {
        p.ai.state = 'idle';
        p.ai.plan = null;
        p.ai.wp = 0;
        p.ai.wasTrailing = false;
        p.ai.hunt = null;
        p.ai.returnPos = null;
        p.ai.fallback = null;
        p.ai.huntCooldown = 0.5 + this.rng() * 1.4;
      }
      this.recount();
      if (!initial) {
        this._emit({ t: 'respawn', id: p.id, x: round1(p.x), y: round1(p.y) });
      }
    }

    recount() {
      for (let i = 0; i < this.players.length; i++) {
        this.players[i].cells = 0;
        this.players[i].pct = 0;
      }
      if (this.blocked) {
        for (let i = 0; i < TOTAL; i++) {
          if (this.blocked[i] && this.owner[i]) this.owner[i] = 0;
        }
      }
      for (let i = 0; i < TOTAL; i++) {
        const id = this.owner[i];
        if (!id) continue;
        const p = this.byId.get(id);
        if (p) p.cells++;
        else this.owner[i] = 0;
      }
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[i];
        p.pct = (p.cells / TOTAL) * 100;
      }
    }

    _clearTrail(p) {
      const cells = p.trailCells;
      for (let i = 0; i < cells.length; i++) {
        const idx = cells[i];
        if (this.trailOwner[idx] === p.id) this.trailOwner[idx] = 0;
      }
      cells.length = 0;
      p.trailSet.clear();
      p.poly.length = 0;
    }

    _addTrailCell(p, idx) {
      p.trailCells.push(idx);
      p.trailSet.add(idx);
      if (this.trailOwner[idx] === 0 || this.trailOwner[idx] === p.id) {
        this.trailOwner[idx] = p.id;
      }
    }

    _recordTrailPoint(p) {
      const poly = p.poly;
      if (!poly.length) {
        poly.push({ x: round1(p.x), y: round1(p.y) });
        return;
      }
      const last = poly[poly.length - 1];
      const dx = p.x - last.x;
      const dy = p.y - last.y;
      if (dx * dx + dy * dy >= 25) poly.push({ x: round1(p.x), y: round1(p.y) });
      if (poly.length > 380) {
        const thinned = [poly[0]];
        for (let i = 1; i < poly.length - 1; i += 2) thinned.push(poly[i]);
        thinned.push(poly[poly.length - 1]);
        p.poly = thinned;
      }
    }

    _sampleTrail(p, maxPts) {
      const poly = p.poly;
      if (!poly.length) return [{ x: round1(p.x), y: round1(p.y) }];
      const limit = maxPts || 8;
      const out = [];
      const step = Math.max(1, Math.floor(poly.length / limit));
      for (let i = 0; i < poly.length; i += step) {
        out.push({ x: round1(poly[i].x), y: round1(poly[i].y) });
        if (out.length >= limit - 1) break;
      }
      const last = poly[poly.length - 1];
      const prev = out[out.length - 1];
      if (!prev || prev.x !== round1(last.x) || prev.y !== round1(last.y)) {
        out.push({ x: round1(last.x), y: round1(last.y) });
      }
      return out;
    }

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------
    _emit(ev) {
      this.events.push(ev);
      if (this.events.length > 160) this.events.shift();
      if (this.onEvent) {
        try { this.onEvent(ev); } catch (err) { console.error('[event]', err); }
      }
    }

    takeEvents() {
      const ev = this.events;
      this.events = [];
      return ev;
    }

    // -------------------------------------------------------------------------
    // Simulation step
    // -------------------------------------------------------------------------
    step(dt) {
      if (!(dt > 0)) return;
      this.time += dt;

      let hasBots = false;
      for (let i = 0; i < this.players.length; i++) {
        if (this.players[i].isBot && this.players[i].alive) { hasBots = true; break; }
      }
      if (hasBots) this._updateBots(dt);

      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[i];
        if (!p.alive) {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) this.spawnPlayer(p, false);
          continue;
        }
        if (p.shield > 0) p.shield = Math.max(0, p.shield - dt);
        if (!p.isBot && !p.hasInput) continue;
        p.angle = NP.turnToward(p.angle, p.targetAngle, p.turnRate * dt);

        const dirX = Math.cos(p.angle);
        const dirY = Math.sin(p.angle);
        let remaining = p.speed * dt;
        while (remaining > 0 && p.alive) {
          const stepLen = Math.min(remaining, CELL * 0.28);
          p.x += dirX * stepLen;
          p.y += dirY * stepLen;
          remaining -= stepLen;

          // The arena border is a wall, not a death zone.
          this._clampToBounds(p);
          this._handleCell(p);
        }
        if (p.alive && p.trailCells.length) this._recordTrailPoint(p);
      }
    }

    _handleCell(p) {
      let col = Math.floor(p.x / CELL);
      let row = Math.floor(p.y / CELL);
      if (col < 0) col = 0; else if (col >= COLS) col = COLS - 1;
      if (row < 0) row = 0; else if (row >= ROWS) row = ROWS - 1;
      const idx = row * COLS + col;
      if (idx === p.lastCell) return;

      if (this.blocked && this.blocked[idx]) {
        p.lastCell = idx;
        return;
      }

      const ownerId = this.owner[idx];
      const trailing = p.trailCells.length > 0;

      if (!trailing) {
        if (ownerId === p.id) {
          p.lastCell = idx;
          return;
        }
        const otherTrail = this.trailOwner[idx];
        if (otherTrail && otherTrail !== p.id) {
          this._hitTrail(p, otherTrail);
          if (!p.alive) return;
        }
        // Start a fresh trail.
        p.poly.length = 0;
        p.poly.push({ x: round1(p.x), y: round1(p.y) });
        this._addTrailCell(p, idx);
        p.lastCell = idx;
        return;
      }

      // Already outside: entering an own cell closes the loop.
      if (ownerId === p.id) {
        this._finishTrail(p, idx);
        p.lastCell = idx;
        return;
      }

      // Crossing the own trail is not fatal: the whole trail forms a closed loop
      // (the new stretch ends on an old trail cell), so close and capture it.
      if (p.trailSet.has(idx)) {
        this._finishTrail(p, idx);
        p.lastCell = idx;
        return;
      }

      const otherTrail = this.trailOwner[idx];
      if (otherTrail && otherTrail !== p.id) {
        this._hitTrail(p, otherTrail);
        if (!p.alive) return;
      }

      // After the opponent's trail was removed, this cell may still be marked by a shielded target.
      this._addTrailCell(p, idx);
      p.lastCell = idx;
    }

    _hitTrail(attacker, victimId) {
      const victim = this.byId.get(victimId);
      if (!victim || victim === attacker || !victim.alive) return;
      if (victim.shield > 0) return;
      this.eliminate(victim, attacker.id, 'trail');
    }

    /**
     * Flood-fill from the arena border. Own territory and the active trail are walls.
     * Every non-own cell that cannot reach the border is enclosed by the loop.
     */
    _findEnclosed(p, trailSet) {
      this.stamp = (this.stamp + 1) >>> 0;
      if (this.stamp === 0) {
        this.visitStamp.fill(0);
        this.stamp = 1;
      }
      const stamp = this.stamp;
      const seen = this.visitStamp;
      const owner = this.owner;
      const queue = this.queue;
      let head = 0;
      let tail = 0;

      const blocked = this.blocked;
      const passable = (idx) => !blocked[idx] && owner[idx] !== p.id && !trailSet.has(idx);
      const push = (idx) => {
        if (seen[idx] !== stamp && passable(idx)) {
          seen[idx] = stamp;
          queue[tail++] = idx;
        }
      };

      // Blocked cells (water) are treated as already-visited outside space.
      if (blocked) {
        for (let i = 0; i < TOTAL; i++) {
          if (blocked[i]) seen[i] = stamp;
        }
      }

      // Seed from every playable cell touching the arena boundary (grid edge or water).
      // This keeps the flood fill correct for non-rectangular maps (e.g. circle).
      for (let i = 0; i < TOTAL; i++) {
        if (blocked && blocked[i]) continue;
        const c = i % COLS;
        const r = (i / COLS) | 0;
        let boundary = (c === 0 || c === COLS - 1 || r === 0 || r === ROWS - 1);
        if (!boundary && blocked) {
          if ((c > 0 && blocked[i - 1]) || (c < COLS - 1 && blocked[i + 1]) ||
              (r > 0 && blocked[i - COLS]) || (r < ROWS - 1 && blocked[i + COLS])) {
            boundary = true;
          }
        }
        if (boundary) push(i);
      }

      while (head < tail) {
        const idx = queue[head++];
        const c = idx % COLS;
        if (c > 0) push(idx - 1);
        if (c < COLS - 1) push(idx + 1);
        if (idx >= COLS) push(idx - COLS);
        if (idx < TOTAL - COLS) push(idx + COLS);
      }

      const enclosed = [];
      for (let i = 0; i < TOTAL; i++) {
        if (blocked && blocked[i]) continue;
        if (owner[i] !== p.id && !trailSet.has(i) && seen[i] !== stamp) enclosed.push(i);
      }
      return enclosed;
    }

    _finishTrail(p, closeIdx) {
      const trailCells = p.trailCells;
      if (trailCells.length < NP.MIN_TRAIL_CELLS) {
        this._clearTrail(p);
        return;
      }
      const trailSet = p.trailSet;
      const enclosed = this._findEnclosed(p, trailSet);
      if (enclosed.length < NP.MIN_ENCLOSED_CELLS) {
        this._clearTrail(p);
        return;
      }

      const pts = this._sampleTrail(p, 8);
      const gained = trailCells.length + enclosed.length;

      for (let i = 0; i < trailCells.length; i++) {
        const idx = trailCells[i];
        if (this.trailOwner[idx] === p.id) this.trailOwner[idx] = 0;
        this.owner[idx] = p.id;
      }
      for (let i = 0; i < enclosed.length; i++) this.owner[enclosed[i]] = p.id;

      trailCells.length = 0;
      trailSet.clear();
      p.poly.length = 0;
      p.lastCell = closeIdx;

      this.recount();
      this._emit({
        t: 'capture',
        id: p.id,
        cells: gained,
        enclosed: enclosed.length,
        pct: round2(p.pct),
        x: round1(p.x),
        y: round1(p.y),
        pts,
      });

      // Players whose whole territory was swallowed are eliminated.
      for (let i = 0; i < this.players.length; i++) {
        const q = this.players[i];
        if (q !== p && q.alive && q.cells === 0) this.eliminate(q, p.id, 'territory');
      }
    }

    eliminate(p, killerId, cause) {
      if (!p.alive) return false;
      if (cause === 'trail' && p.shield > 0) return false;

      p.alive = false;
      p.deaths++;
      p.respawnTimer = NP.RESPAWN_TIME;
      p.shield = 0;
      this._clearTrail(p);

      let creditKiller = null;
      if (killerId && killerId !== p.id) {
        const k = this.byId.get(killerId);
        if (k) {
          k.kills++;
          creditKiller = k;
        }
      }

      // Crossing an opponent's trail hands their whole territory to the attacker.
      // Other causes (own trail) leave the territory empty for anyone to take.
      const giveTerritory = cause === 'trail' && !!creditKiller;
      const owner = this.owner;
      let takenCells = 0;
      for (let i = 0; i < TOTAL; i++) {
        if (owner[i] === p.id) {
          if (giveTerritory) {
            owner[i] = creditKiller.id;
            takenCells++;
          } else {
            owner[i] = 0;
          }
        }
      }
      this.recount();

      this._emit({
        t: 'kill',
        k: creditKiller ? creditKiller.id : (killerId || 0),
        v: p.id,
        c: cause,
        x: round1(p.x),
        y: round1(p.y),
        taken: takenCells,
      });
      if (giveTerritory && takenCells > 0) {
        this._emit({
          t: 'capture',
          id: creditKiller.id,
          cells: takenCells,
          enclosed: takenCells,
          takeover: 1,
          pct: round2(creditKiller.pct),
          x: round1(creditKiller.x),
          y: round1(creditKiller.y),
          pts: [],
        });
      }
      return true;
    }

    removePlayer(id) {
      const p = this.byId.get(id);
      if (!p) return;
      this._clearTrail(p);
      for (let i = 0; i < TOTAL; i++) {
        if (this.owner[i] === id) this.owner[i] = 0;
      }
      // Mutate in place: the app keeps a reference to this.players for rendering.
      const index = this.players.indexOf(p);
      if (index >= 0) this.players.splice(index, 1);
      this.byId.delete(id);
      this.recount();
    }

    // -------------------------------------------------------------------------
    // Bot AI
    // -------------------------------------------------------------------------
    _updateBots(dt) {
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[i];
        if (p.isBot && p.alive) this._updateBot(p, dt);
      }
    }

    _updateBot(p, dt) {
      const ai = p.ai;
      const trailing = p.trailCells.length > 0;
      ai.huntCooldown = Math.max(0, ai.huntCooldown - dt);

      if (trailing) {
        ai.wasTrailing = true;
      } else if (ai.wasTrailing) {
        ai.wasTrailing = false;
        if (ai.state === 'plan' || ai.state === 'return') {
          ai.state = 'idle';
          ai.plan = null;
          ai.wp = 0;
          ai.returnPos = null;
          ai.hunt = null;
        }
      }
      if (trailing && ai.state === 'idle') {
        ai.state = 'return';
        ai.returnPos = this._findSafeReturn(p);
        ai.plan = null;
        ai.hunt = null;
      }

      if (ai.state === 'hunt') {
        const h = ai.hunt;
        const victim = h ? this.byId.get(h.victim) : null;
        const valid = !!(victim && victim.alive && victim.shield <= 0 && victim.trailSet.has(h.cell));
        if (valid) {
          this._steerBot(p, h.tx, h.ty);
          return;
        }
        ai.hunt = null;
        ai.huntCooldown = Math.max(ai.huntCooldown, 1.2);
        if (trailing) {
          ai.state = 'return';
          ai.returnPos = this._findSafeReturn(p);
        } else {
          ai.state = 'idle';
        }
      }

      if (ai.state === 'return') {
        if (!ai.returnPos) ai.returnPos = this._findSafeReturn(p);
        if (ai.returnPos) {
          this._steerBot(p, ai.returnPos.x, ai.returnPos.y);
          return;
        }
        if (trailing) {
          this._steerBot(p, WORLD / 2, WORLD / 2);
          return;
        }
        ai.state = 'idle';
      }

      if (ai.state === 'plan') {
        if (ai.plan) {
          const reach = CELL * 0.6;
          while (ai.wp < ai.plan.length && NP.dist2(p.x, p.y, ai.plan[ai.wp].x, ai.plan[ai.wp].y) < reach * reach) {
            ai.wp++;
          }
          const target = ai.plan[ai.wp];
          if (target) {
            this._steerBot(p, target.x, target.y);
            return;
          }
          ai.plan = null;
          ai.wp = 0;
          if (trailing) {
            ai.state = 'return';
            ai.returnPos = this._findSafeReturn(p);
            if (ai.returnPos) {
              this._steerBot(p, ai.returnPos.x, ai.returnPos.y);
              return;
            }
          }
          ai.state = 'idle';
        } else {
          ai.state = 'idle';
        }
      }

      // Idle inside own territory: look for an exposed enemy trail, else plan a new loop.
      if (ai.huntCooldown <= 0 && this._tryHunt(p)) {
        this._steerBot(p, ai.hunt.tx, ai.hunt.ty);
        return;
      }

      const plan = this._choosePlan(p);
      if (plan) {
        ai.plan = plan;
        ai.wp = 0;
        ai.state = 'plan';
        ai.wasTrailing = false;
        this._steerBot(p, plan[0].x, plan[0].y);
        return;
      }

      if (!ai.fallback || NP.dist2(p.x, p.y, ai.fallback.x, ai.fallback.y) < (CELL * 1.8) * (CELL * 1.8)) {
        ai.fallback = {
          x: CELL * (20 + this.rng() * (COLS - 40)),
          y: CELL * (20 + this.rng() * (ROWS - 40)),
        };
      }
      this._steerBot(p, ai.fallback.x, ai.fallback.y);
    }

    _steerBot(p, tx, ty) {
      const margin = CELL * 2.2;
      if (p.x < margin || p.x > WORLD - margin || p.y < margin || p.y > WORLD - margin) {
        const ix = NP.clamp(p.x, CELL * 10, WORLD - CELL * 10);
        const iy = NP.clamp(p.y, CELL * 10, WORLD - CELL * 10);
        p.targetAngle = Math.atan2(iy - p.y, ix - p.x);
        return;
      }
      p.targetAngle = Math.atan2(ty - p.y, tx - p.x);
    }

    _tryHunt(p) {
      const range = CELL * 15;
      const range2 = range * range;
      let best = null;
      for (let i = 0; i < this.players.length; i++) {
        const q = this.players[i];
        if (q === p || !q.alive || q.shield > 0 || q.trailCells.length < 4) continue;
        if (NP.dist2(p.x, p.y, q.x, q.y) > range2) continue;
        for (let j = 0; j < q.trailCells.length; j++) {
          const idx = q.trailCells[j];
          const c = idx % COLS;
          const r = (idx - c) / COLS;
          if (c < 3 || c > COLS - 4 || r < 3 || r > ROWS - 4) continue;
          const tx = (c + 0.5) * CELL;
          const ty = (r + 0.5) * CELL;
          const d2 = NP.dist2(p.x, p.y, tx, ty);
          if (d2 <= range2 && (!best || d2 < best.d2)) {
            best = { victim: q.id, cell: idx, tx, ty, d2 };
          }
        }
      }
      if (best && this.rng() < 0.82) {
        p.ai.state = 'hunt';
        p.ai.hunt = { victim: best.victim, cell: best.cell, tx: best.tx, ty: best.ty };
        p.ai.plan = null;
        p.ai.returnPos = null;
        p.ai.huntCooldown = 3.2 + this.rng() * 2.6;
        return true;
      }
      p.ai.huntCooldown = 0.7 + this.rng() * 0.8;
      return false;
    }

    _choosePlan(p) {
      const owner = this.owner;
      const frontier = [];
      const ownCells = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const idx = r * COLS + c;
          if (owner[idx] !== p.id) continue;
          const cx = (c + 0.5) * CELL;
          const cy = (r + 0.5) * CELL;
          ownCells.push({ x: cx, y: cy, d2: NP.dist2(p.x, p.y, cx, cy) });
          if (c < PLAN_MARGIN - 1 || c > COLS - PLAN_MARGIN || r < PLAN_MARGIN - 1 || r > ROWS - PLAN_MARGIN) continue;
          for (let d = 0; d < 4; d++) {
            const dx = DIRS[d][0];
            const dy = DIRS[d][1];
            const nc = c + dx;
            const nr = r + dy;
            if (nc < PLAN_MARGIN || nc > COLS - 1 - PLAN_MARGIN || nr < PLAN_MARGIN || nr > ROWS - 1 - PLAN_MARGIN) continue;
            if (owner[nr * COLS + nc] === p.id) continue;
            frontier.push({ x: cx, y: cy, nx: dx, ny: dy, d2: NP.dist2(p.x, p.y, cx, cy) });
          }
        }
      }
      if (!frontier.length || !ownCells.length) return null;
      frontier.sort((a, b) => a.d2 - b.d2);

      const minX = PLAN_MARGIN * CELL;
      const maxX = (COLS - PLAN_MARGIN) * CELL;
      const minY = PLAN_MARGIN * CELL;
      const maxY = (ROWS - PLAN_MARGIN) * CELL;
      const poolSize = Math.min(14, frontier.length);
      const baseDepth = p.cells > 240 ? 7 : 6;
      const baseWidth = p.cells > 240 ? 8 : 6;

      for (let attempt = 0; attempt < 12; attempt++) {
        const B = frontier[Math.floor(this.rng() * poolSize)];
        const depth = baseDepth + Math.floor(this.rng() * 4); // 6..9 (or 7..10)
        const width = baseWidth + Math.floor(this.rng() * 6); // 6..11 (or 8..13)
        let side = this.rng() < 0.5 ? 1 : -1;
        for (let flip = 0; flip < 2; flip++) {
          const sx = -B.ny * side;
          const sy = B.nx * side;
          for (let D = Math.min(depth, 10); D >= 4; D--) {
            for (let Wd = Math.min(width, 13); Wd >= 4; Wd--) {
              const ax = B.x + B.nx * D * CELL;
              const ay = B.y + B.ny * D * CELL;
              const sxx = ax + sx * Wd * CELL;
              const syy = ay + sy * Wd * CELL;
              if (ax < minX || ax > maxX || ay < minY || ay > maxY) continue;
              if (sxx < minX || sxx > maxX || syy < minY || syy > maxY) continue;
              let Cc = null;
              let cd2 = Infinity;
              for (let k = 0; k < ownCells.length; k++) {
                const o = ownCells[k];
                const d2 = NP.dist2(o.x, o.y, sxx, syy);
                if (d2 < cd2) { cd2 = d2; Cc = o; }
              }
              if (!Cc) break;
              if (NP.dist2(Cc.x, Cc.y, B.x, B.y) < (CELL * 3) * (CELL * 3)) continue;
              return [
                { x: B.x, y: B.y },
                { x: ax, y: ay },
                { x: sxx, y: syy },
                { x: Cc.x, y: Cc.y },
              ];
            }
          }
          side = -side;
        }
      }
      return null;
    }

    _findSafeReturn(p) {
      if (!p.trailCells.length) return null;
      const ownCells = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (this.owner[r * COLS + c] === p.id) {
            const x = (c + 0.5) * CELL;
            const y = (r + 0.5) * CELL;
            ownCells.push({ x, y, d2: NP.dist2(p.x, p.y, x, y) });
          }
        }
      }
      if (!ownCells.length) return null;
      ownCells.sort((a, b) => a.d2 - b.d2);
      const ignore = new Set(p.trailCells.slice(-3));
      const limit = Math.min(ownCells.length, 90);
      for (let i = 0; i < limit; i++) {
        const c = ownCells[i];
        if (this._pathClear(p, c.x, c.y, ignore)) return { x: c.x, y: c.y };
      }
      // No clean path found: head to the closest owned cell anyway.
      return { x: ownCells[0].x, y: ownCells[0].y };
    }

    _pathClear(p, tx, ty, ignore) {
      const dx = tx - p.x;
      const dy = ty - p.y;
      const len = Math.hypot(dx, dy);
      if (len < CELL * 0.8) return true;
      const start = Math.min(len * 0.5, CELL * 1.15);
      const step = CELL * 0.36;
      const trailSet = p.trailSet;
      for (let d = start; d < len - CELL * 0.2; d += step) {
        const t = d / len;
        const col = Math.floor((p.x + dx * t) / CELL);
        const row = Math.floor((p.y + dy * t) / CELL);
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = row + dr;
            const cc = col + dc;
            if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
            const idx = rr * COLS + cc;
            if (trailSet.has(idx) && !ignore.has(idx)) return false;
          }
        }
      }
      return true;
    }
  }

  NP.World = World;
})();
