(function () {
  'use strict';

  const NP = window.NP;
  const FIXED_STEP = 1 / 60;
  const SNAP_INTERVAL = 0.06;
  const $ = (id) => document.getElementById(id);

  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function r3(v) { return Math.round(v * 1000) / 1000; }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  class App {
    constructor() {
      this.state = {
        screen: 'menu',
        mode: null, // 'offline' | 'host' | 'guest'
        localId: 1,
        world: null,
        net: null,
        grid: null,
        gridVersion: 0,
        displayPlayers: [],
        accumulator: 0,
        snapshotAccumulator: 0,
        hudTimer: 0,
        tick: 0,
        firstSnapshot: true,
        lastSentGrid: null,
        onlineMeta: new Map(),
        clientPlayersById: new Map(),
        onlineMetaList: [],
        modalOpen: false,
        combo: 0,
        comboTimer: 0,
        wasLeader: false,
        lobby: { code: '', role: 'host', players: [] },
        creating: false,
        joining: false,
        menuToken: 0,
        clientTime: 0,
        inputSendAcc: 0,
        localInputAngle: null,
        lastSentInputAngle: null,
        lastDeathReason: 'Cuidado com os rastros.',
        input: {
          pointerX: window.innerWidth / 2,
          pointerY: window.innerHeight * 0.35,
          mouseSeen: false,
          armX: null,
          armY: null,
          touchActive: false,
          touchId: null,
          touchAngle: null,
          joyBaseX: 0,
          joyBaseY: 0,
          joyMax: 44,
        },
      };
      this.profile = NP.DEFAULT_PROFILE;
      this.audio = null;
      this.renderer = null;
      this.ui = {};
      this.toastQueue = [];
      this.toastBusy = false;
      this.bannerTimeout = null;
      this.hintTimeout = null;
      this.popupTimers = new Set();
      this.lastFrame = 0;
      this.fpsEma = 60;
      this.fxClock = 0;
      this.loopBound = this.loop.bind(this);
      this.raf = 0;
    }

    // -------------------------------------------------------------------------
    // Bootstrap
    // -------------------------------------------------------------------------
    init() {
      const ids = [
        'screen-menu', 'screen-lobby', 'screen-game', 'toasts',
        'daily-goals', 'combo-badge', 'big-banner',
        'sound-toggle', 'player-name', 'btn-offline', 'btn-create-room', 'room-code-input', 'btn-join-room',
        'profile-avatar', 'profile-name', 'profile-rank-badge', 'profile-rank-name', 'profile-xp-total',
        'profile-xp-fill', 'profile-xp-next', 'stat-best-pct', 'stat-kills', 'stat-loops',
        'skin-grid', 'skins-count', 'skin-detail',
        'lobby-role', 'lobby-code', 'btn-copy-code', 'lobby-status-text', 'lobby-count', 'lobby-players',
        'btn-start-match', 'lobby-waiting', 'btn-leave-lobby', 'btn-lobby-back',
        'game-canvas', 'minimap-canvas', 'hud-name', 'hud-rank-badge', 'hud-rank-name', 'hud-pct',
        'hud-kills', 'hud-xp-fill', 'mode-pill', 'leaderboard-list', 'btn-mute', 'btn-exit',
        'kill-feed', 'gain-feed', 'game-hint', 'death-overlay', 'death-reason', 'death-countdown',
        'joystick', 'joystick-knob', 'joystick-base', 'modal-pause', 'pause-eyebrow', 'pause-title',
        'pause-text', 'btn-resume', 'btn-quit',
      ];
      ids.forEach((id) => { this.ui[id] = $(id); });

      this.profile = NP.ProfileStore.load();
      this.audio = new NP.SoundEngine(this.profile.sound);
      this.renderer = new NP.Renderer(this.ui['game-canvas'], this.ui['minimap-canvas']);
      this.ui['player-name'].value = this.profile.name;

      this.bindEvents();
      this.updateProfileUI();
      this.renderSkins();
      this.renderDaily();
      this.updateSoundUI();
      this.showScreen('menu');

      this.lastFrame = performance.now();
      this.raf = requestAnimationFrame(this.loopBound);
      // PeerJS is only fetched when the player creates or joins a room.
    }

    bindEvents() {
      const ui = this.ui;
      const s = this.state;

      ui['btn-offline'].addEventListener('click', () => this.handleOffline());
      ui['btn-create-room'].addEventListener('click', () => this.handleCreateRoom());
      ui['btn-join-room'].addEventListener('click', () => this.handleJoinRoom());
      ui['btn-copy-code'].addEventListener('click', () => this.copyRoomCode());
      ui['btn-leave-lobby'].addEventListener('click', () => this.leaveLobby());
      ui['btn-lobby-back'].addEventListener('click', () => this.leaveLobby());
      ui['btn-start-match'].addEventListener('click', () => this.handleStartMatch());
      ui['sound-toggle'].addEventListener('click', () => this.toggleSound());
      ui['btn-mute'].addEventListener('click', () => this.toggleSound());
      ui['btn-exit'].addEventListener('click', () => this.openPause());
      ui['btn-resume'].addEventListener('click', () => this.closePause());
      ui['btn-quit'].addEventListener('click', () => this.quitToMenu());

      ui['player-name'].addEventListener('input', (e) => {
        const raw = e.target.value;
        const clean = raw.replace(/[<>]/g, '').replace(/\s+/g, ' ').slice(0, 14);
        if (clean.trim()) {
          this.profile.name = clean.trim();
          NP.ProfileStore.save(this.profile);
          this.updateProfileUI();
        }
      });
      ui['player-name'].addEventListener('blur', () => this.syncNameFromInput());
      ui['player-name'].addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.syncNameFromInput();
          this.handleOffline();
        }
      });

      ui['room-code-input'].addEventListener('input', (e) => {
        e.target.value = NP.normalizeRoomCode(e.target.value);
      });
      ui['room-code-input'].addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.handleJoinRoom();
        }
      });

      // Canvas input (desktop mouse aim + touch joystick)
      const canvas = ui['game-canvas'];
      canvas.addEventListener('pointermove', (e) => this.onCanvasPointerMove(e));
      canvas.addEventListener('pointerdown', (e) => this.onCanvasPointerDown(e));
      canvas.addEventListener('pointerup', (e) => this.onCanvasPointerUp(e, false));
      canvas.addEventListener('pointercancel', (e) => this.onCanvasPointerUp(e, true));
      canvas.addEventListener('lostpointercapture', (e) => {
        if (s.input.touchId === e.pointerId) this.cancelTouch();
      });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      window.addEventListener('resize', () => {
        if (!this.renderer) return;
        this.renderer.resize();
      });

      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.state.screen === 'game') {
          e.preventDefault();
          if (this.state.modalOpen) this.closePause();
          else this.openPause();
        }
      });

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          this.lastFrame = performance.now();
          if (this.state.input.touchActive) this.cancelTouch();
        }
      });

      window.addEventListener('blur', () => {
        if (this.state.input.touchActive) this.cancelTouch();
      });
    }

    // -------------------------------------------------------------------------
    // Name, profile, rank badges and skins UI
    // -------------------------------------------------------------------------
    syncNameFromInput() {
      const name = NP.sanitizeName(this.ui['player-name'].value);
      this.ui['player-name'].value = name;
      this.profile.name = name;
      NP.ProfileStore.save(this.profile);
      this.updateProfileUI();
    }

    paintRankBadge(el, rank, extraClass) {
      if (!el) return;
      el.className = 'rank-badge' + (extraClass ? ' ' + extraClass : '') + ' rank-' + rank.id;
      el.textContent = rank.short;
      el.style.setProperty('--rank-color', rank.color);
      el.style.setProperty('--rank-color2', rank.color2);
      el.style.setProperty('--rank-glow', rank.glow);
      el.title = 'Patente ' + rank.name;
      el.setAttribute('aria-label', 'Patente ' + rank.name);
    }

    updateProfileUI() {
      const ui = this.ui;
      const p = this.profile;
      const prog = NP.getRankProgress(p.xp);
      ui['profile-name'].textContent = p.name;
      this.paintRankBadge(ui['profile-rank-badge'], prog.rank);
      ui['profile-rank-name'].textContent = prog.rank.name;
      ui['profile-xp-total'].textContent = NP.formatInt(p.xp) + ' XP';
      ui['profile-xp-fill'].style.width = Math.round(prog.progress * 100) + '%';
      ui['profile-xp-next'].textContent = prog.next
        ? NP.formatInt(prog.need) + ' XP para ' + prog.next.name
        : 'Patente máxima alcançada';
      const track = ui['profile-xp-fill'].parentElement;
      if (track) {
        track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', '100');
        track.setAttribute('aria-valuenow', String(Math.round(prog.progress * 100)));
      }
      ui['stat-best-pct'].textContent = NP.formatPct(p.bestPct);
      ui['stat-kills'].textContent = NP.formatInt(p.totalKills);
      ui['stat-loops'].textContent = NP.formatInt(p.totalCaptures);
      const skin = NP.getSkin(p.skin);
      NP.drawSkinPreview(ui['profile-avatar'], skin, { size: 84 });
      // HUD chip (if a match is active)
      if (this.state.screen === 'game') this.updateHud();
    }

    renderSkins() {
      const grid = this.ui['skin-grid'];
      if (!grid) return;
      const p = this.profile;
      grid.textContent = '';
      let unlockedCount = 0;
      const selected = NP.getSkin(p.skin);

      NP.SKINS.forEach((skin) => {
        const state = NP.getUnlockState(skin, p);
        if (state.unlocked) unlockedCount++;
        const isSelected = skin.id === selected.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'skin-card' + (state.unlocked ? '' : ' locked') + (isSelected ? ' selected' : '');
        card.dataset.skinId = skin.id;
        card.setAttribute('role', 'option');
        card.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        card.setAttribute('aria-label', skin.name + ' — ' + (state.unlocked ? 'desbloqueada' : 'bloqueada: ' + state.label));
        card.title = state.unlocked ? skin.name : skin.name + ' — ' + state.label;

        const wrap = document.createElement('span');
        wrap.className = 'skin-preview';
        const canvas = document.createElement('canvas');
        canvas.width = 112;
        canvas.height = 112;
        wrap.appendChild(canvas);
        if (!state.unlocked) {
          const lock = document.createElement('span');
          lock.className = 'skin-lock';
          lock.textContent = '🔒';
          lock.setAttribute('aria-hidden', 'true');
          wrap.appendChild(lock);
        }
        if (isSelected) {
          const check = document.createElement('span');
          check.className = 'skin-check';
          check.textContent = '✓';
          check.setAttribute('aria-hidden', 'true');
          wrap.appendChild(check);
        }
        const nameEl = document.createElement('span');
        nameEl.className = 'skin-name';
        nameEl.textContent = skin.name;
        const statusEl = document.createElement('span');
        statusEl.className = 'skin-status';
        if (!state.unlocked) {
          statusEl.textContent = state.progress || state.label;
        } else {
          statusEl.textContent = state.label === 'Disponível desde o início' ? 'Disponível' : 'Desbloqueada';
        }
        card.appendChild(wrap);
        card.appendChild(nameEl);
        card.appendChild(statusEl);

        card.addEventListener('mouseenter', () => this.showSkinDetail(skin));
        card.addEventListener('focus', () => this.showSkinDetail(skin));
        card.addEventListener('click', () => this.onSkinClick(skin, card));
        grid.appendChild(card);
        NP.drawSkinPreview(canvas, skin, { size: 56 });
      });

      this.ui['skins-count'].textContent = unlockedCount + '/' + NP.SKINS.length;
      this.showSkinDetail(selected);
    }

    showSkinDetail(skin) {
      const el = this.ui['skin-detail'];
      if (!el) return;
      const state = NP.getUnlockState(skin, this.profile);
      el.textContent = '';
      const name = document.createElement('strong');
      name.textContent = skin.name;
      const rarity = document.createElement('span');
      rarity.className = 'skin-rarity rarity-' + skin.rarity;
      rarity.textContent = skin.rarity;
      const info = document.createElement('span');
      info.className = 'skin-detail-info';
      if (state.unlocked) {
        info.textContent = skin.id === this.profile.skin ? '· selecionada' : '· ' + skin.unlock.label;
      } else {
        info.textContent = '· bloqueada — ' + skin.unlock.label + (state.progress ? ' (' + state.progress + ')' : '');
      }
      el.appendChild(name);
      el.appendChild(document.createTextNode(' '));
      el.appendChild(rarity);
      el.appendChild(document.createTextNode(' '));
      el.appendChild(info);
    }

    onSkinClick(skin, card) {
      const state = NP.getUnlockState(skin, this.profile);
      this.showSkinDetail(skin);
      if (!state.unlocked) {
        this.audio.error();
        if (card) {
          card.classList.remove('shake');
          void card.offsetWidth;
          card.classList.add('shake');
        }
        const extra = state.progress ? ' (' + state.progress + ')' : '';
        this.toast('Skin bloqueada — ' + skin.unlock.label + extra, 'info');
        return;
      }
      if (this.profile.skin === skin.id) {
        this.audio.click();
        return;
      }
      this.audio.click();
      this.profile.skin = skin.id;
      NP.ProfileStore.save(this.profile);
      this.renderSkins();
      this.updateProfileUI();
    }

    applyProgress(gain) {
      const p = this.profile;
      const prevRankIndex = NP.getRankIndex(p.xp);
      const prevUnlocked = new Set(NP.SKINS.filter((s) => NP.isSkinUnlocked(s, p)).map((s) => s.id));

      if (gain.xp) p.xp = Math.max(0, p.xp + gain.xp);
      if (gain.kill) p.totalKills = (p.totalKills || 0) + 1;
      if (gain.capture) {
        p.totalCaptures = (p.totalCaptures || 0) + 1;
        p.totalCells = (p.totalCells || 0) + (Number(gain.cells) || 0);
        p.bestCapture = Math.max(p.bestCapture || 0, Number(gain.cells) || 0);
        p.bestPct = Math.max(p.bestPct || 0, Number(gain.pct) || 0);
      }

      // Daily goals: progress plus a bonus as soon as each one is completed.
      const daily = NP.ensureDaily(p);
      const completedNow = [];
      if (gain.capture) {
        daily.cells += Math.max(0, Math.round(Number(gain.cells) || 0));
        daily.loops += 1;
      }
      if (gain.kill) daily.kills += 1;
      for (let i = 0; i < NP.DAILY_GOALS.length; i++) {
        const goal = NP.DAILY_GOALS[i];
        if (daily[goal.id] >= goal.target && daily.done.indexOf(goal.id) < 0) {
          daily.done.push(goal.id);
          p.xp += goal.xp;
          completedNow.push(goal);
        }
      }
      NP.ProfileStore.save(p);

      const newRankIndex = NP.getRankIndex(p.xp);
      const newlyUnlocked = NP.SKINS.filter((s) => NP.isSkinUnlocked(s, p) && !prevUnlocked.has(s.id));

      this.updateProfileUI();
      this.renderDaily();
      if (newRankIndex !== prevRankIndex || newlyUnlocked.length) this.renderSkins();

      if (newRankIndex > prevRankIndex) {
        const rank = NP.RANKS[newRankIndex];
        this.audio.rankUp();
        this.toast('Nova patente: ' + rank.name + '!', 'rank');
        const me = this.getPlayer(this.state.localId);
        if (me && this.state.screen === 'game') this.renderer.spawnRankUp(me);
      }
      if (newlyUnlocked.length) {
        this.audio.unlockSkin();
        this.toast('Nova skin desbloqueada: ' + newlyUnlocked.map((s) => s.name).join(', '), 'skin');
      }
      if (completedNow.length) {
        this.audio.unlockSkin();
        for (let i = 0; i < completedNow.length; i++) {
          const goal = completedNow[i];
          this.toast('Desafio do dia concluído: ' + goal.label + ' (+' + goal.xp + ' XP)', 'success');
        }
        this.banner('DESAFIO CONCLUÍDO!', 'daily');
      }
    }

    // -------------------------------------------------------------------------
    // Sound
    // -------------------------------------------------------------------------
    updateSoundUI() {
      const on = !!this.profile.sound;
      const toggle = this.ui['sound-toggle'];
      if (toggle) {
        toggle.textContent = on ? '♪ Som ligado' : '♪ Som desligado';
        toggle.classList.toggle('is-off', !on);
        toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      const mute = this.ui['btn-mute'];
      if (mute) {
        mute.textContent = on ? '♪' : '×';
        mute.classList.toggle('is-off', !on);
        mute.setAttribute('aria-label', on ? 'Desligar som' : 'Ligar som');
        mute.title = on ? 'Som ligado' : 'Som desligado';
      }
    }

    toggleSound() {
      this.profile.sound = !this.profile.sound;
      this.audio.setEnabled(this.profile.sound);
      NP.ProfileStore.save(this.profile);
      this.updateSoundUI();
      if (this.profile.sound) this.audio.click();
    }

    // -------------------------------------------------------------------------
    // Toasts, popups, hint, pause
    // -------------------------------------------------------------------------
    toast(message, kind) {
      this.toastQueue.push({ message, kind: kind || 'info' });
      if (this.toastQueue.length > 6) this.toastQueue.shift();
      if (!this.toastBusy) this.nextToast();
    }

    nextToast() {
      if (this.toastBusy || !this.toastQueue.length) return;
      this.toastBusy = true;
      const item = this.toastQueue.shift();
      const container = this.ui['toasts'];
      const el = document.createElement('div');
      el.className = 'toast toast-' + item.kind;
      el.textContent = item.message;
      container.appendChild(el);
      requestAnimationFrame(() => el.classList.add('show'));
      setTimeout(() => {
        el.classList.remove('show');
        setTimeout(() => {
          el.remove();
          this.toastBusy = false;
          this.nextToast();
        }, 260);
      }, 3300);
    }

    banner(text, kind) {
      const el = this.ui['big-banner'];
      if (!el) return;
      el.textContent = text;
      el.className = 'big-banner';
      void el.offsetWidth;
      el.classList.add('show');
      if (kind) el.classList.add('banner-' + kind);
      clearTimeout(this.bannerTimeout);
      this.bannerTimeout = setTimeout(() => el.classList.remove('show'), 1500);
    }

    updateComboUI() {
      const el = this.ui['combo-badge'];
      if (!el) return;
      const s = this.state;
      if (s.combo > 1) {
        const mult = 1 + Math.min(s.combo - 1, 8) * 0.25;
        el.textContent = 'SEQUÊNCIA x' + s.combo + ' · XP x' + (Math.round(mult * 100) / 100).toString().replace('.', ',');
        el.classList.add('show');
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('pop');
      } else {
        el.classList.remove('show');
      }
    }

    renderDaily() {
      const box = this.ui['daily-goals'];
      if (!box) return;
      const d = NP.ensureDaily(this.profile);
      box.textContent = '';
      const head = document.createElement('div');
      head.className = 'daily-head';
      const title = document.createElement('span');
      title.className = 'eyebrow';
      title.textContent = 'DESAFIOS DE HOJE';
      const hint = document.createElement('span');
      hint.className = 'daily-hint';
      const doneCount = NP.DAILY_GOALS.filter((g) => d.done.indexOf(g.id) >= 0).length;
      hint.textContent = doneCount + '/' + NP.DAILY_GOALS.length + ' concluídos';
      head.appendChild(title);
      head.appendChild(hint);
      box.appendChild(head);
      NP.DAILY_GOALS.forEach((goal) => {
        const value = Math.min(d[goal.id] || 0, goal.target);
        const done = d.done.indexOf(goal.id) >= 0;
        const row = document.createElement('div');
        row.className = 'daily-row' + (done ? ' done' : '');
        const top = document.createElement('div');
        top.className = 'daily-row-top';
        const label = document.createElement('span');
        label.className = 'daily-label';
        label.textContent = goal.label;
        const val = document.createElement('span');
        val.className = 'daily-val';
        val.textContent = done ? '✓ +' + goal.xp + ' XP' : value + '/' + goal.target + ' · +' + goal.xp + ' XP';
        top.appendChild(label);
        top.appendChild(val);
        const track = document.createElement('div');
        track.className = 'daily-track';
        const fill = document.createElement('i');
        fill.style.width = Math.round((value / goal.target) * 100) + '%';
        track.appendChild(fill);
        row.appendChild(top);
        row.appendChild(track);
        box.appendChild(row);
      });
    }

    showScreen(name) {
      this.state.screen = name;
      ['screen-menu', 'screen-lobby', 'screen-game'].forEach((id) => {
        const el = this.ui[id];
        if (el) el.classList.toggle('active', id === 'screen-' + name);
      });
      document.body.dataset.screen = name;
    }

    showGameHint() {
      const hint = this.ui['game-hint'];
      const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      hint.textContent = coarse
        ? 'Arraste o dedo para se mover. Saia da sua área, dê a volta e volte para capturar. Cruze o rastro de um oponente para tomar o território dele.'
        : 'Mova o mouse para guiar o rastro. Saia da sua área, dê a volta e volte para capturar. Cruze o rastro de um oponente para tomar o território dele.';
      hint.classList.add('show');
      clearTimeout(this.hintTimeout);
      this.hintTimeout = setTimeout(() => hint.classList.remove('show'), 6500);
    }

    hideHint() {
      clearTimeout(this.hintTimeout);
      this.ui['game-hint'].classList.remove('show');
    }

    addGain(text, kind) {
      const feed = this.ui['gain-feed'];
      const el = document.createElement('div');
      el.className = 'gain-pop gain-' + (kind || 'capture');
      el.textContent = text;
      feed.appendChild(el);
      while (feed.children.length > 3) feed.removeChild(feed.firstChild);
      const timer = setTimeout(() => {
        el.remove();
        this.popupTimers.delete(timer);
      }, 1900);
      this.popupTimers.add(timer);
    }

    addKillFeed(ev, victimName, killer, localId) {
      const feed = this.ui['kill-feed'];
      const item = document.createElement('div');
      item.className = 'kill-item';
      const add = (tag, cls, text) => {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        el.textContent = text;
        item.appendChild(el);
      };

      if (ev.c === 'edge') {
        if (ev.v === localId) {
          item.classList.add('local-loss');
          add('span', null, 'Você bateu na borda da arena');
        } else {
          add('strong', null, victimName);
          add('span', null, ' bateu na borda');
        }
      } else if (ev.c === 'self') {
        if (ev.v === localId) {
          item.classList.add('local-loss');
          add('span', null, 'Você cruzou o próprio rastro');
        } else {
          add('strong', null, victimName);
          add('span', null, ' cruzou o próprio rastro');
        }
      } else if (ev.v === localId) {
        item.classList.add('local-loss');
        if (killer) {
          add('span', null, 'Você perdeu tudo para ');
          add('strong', null, killer.name);
        } else {
          add('span', null, 'Você foi eliminado');
        }
      } else if (ev.k === localId && killer) {
        item.classList.add('local-win');
        if (ev.c === 'trail') {
          add('span', null, 'Você tomou o território de ');
          add('strong', null, victimName);
          add('span', null, '!');
        } else {
          add('span', null, 'Você eliminou ');
          add('strong', null, victimName);
          add('span', null, '!');
        }
      } else if (killer) {
        add('strong', null, killer.name);
        add('span', null, ' tomou o território de ');
        add('strong', null, victimName);
      } else {
        add('strong', null, victimName);
        add('span', null, ' foi eliminado');
      }

      feed.appendChild(item);
      while (feed.children.length > 4) feed.removeChild(feed.firstChild);
      const timer = setTimeout(() => {
        item.remove();
        this.popupTimers.delete(timer);
      }, 4600);
      this.popupTimers.add(timer);
    }

    setDeathReason(ev, killer) {
      let text;
      if (ev.c === 'edge') text = 'Você bateu na borda da arena.';
      else if (ev.c === 'self') text = 'Você cruzou o próprio rastro.';
      else if (ev.c === 'territory') text = killer ? killer.name + ' tomou todo o seu território.' : 'Seu território foi tomado.';
      else text = killer ? killer.name + ' cruzou o seu rastro e tomou o seu território.' : 'Seu rastro foi cortado e seu território foi tomado.';
      this.state.lastDeathReason = text;
      this.ui['death-reason'].textContent = text;
    }

    syncDeathOverlay(me) {
      const overlay = this.ui['death-overlay'];
      const dead = !!(me && !me.alive);
      if (dead) {
        overlay.hidden = false;
        this.ui['death-countdown'].textContent = Math.max(0, me.respawnTimer || 0).toFixed(1).replace('.', ',') + 's';
      } else {
        overlay.hidden = true;
      }
    }

    openPause() {
      const s = this.state;
      if (s.screen !== 'game' || s.modalOpen) return;
      s.modalOpen = true;
      this.audio.click();
      if (s.mode === 'offline') {
        this.ui['pause-eyebrow'].textContent = 'PAUSA';
        this.ui['pause-title'].textContent = 'Partida pausada';
        this.ui['pause-text'].textContent = 'Respire fundo. O jogo continua quando você voltar.';
      } else {
        this.ui['pause-eyebrow'].textContent = 'MENU';
        this.ui['pause-title'].textContent = 'Partida em andamento';
        this.ui['pause-text'].textContent = 'No multiplayer a partida não para. Volte rápido para não perder território!';
      }
      this.ui['btn-resume'].textContent = 'Continuar';
      this.ui['modal-pause'].hidden = false;
      this.cancelTouch();
    }

    closePause() {
      if (!this.state.modalOpen) return;
      this.state.modalOpen = false;
      this.ui['modal-pause'].hidden = true;
      this.audio.click();
    }

    quitToMenu() {
      this.ui['modal-pause'].hidden = true;
      this.state.modalOpen = false;
      this.audio.click();
      this.leaveCurrentSession();
      this.showScreen('menu');
      this.updateProfileUI();
      this.renderSkins();
    }

    // -------------------------------------------------------------------------
    // Multiplayer lobby
    // -------------------------------------------------------------------------
    makeNet() {
      return new NP.Net({
        onLobby: (players, hostId) => this.handleLobby(players, hostId),
        onStart: (players, playerId) => this.handleGuestStart(players, playerId),
        onState: (msg) => this.handleGuestState(msg),
        onClosed: (reason, message) => this.handleNetClosed(reason, message),
        onGuestInput: (id, angle) => this.handleGuestInput(id, angle),
        onGuestLeft: (id) => this.handleGuestLeft(id),
      });
    }

    setLoading(btn, loading, label) {
      if (!btn) return;
      if (loading) {
        if (!btn.dataset.label) btn.dataset.label = btn.textContent;
        btn.textContent = label || 'Aguarde...';
        btn.disabled = true;
        btn.classList.add('is-loading');
      } else {
        btn.textContent = btn.dataset.label || btn.textContent;
        btn.disabled = false;
        btn.classList.remove('is-loading');
      }
    }

    cancelPendingMenuActions() {
      this.state.menuToken++;
      this.state.creating = false;
      this.state.joining = false;
      this.setLoading(this.ui['btn-create-room'], false);
      this.setLoading(this.ui['btn-join-room'], false);
    }

    handleOffline() {
      const s = this.state;
      this.syncNameFromInput();
      this.audio.click();
      this.cancelPendingMenuActions();
      if (s.net) {
        s.net.leave();
        s.net = null;
      }
      const botSkins = shuffle(NP.BOT_SKIN_IDS.filter((id) => id !== this.profile.skin));
      const rng = NP.mulberry32((Date.now() ^ 0x51f15e) >>> 0);
      const setup = [{
        id: 1,
        name: this.profile.name,
        skinId: this.profile.skin,
        rankIndex: NP.getRankIndex(this.profile.xp),
        isBot: false,
        isLocal: true,
      }];
      NP.BOT_NAMES.forEach((name, idx) => {
        setup.push({
          id: idx + 2,
          name,
          skinId: botSkins[idx % botSkins.length],
          rankIndex: Math.floor(rng() * 4),
          isBot: true,
          isLocal: false,
        });
      });
      this.startLocalSim('offline', setup, 'OFFLINE · 8 BOTS');
    }

    async handleCreateRoom() {
      const s = this.state;
      if (s.creating || s.joining) return;
      this.syncNameFromInput();
      this.audio.click();
      const token = ++s.menuToken;
      s.creating = true;
      this.setLoading(this.ui['btn-create-room'], true, 'Criando sala...');
      const net = this.makeNet();
      try {
        const res = await net.createRoom(this.profile);
        if (s.menuToken !== token) {
          net.leave();
          return;
        }
        s.net = net;
        this.openLobby(res.code, 'host', res.players);
      } catch (err) {
        console.warn('[app] create room failed', err);
        net.leave();
        if (s.menuToken === token) {
          this.audio.error();
          this.toast(NP.netErrorMessage(err), 'error');
        }
      } finally {
        if (s.menuToken === token) {
          s.creating = false;
          this.setLoading(this.ui['btn-create-room'], false);
        }
      }
    }

    async handleJoinRoom() {
      const s = this.state;
      if (s.joining || s.creating) return;
      this.syncNameFromInput();
      const input = this.ui['room-code-input'];
      const code = NP.normalizeRoomCode(input.value);
      input.value = code;
      if (code.length !== 4) {
        this.audio.error();
        this.toast('Digite um código de 4 letras ou números.', 'error');
        input.focus();
        return;
      }
      this.audio.click();
      const token = ++s.menuToken;
      s.joining = true;
      this.setLoading(this.ui['btn-join-room'], true, 'Entrando...');
      const net = this.makeNet();
      try {
        const res = await net.joinRoom(code, this.profile);
        if (s.menuToken !== token) {
          net.leave();
          return;
        }
        s.net = net;
        this.openLobby(res.code, 'guest', res.players);
      } catch (err) {
        console.warn('[app] join room failed', err);
        net.leave();
        if (s.menuToken === token) {
          this.audio.error();
          this.toast(NP.netErrorMessage(err), 'error');
        }
      } finally {
        if (s.menuToken === token) {
          s.joining = false;
          this.setLoading(this.ui['btn-join-room'], false);
        }
      }
    }

    openLobby(code, role, players) {
      this.state.lobby = { code, role, players: (players || []).slice() };
      this.updateLobbyUI();
      this.showScreen('lobby');
    }

    handleLobby(players) {
      this.state.lobby.players = (players || []).slice();
      if (this.state.screen === 'lobby') this.updateLobbyUI();
    }

    updateLobbyUI() {
      const l = this.state.lobby;
      const ui = this.ui;
      const isHost = l.role === 'host';
      ui['lobby-code'].textContent = l.code || '----';
      ui['lobby-role'].textContent = isHost ? 'ANFITRIÃO' : 'CONVIDADO';
      ui['lobby-role'].classList.toggle('guest', !isHost);
      ui['lobby-count'].textContent = l.players.length + '/' + NP.ROOM_SIZE;
      ui['btn-start-match'].hidden = !isHost;
      ui['lobby-waiting'].hidden = isHost;
      if (isHost) {
        const guests = Math.max(0, l.players.length - 1);
        ui['lobby-status-text'].textContent = guests === 0
          ? 'Aguardando jogadores...'
          : guests + (guests === 1 ? ' jogador conectado' : ' jogadores conectados');
      } else {
        ui['lobby-status-text'].textContent = 'Conectado à sala';
      }

      const list = ui['lobby-players'];
      list.textContent = '';
      l.players.forEach((pl) => {
        const li = document.createElement('li');
        li.className = 'lobby-player' + (pl.isHost ? ' is-host' : '');
        const canvasWrap = document.createElement('div');
        canvasWrap.className = 'lobby-avatar';
        const canvas = document.createElement('canvas');
        canvas.width = 76;
        canvas.height = 76;
        canvasWrap.appendChild(canvas);
        const info = document.createElement('div');
        info.className = 'lobby-player-info';
        const nameRow = document.createElement('div');
        nameRow.className = 'lobby-name-row';
        const name = document.createElement('strong');
        name.textContent = pl.name;
        nameRow.appendChild(name);
        const rank = NP.RANKS[NP.clamp(pl.rankIndex || 0, 0, NP.RANKS.length - 1)];
        const badge = document.createElement('span');
        this.paintRankBadge(badge, rank, 'mini');
        nameRow.appendChild(badge);
        if (pl.isHost) {
          const tag = document.createElement('span');
          tag.className = 'lobby-tag';
          tag.textContent = 'ANFITRIÃO';
          nameRow.appendChild(tag);
        }
        const sub = document.createElement('span');
        sub.className = 'lobby-player-sub';
        sub.textContent = 'Patente ' + rank.name;
        info.appendChild(nameRow);
        info.appendChild(sub);
        li.appendChild(canvasWrap);
        li.appendChild(info);
        list.appendChild(li);
        NP.drawSkinPreview(canvas, NP.getSkin(pl.skinId), { size: 38 });
      });
    }

    async copyRoomCode() {
      this.audio.click();
      const code = this.state.lobby.code;
      if (!code) return;
      let ok = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(code);
          ok = true;
        }
      } catch (err) { /* fall through to legacy copy */ }
      if (!ok) {
        try {
          const ta = document.createElement('textarea');
          ta.value = code;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          ok = document.execCommand('copy');
          ta.remove();
        } catch (err) { ok = false; }
      }
      this.toast(ok ? 'Código copiado: ' + code : 'Copie o código: ' + code, ok ? 'success' : 'info');
    }

    leaveLobby() {
      const s = this.state;
      this.audio.click();
      s.menuToken++;
      if (s.net) {
        s.net.leave();
        s.net = null;
      }
      s.lobby = { code: '', role: 'host', players: [] };
      this.showScreen('menu');
      this.updateProfileUI();
      this.renderSkins();
    }

    handleStartMatch() {
      const s = this.state;
      if (s.lobby.role !== 'host' || !s.net || s.net.started) return;
      this.audio.click();
      const players = s.net.lobbyList();
      const setup = players.map((pl) => ({
        id: pl.id,
        name: pl.name,
        skinId: pl.skinId,
        rankIndex: pl.rankIndex,
        isBot: false,
        isLocal: !!pl.isHost,
      }));
      this.startLocalSim('host', setup, 'MULTIPLAYER · SALA ' + s.lobby.code);
      s.net.startMatch();
    }

    handleNetClosed(reason, message) {
      if (this.state.screen === 'menu') return;
      this.audio.error();
      this.toast(message || 'A sala foi encerrada.', 'error');
      this.leaveCurrentSession();
      this.showScreen('menu');
      this.updateProfileUI();
      this.renderSkins();
    }

    handleGuestInput(id, angle) {
      const w = this.state.world;
      if (!w) return;
      const p = w.byId.get(id);
      if (p) {
        p.targetAngle = angle;
        p.hasInput = true;
      }
    }

    handleGuestLeft(id) {
      const w = this.state.world;
      if (!w) return;
      w.removePlayer(id);
      this.state.displayPlayers = w.players;
      this.state.onlineMeta.delete(id);
      this.state.gridVersion++;
      this.updateHud();
    }

    // -------------------------------------------------------------------------
    // Match setup / teardown
    // -------------------------------------------------------------------------
    clearTransientUI() {
      this.popupTimers.forEach((t) => clearTimeout(t));
      this.popupTimers.clear();
      this.ui['kill-feed'].textContent = '';
      this.ui['gain-feed'].textContent = '';
      this.ui['toasts'].textContent = '';
      this.toastQueue = [];
      this.toastBusy = false;
      this.ui['death-overlay'].hidden = true;
      this.ui['game-hint'].classList.remove('show');
      clearTimeout(this.hintTimeout);
      this.state.combo = 0;
      this.state.comboTimer = 0;
      this.state.wasLeader = false;
      this.updateComboUI();
      clearTimeout(this.bannerTimeout);
      if (this.ui['big-banner']) this.ui['big-banner'].classList.remove('show');
      this.state.lastDeathReason = 'Cuidado com os rastros.';
      this.ui['death-reason'].textContent = this.state.lastDeathReason;
    }

    resetInputForMatch() {
      const inp = this.state.input;
      inp.mouseSeen = false;
      inp.armX = null;
      inp.armY = null;
      inp.touchActive = false;
      inp.touchId = null;
      inp.touchAngle = null;
      inp.pointerX = this.renderer ? this.renderer.w / 2 : window.innerWidth / 2;
      inp.pointerY = this.renderer ? this.renderer.h * 0.3 : window.innerHeight * 0.3;
      this.state.localInputAngle = null;
      this.state.lastSentInputAngle = null;
      this.state.inputSendAcc = 0;
      this.ui['joystick'].classList.remove('active');
      this.ui['joystick-knob'].style.transform = 'translate(0px, 0px)';
    }

    enterGameScreen(modeLabel) {
      this.ui['mode-pill'].textContent = modeLabel;
      this.ui['modal-pause'].hidden = true;
      this.state.modalOpen = false;
      this.clearTransientUI();
      this.resetInputForMatch();
      this.showScreen('game');
      this.renderer.resize();
      this.showGameHint();
    }

    startLocalSim(mode, setup, modeLabel) {
      const s = this.state;
      s.mode = mode;
      s.localId = 1;
      s.world = new NP.World(setup, { onEvent: (ev) => this.onWorldEvent(ev) });
      s.displayPlayers = s.world.players;
      s.grid = s.world.owner;
      s.gridVersion = 1;
      s.accumulator = 0;
      s.snapshotAccumulator = 0;
      s.hudTimer = 0;
      s.tick = 0;
      s.firstSnapshot = true;
      s.lastSentGrid = mode === 'host' ? new Uint16Array(NP.TOTAL) : null;
      s.clientTime = 0;
      s.onlineMeta = new Map();
      s.clientPlayersById = new Map();
      this.profile.matches = (this.profile.matches || 0) + 1;
      NP.ProfileStore.save(this.profile);
      this.renderer.resetForMatch(1);
      this.enterGameScreen(modeLabel);
      this.audio.start();
      this.updateHud();
    }

    leaveCurrentSession() {
      const s = this.state;
      s.menuToken++;
      if (s.net) {
        s.net.leave();
        s.net = null;
      }
      s.mode = null;
      s.world = null;
      s.grid = null;
      s.gridVersion = 0;
      s.displayPlayers = [];
      s.localId = 1;
      s.accumulator = 0;
      s.snapshotAccumulator = 0;
      s.onlineMeta = new Map();
      s.clientPlayersById = new Map();
      s.modalOpen = false;
      s.localInputAngle = null;
      s.lastSentInputAngle = null;
      this.ui['modal-pause'].hidden = true;
      this.ui['death-overlay'].hidden = true;
      this.cancelTouch();
      this.hideHint();
      this.renderer.particles.length = 0;
      NP.ProfileStore.save(this.profile);
    }

    // -------------------------------------------------------------------------
    // Pointer / touch input
    // -------------------------------------------------------------------------
    cancelTouch() {
      const inp = this.state.input;
      const canvas = this.ui['game-canvas'];
      if (inp.touchId !== null && canvas && canvas.hasPointerCapture) {
        try {
          if (canvas.hasPointerCapture(inp.touchId)) canvas.releasePointerCapture(inp.touchId);
        } catch (err) { /* ignore */ }
      }
      inp.touchActive = false;
      inp.touchId = null;
      inp.touchAngle = null;
      this.ui['joystick'].classList.remove('active');
      this.ui['joystick-knob'].style.transform = 'translate(0px, 0px)';
    }

    onCanvasPointerDown(e) {
      const s = this.state;
      if (s.screen !== 'game' || s.modalOpen) return;
      const inp = s.input;
      if (e.pointerType === 'mouse') {
        inp.pointerX = e.clientX;
        inp.pointerY = e.clientY;
        inp.mouseSeen = true;
        inp.armX = null;
        inp.armY = null;
        this.hideHint();
        return;
      }
      e.preventDefault();
      if (inp.touchId !== null) return;
      inp.touchId = e.pointerId;
      inp.touchActive = true;
      inp.touchAngle = null;
      inp.mouseSeen = false;
      inp.joyBaseX = e.clientX;
      inp.joyBaseY = e.clientY;
      try { this.ui['game-canvas'].setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      const joystick = this.ui['joystick'];
      joystick.classList.add('active');
      this.ui['joystick-base'].style.left = e.clientX + 'px';
      this.ui['joystick-base'].style.top = e.clientY + 'px';
      this.ui['joystick-knob'].style.transform = 'translate(0px, 0px)';
      this.hideHint();
    }

    onCanvasPointerMove(e) {
      const s = this.state;
      if (s.screen !== 'game') return;
      const inp = s.input;
      if (e.pointerType === 'mouse') {
        // Moving the menu button under the cursor can fire a synthetic pointermove
        // when the game screen opens. Require a real mouse movement before steering.
        if (!inp.mouseSeen) {
          if (inp.armX === null) {
            inp.armX = e.clientX;
            inp.armY = e.clientY;
            return;
          }
          if (Math.abs(e.clientX - inp.armX) + Math.abs(e.clientY - inp.armY) < 6) return;
        }
        inp.pointerX = e.clientX;
        inp.pointerY = e.clientY;
        inp.mouseSeen = true;
        if (!inp.touchActive) this.hideHint();
        return;
      }
      if (!inp.touchActive || e.pointerId !== inp.touchId) return;
      e.preventDefault();
      const dx = e.clientX - inp.joyBaseX;
      const dy = e.clientY - inp.joyBaseY;
      const len = Math.hypot(dx, dy);
      if (len > 5) inp.touchAngle = Math.atan2(dy, dx);
      const k = len > inp.joyMax ? inp.joyMax / len : 1;
      this.ui['joystick-knob'].style.transform = 'translate(' + Math.round(dx * k) + 'px, ' + Math.round(dy * k) + 'px)';
    }

    onCanvasPointerUp(e, cancelled) {
      const inp = this.state.input;
      if (inp.touchId !== null && e.pointerId === inp.touchId) {
        this.cancelTouch();
      }
    }

    getInputAngle(p) {
      const inp = this.state.input;
      if (inp.touchActive && inp.touchAngle != null) return inp.touchAngle;
      if (inp.mouseSeen && this.renderer) {
        const cam = this.renderer.cam;
        const zoom = this.renderer.zoom;
        const sx = (p.x - cam.x) * zoom + this.renderer.w / 2;
        const sy = (p.y - cam.y) * zoom + this.renderer.h / 2;
        const dx = inp.pointerX - sx;
        const dy = inp.pointerY - sy;
        if (dx * dx + dy * dy > 25) return Math.atan2(dy, dx);
      }
      return null;
    }

    // -------------------------------------------------------------------------
    // Main loop
    // -------------------------------------------------------------------------
    loop(now) {
      this.raf = requestAnimationFrame(this.loopBound);
      const s = this.state;
      let rawDt = (now - this.lastFrame) / 1000;
      this.lastFrame = now;
      if (!Number.isFinite(rawDt) || rawDt <= 0) rawDt = 1 / 60;
      const dt = Math.min(0.1, rawDt);
      if (s.screen !== 'game' || !this.renderer) return;

      // Adaptive quality: if the device cannot sustain a fluid frame rate,
      // drop the most expensive cosmetic passes (gradients / glow blurs).
      this.fpsEma += (1 / Math.max(rawDt, 0.001) - this.fpsEma) * 0.06;
      this.fxClock += dt;
      if (this.fxClock > 2.2) {
        if (!this.renderer.lowFx && this.fpsEma < 38) {
          this.renderer.lowFx = true;
          this.fxClock = 0;
        } else if (this.renderer.lowFx && this.fpsEma > 54) {
          this.renderer.lowFx = false;
          this.fxClock = 0;
        }
      }

      if (s.comboTimer > 0) {
        s.comboTimer -= dt;
        if (s.comboTimer <= 0 && s.combo > 0) {
          s.combo = 0;
          this.updateComboUI();
        }
      }

      if ((s.mode === 'offline' || s.mode === 'host') && s.world) {
        const offlinePaused = s.mode === 'offline' && s.modalOpen;
        if (!offlinePaused) {
          s.accumulator += dt;
          let steps = 0;
          while (s.accumulator >= FIXED_STEP && steps < 6) {
            if (!s.modalOpen) this.applyLocalInputToWorld();
            s.world.step(FIXED_STEP);
            s.accumulator -= FIXED_STEP;
            steps++;
          }
          if (steps >= 6) s.accumulator = 0;
          if (s.mode === 'host') {
            s.snapshotAccumulator += dt;
            if (s.snapshotAccumulator >= SNAP_INTERVAL) {
              s.snapshotAccumulator = s.snapshotAccumulator % SNAP_INTERVAL;
              this.sendHostSnapshot();
            }
          }
        }
        s.clientTime = s.world.time;
        this.renderer.render({
          grid: s.grid,
          gridVersion: s.gridVersion,
          players: s.displayPlayers,
          localId: s.localId,
          time: s.clientTime,
          dt,
          paused: offlinePaused,
          map: s.world ? s.world.map : 'circle',
        });
      } else if (s.mode === 'guest') {
        s.clientTime += dt;
        this.updateGuestFrame(dt);
        this.renderer.render({
          grid: s.grid,
          gridVersion: s.gridVersion,
          players: s.displayPlayers,
          localId: s.localId,
          time: s.clientTime,
          dt,
          paused: false,
          map: 'circle',
        });
      } else {
        return;
      }

      s.hudTimer += dt;
      if (s.hudTimer >= 0.12) {
        s.hudTimer = 0;
        this.updateHud();
      }
    }

    applyLocalInputToWorld() {
      const s = this.state;
      const w = s.world;
      if (!w) return;
      const me = w.byId.get(s.localId);
      if (!me) return;
      const a = this.getInputAngle(me);
      if (a !== null) {
        me.targetAngle = a;
        me.hasInput = true;
      }
    }

    // -------------------------------------------------------------------------
    // Events from the authoritative simulation
    // -------------------------------------------------------------------------
    onWorldEvent(ev) {
      const s = this.state;
      s.gridVersion++;
      if (s.mode === 'offline' && s.world) {
        // Offline has no peers: events do not need to stay queued.
        s.world.events.length = 0;
      }
      this.handleGameEvent(ev);
    }

    getPlayer(id) {
      const players = this.state.displayPlayers || [];
      for (let i = 0; i < players.length; i++) {
        if (players[i].id === id) return players[i];
      }
      return null;
    }

    handleGameEvent(ev) {
      if (!ev || !ev.t) return;
      const s = this.state;
      const ui = this.ui;
      const localId = s.localId;

      if (ev.t === 'capture') {
        if (ev.id === localId) {
          const p = this.getPlayer(localId);
          const cells = Math.max(0, Number(ev.cells) || 0);
          if (p) this.renderer.spawnCapture(p, cells);
          this.audio.capture(cells);
          s.combo = s.comboTimer > 0 ? s.combo + 1 : 1;
          s.comboTimer = 9;
          const mult = 1 + Math.min(s.combo - 1, 8) * 0.25;
          const xp = Math.max(5, Math.round(cells * NP.XP_PER_CELL * mult));
          this.applyProgress({ xp, capture: true, cells: cells, pct: ev.pct });
          const multTxt = mult > 1 ? ' (x' + (Math.round(mult * 100) / 100).toString().replace('.', ',') + ')' : '';
          this.addGain('+' + xp + ' XP · ' + (ev.takeover ? cells + ' células tomadas' : cells + ' células') + multTxt, ev.takeover ? 'takeover' : 'capture');
          this.updateComboUI();
          if (ev.takeover) {
            this.banner('TERRITÓRIO TOMADO!', 'takeover');
            this.renderer.shakeScreen(10, 0.35);
          } else if (s.combo === 3 || s.combo === 5 || s.combo === 8) {
            this.banner('SEQUÊNCIA x' + s.combo + '!', 'combo');
          }
          this.hideHint();
        }
        return;
      }

      if (ev.t === 'kill') {
        const victim = this.getPlayer(ev.v);
        const killer = ev.k && ev.k !== ev.v ? this.getPlayer(ev.k) : null;
        const victimName = victim ? victim.name : (ev.v === localId ? this.profile.name : 'Jogador');
        this.renderer.spawnElimination(ev.x, ev.y, victim ? victim.skinId : 'neon-cyan');
        this.addKillFeed(ev, victimName, killer, localId);

        if (ev.v === localId) {
          this.audio.death();
          this.profile.deaths = (this.profile.deaths || 0) + 1;
          NP.ProfileStore.save(this.profile);
          this.setDeathReason(ev, killer);
          ui['death-overlay'].hidden = false;
        } else if (ev.k === localId && killer) {
          this.audio.kill();
          this.applyProgress({ xp: NP.XP_PER_KILL, kill: true });
          this.addGain('+' + NP.XP_PER_KILL + ' XP · eliminação', 'kill');
          if (ev.c !== 'trail') this.banner('ELIMINADO!', 'kill');
          this.renderer.shakeScreen(12, 0.4);
        } else {
          const me = this.getPlayer(localId);
          if (me && NP.dist2(me.x, me.y, ev.x, ev.y) < 480 * 480) this.audio.kill();
        }
        return;
      }

      if (ev.t === 'respawn') {
        if (ev.id === localId) {
          ui['death-overlay'].hidden = true;
          // A respawned player waits for fresh input instead of running on an old direction.
          s.localInputAngle = null;
          s.lastSentInputAngle = null;
          s.inputSendAcc = 0;
          this.renderer.snapCamera();
          this.audio.respawn();
          const p = this.getPlayer(localId);
          if (p) this.renderer.spawnRespawn(p);
        }
      }
    }

    // -------------------------------------------------------------------------
    // Online host: snapshots
    // -------------------------------------------------------------------------
    compactPoly(poly, maxPts) {
      const max = maxPts || 90;
      if (!poly || !poly.length) return [];
      if (poly.length <= max) return poly.map((pt) => ({ x: r1(pt.x), y: r1(pt.y) }));
      const out = [];
      const step = (poly.length - 1) / (max - 1);
      for (let k = 0; k < max; k++) {
        const pt = poly[Math.round(k * step)];
        out.push({ x: r1(pt.x), y: r1(pt.y) });
      }
      return out;
    }

    sendHostSnapshot() {
      const s = this.state;
      const w = s.world;
      const net = s.net;
      if (!w) return;
      const events = w.takeEvents();
      if (!net || net.role !== 'host' || net.guestCount() === 0) return;

      const owner = w.owner;
      const prev = s.lastSentGrid;
      let changed = 0;
      for (let i = 0; i < NP.TOTAL; i++) {
        if (owner[i] !== prev[i]) changed++;
      }

      const msg = {
        type: 'state',
        t: ++s.tick,
        ps: w.players.map((p) => ({
          i: p.id,
          x: r1(p.x),
          y: r1(p.y),
          a: r3(p.angle),
          l: p.alive ? 1 : 0,
          s: r2(p.shield),
          k: p.kills,
          c: p.cells,
          p: r2(p.pct),
          r: r2(Math.max(0, p.respawnTimer)),
          q: p.poly.length ? this.compactPoly(p.poly) : [],
        })),
      };

      if (s.firstSnapshot || changed > 2000) {
        msg.full = 1;
        msg.grid = NP.encodeGridRLE(owner);
        prev.set(owner);
      } else if (changed > 0) {
        const diff = [];
        for (let i = 0; i < NP.TOTAL; i++) {
          if (owner[i] !== prev[i]) {
            diff.push(i, owner[i]);
          }
        }
        msg.diff = diff;
        prev.set(owner);
      }
      s.firstSnapshot = false;
      if (events.length) msg.ev = events;
      net.broadcast(msg);
    }

    // -------------------------------------------------------------------------
    // Online guest: start, snapshots, local prediction
    // -------------------------------------------------------------------------
    handleGuestStart(players, playerId) {
      const s = this.state;
      s.mode = 'guest';
      s.localId = playerId;
      s.world = null;
      s.grid = new Uint16Array(NP.TOTAL);
      s.gridVersion = 0;
      s.displayPlayers = [];
      s.clientPlayersById = new Map();
      s.onlineMeta = new Map();
      (players || []).forEach((pl) => {
        s.onlineMeta.set(pl.id, {
          id: pl.id,
          name: NP.sanitizeName(pl.name),
          skinId: NP.getSkin(pl.skinId).id,
          rankIndex: NP.clamp(Math.floor(Number(pl.rankIndex) || 0), 0, NP.RANKS.length - 1),
          isHost: !!pl.isHost,
        });
      });
      s.accumulator = 0;
      s.snapshotAccumulator = 0;
      s.hudTimer = 0;
      s.tick = 0;
      s.clientTime = 0;
      s.lastSentGrid = null;
      this.profile.matches = (this.profile.matches || 0) + 1;
      NP.ProfileStore.save(this.profile);
      this.renderer.resetForMatch(playerId);
      this.enterGameScreen('MULTIPLAYER · SALA ' + (s.lobby.code || '----'));
      this.audio.start();
      this.updateHud();
    }

    handleGuestState(msg) {
      const s = this.state;
      if (s.mode !== 'guest' || !msg) return;
      let changed = false;
      if (msg.full && typeof msg.grid === 'string') {
        NP.decodeGridRLE(msg.grid, s.grid);
        changed = true;
      }
      if (Array.isArray(msg.diff) && msg.diff.length) {
        const diff = msg.diff;
        for (let i = 0; i + 1 < diff.length; i += 2) s.grid[diff[i]] = diff[i + 1];
        changed = true;
      }
      if (changed) s.gridVersion++;

      const seen = new Set();
      const list = Array.isArray(msg.ps) ? msg.ps : [];
      for (let i = 0; i < list.length; i++) {
        const sp = list[i];
        const meta = s.onlineMeta.get(sp.i);
        if (!meta) continue;
        seen.add(sp.i);
        let p = s.clientPlayersById.get(sp.i);
        if (!p) {
          p = {
            id: sp.i,
            name: meta.name,
            skinId: meta.skinId,
            rankIndex: meta.rankIndex,
            isBot: false,
            isLocal: sp.i === s.localId,
            x: sp.x,
            y: sp.y,
            angle: sp.a,
            tx: sp.x,
            ty: sp.y,
            ta: sp.a,
            alive: !!sp.l,
            shield: 0,
            trailCells: null,
            trailing: false,
            poly: [],
            kills: 0,
            cells: 0,
            pct: 0,
            respawnTimer: 0,
          };
          s.clientPlayersById.set(sp.i, p);
          s.displayPlayers.push(p);
        }

        const wasAlive = p.alive;
        p.tx = sp.x;
        p.ty = sp.y;
        p.ta = sp.a;
        if ((!wasAlive && sp.l) || !sp.l) {
          p.x = sp.x;
          p.y = sp.y;
          p.angle = sp.a;
        }
        p.alive = !!sp.l;
        p.shield = Number(sp.s) || 0;
        p.kills = Number(sp.k) || 0;
        p.cells = Number(sp.c) || 0;
        p.pct = Number(sp.p) || 0;
        p.respawnTimer = Number(sp.r) || 0;
        p.poly = Array.isArray(sp.q) ? sp.q : [];
        p.trailing = p.poly.length > 0;
      }

      for (let i = s.displayPlayers.length - 1; i >= 0; i--) {
        const p = s.displayPlayers[i];
        if (!seen.has(p.id)) {
          s.displayPlayers.splice(i, 1);
          s.clientPlayersById.delete(p.id);
        }
      }

      if (Array.isArray(msg.ev)) {
        for (let i = 0; i < msg.ev.length; i++) this.handleGameEvent(msg.ev[i]);
        this.updateHud();
      }
    }

    updateGuestFrame(dt) {
      const s = this.state;
      const players = s.displayPlayers || [];
      const me = this.getPlayer(s.localId);

      if (me && me.alive) {
        let desired = null;
        if (!s.modalOpen) desired = this.getInputAngle(me);
        if (desired !== null) s.localInputAngle = desired;
        if (s.localInputAngle !== null) {
          me.angle = NP.turnToward(me.angle, s.localInputAngle, NP.TURN_RATE * dt);
          me.x += Math.cos(me.angle) * NP.PLAYER_SPEED * dt;
          me.y += Math.sin(me.angle) * NP.PLAYER_SPEED * dt;
          me.x = NP.clamp(me.x, 5, NP.WORLD - 5);
          me.y = NP.clamp(me.y, 5, NP.WORLD - 5);
          const dx = me.tx - me.x;
          const dy = me.ty - me.y;
          if (dx * dx + dy * dy > 70 * 70) {
            me.x = me.tx;
            me.y = me.ty;
          } else {
            const k = Math.min(1, dt * 3.5);
            me.x += dx * k;
            me.y += dy * k;
          }
        } else {
          // Waiting for the first input: the host is authoritative and keeps us in sync.
          const kIdle = 1 - Math.exp(-dt * 16);
          me.x += (me.tx - me.x) * kIdle;
          me.y += (me.ty - me.y) * kIdle;
          me.angle += NP.angleDiff(me.angle, me.ta) * kIdle;
        }
      }

      const k = 1 - Math.exp(-dt * 16);
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (me && p.id === me.id) continue;
        if (!p.alive) continue;
        p.x += (p.tx - p.x) * k;
        p.y += (p.ty - p.y) * k;
        p.angle += NP.angleDiff(p.angle, p.ta) * k;
      }

      if (me && me.alive && s.localInputAngle !== null) {
        s.inputSendAcc += dt;
        const diff = s.lastSentInputAngle === null ? Math.PI : Math.abs(NP.angleDiff(s.lastSentInputAngle, s.localInputAngle));
        if (s.inputSendAcc >= 0.045 || diff > 0.45) {
          s.inputSendAcc = 0;
          s.lastSentInputAngle = s.localInputAngle;
          if (s.net) s.net.sendInput(s.localInputAngle);
        }
      }
    }

    // -------------------------------------------------------------------------
    // HUD
    // -------------------------------------------------------------------------
    updateHud() {
      const s = this.state;
      const ui = this.ui;
      const players = s.displayPlayers || [];
      const localId = s.localId;
      const prog = NP.getRankProgress(this.profile.xp);
      const currentRankIdx = prog.index;

      this.paintRankBadge(ui['hud-rank-badge'], prog.rank, 'big');
      ui['hud-name'].textContent = this.profile.name;
      ui['hud-rank-name'].textContent = prog.rank.name;
      ui['hud-xp-fill'].style.width = Math.round(prog.progress * 100) + '%';
      const me = this.getPlayer(localId);
      ui['hud-pct'].textContent = NP.formatPct(me ? me.pct : 0) + ' do mapa';
      const kills = me ? (me.kills || 0) : 0;
      ui['hud-kills'].textContent = kills + (kills === 1 ? ' eliminação' : ' eliminações');

      const sorted = players
        .slice()
        .sort((a, b) => (b.pct - a.pct) || (b.cells - a.cells) || (a.id - b.id))
        .slice(0, 5);
      const list = ui['leaderboard-list'];
      list.textContent = '';
      if (!sorted.length) {
        const li = document.createElement('li');
        li.className = 'lb-empty';
        li.textContent = 'Aguardando jogadores...';
        list.appendChild(li);
      } else {
        sorted.forEach((p, idx) => {
          const skin = NP.getSkin(p.skinId);
          const isLocal = p.id === localId;
          const rankIdx = isLocal ? currentRankIdx : NP.clamp(p.rankIndex || 0, 0, NP.RANKS.length - 1);
          const rank = NP.RANKS[rankIdx];
          const li = document.createElement('li');
          li.className = 'lb-row' + (isLocal ? ' is-local' : '');

          const pos = document.createElement('span');
          pos.className = 'lb-pos';
          pos.textContent = String(idx + 1);
          const dot = document.createElement('span');
          dot.className = 'lb-dot';
          dot.style.background = skin.base;
          dot.style.boxShadow = '0 0 9px ' + (skin.glow || skin.base);
          const badge = document.createElement('span');
          this.paintRankBadge(badge, rank, 'mini');
          const name = document.createElement('span');
          name.className = 'lb-name';
          name.textContent = p.name;
          const pct = document.createElement('span');
          pct.className = 'lb-pct';
          pct.textContent = NP.formatPct(p.pct);

          li.appendChild(pos);
          li.appendChild(dot);
          li.appendChild(badge);
          li.appendChild(name);
          li.appendChild(pct);
          list.appendChild(li);
        });
      }

      let top = null;
      for (let i = 0; i < players.length; i++) {
        const q = players[i];
        if (!q.alive) continue;
        if (!top || q.cells > top.cells) top = q;
      }
      const isLeader = !!(top && top.id === localId && top.cells > 0 && me && me.alive);
      if (isLeader && !this.state.wasLeader) {
        this.banner('VOCÊ É O LÍDER!', 'leader');
        this.audio.rankUp();
      }
      this.state.wasLeader = isLeader;

      this.syncDeathOverlay(me);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    const app = new App();
    window.__neonPaper = app;
    app.init();
  });
})();
