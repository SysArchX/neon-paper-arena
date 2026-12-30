(function () {
  'use strict';

  const NP = window.NP;

  // PeerJS comes from a CDN so the multiplayer stays free and server-less.
  // It loads in the background and never blocks the offline game from starting.
  NP._peerPromise = null;
  NP.loadPeer = function () {
    if (Net.available()) return Promise.resolve(true);
    if (NP._peerPromise) return NP._peerPromise;
    const sources = [
      'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
      'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
    ];
    NP._peerPromise = new Promise((resolve) => {
      let index = 0;
      const tryNext = () => {
        if (Net.available()) { resolve(true); return; }
        if (index >= sources.length) { resolve(false); return; }
        const script = document.createElement('script');
        script.src = sources[index++];
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.onload = () => resolve(Net.available());
        script.onerror = () => { try { script.remove(); } catch (err) { /* ignore */ } tryNext(); };
        document.head.appendChild(script);
      };
      tryNext();
    });
    return NP._peerPromise;
  };

  function parseMessage(raw) {
    if (raw && typeof raw === 'object') return raw;
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch (err) { return null; }
    }
    return null;
  }

  NP.netErrorMessage = function (err) {
    const type = err && (err.type || err.message) ? String(err.type || err.message) : '';
    switch (type) {
      case 'peer-unavailable': return 'Sala não encontrada. Confira o código e tente de novo.';
      case 'unavailable-id': return 'Esse código já está em uso. Tente novamente.';
      case 'network': return 'Sem conexão com o serviço de salas. Verifique sua internet.';
      case 'server-error':
      case 'socket-error':
      case 'socket-closed': return 'O serviço de salas está indisponível agora. Tente novamente em instantes.';
      case 'browser-incompatible': return 'Seu navegador não oferece suporte a conexões P2P.';
      case 'webrtc': return 'A conexão P2P falhou. Verifique sua rede e tente novamente.';
      case 'timeout': return 'A conexão demorou demais. Verifique sua internet e tente novamente.';
      default: return (err && err.message) ? String(err.message) : 'Não foi possível conectar. Tente novamente.';
    }
  };

  class Net {
    /**
     * Callbacks:
     *  onLobby(players, hostId)
     *  onStart(players, playerId)       (guest only)
     *  onState(snapshot)                (guest only)
     *  onClosed(reason, message)        (guest: host ended / connection lost)
     *  onGuestInput(id, angle)          (host only)
     *  onGuestLeft(id)                  (host only, after the match started)
     */
    constructor(handlers) {
      this.handlers = handlers || {};
      this.role = null; // 'host' | 'guest'
      this.peer = null;
      this.code = null;
      this.hostConn = null;
      this.hostMeta = new Map(); // conn -> {id, name, skinId, rankIndex, isHost, conn}
      this.hostPlayers = [];
      this.nextGuestId = 2;
      this.started = false;
      this.destroying = false;
      this.closedNotified = false;
      this.joinSettled = false;
      this.joinResolve = null;
      this.joinReject = null;
      this.joinTimer = null;
    }

    static available() {
      return typeof window.Peer === 'function';
    }

    _openPeer(id) {
      return new Promise((resolve, reject) => {
        if (!Net.available()) {
          reject(new Error('O componente de multiplayer não carregou. Verifique sua internet e recarregue a página.'));
          return;
        }
        let peer = null;
        let done = false;
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          try { if (peer) peer.destroy(); } catch (err) { /* ignore */ }
          reject({ type: 'timeout' });
        }, 13000);
        const finish = (fn, arg) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try { peer.removeListener('open', onOpen); } catch (err) { /* ignore */ }
          try { peer.removeListener('error', onError); } catch (err) { /* ignore */ }
          fn(arg);
        };
        const onOpen = () => finish(resolve, peer);
        const onError = (err) => {
          try { if (peer) peer.destroy(); } catch (e) { /* ignore */ }
          finish(reject, err);
        };
        try {
          // Always use TLS (wss/https); the Android app blocks cleartext traffic.
          const peerOptions = { secure: true, host: '0.peerjs.com', port: 443, path: '/', key: 'peerjs', debug: 0 };
          peer = id ? new window.Peer(id, peerOptions) : new window.Peer(peerOptions);
        } catch (err) {
          clearTimeout(timer);
          done = true;
          reject(err);
          return;
        }
        peer.on('open', onOpen);
        peer.on('error', onError);
      });
    }

    // -------------------------------------------------------------------------
    // Host
    // -------------------------------------------------------------------------
    async createRoom(profile) {
      if (!Net.available()) {
        const ok = NP.loadPeer ? await NP.loadPeer() : false;
        if (!ok) throw new Error('O componente de multiplayer não carregou. Verifique sua internet e recarregue a página.');
      }
      this.role = 'host';
      this.destroying = false;
      this.started = false;
      this.closedNotified = false;
      this.hostPlayers = [];
      this.hostMeta.clear();
      this.nextGuestId = 2;

      let lastErr = null;
      let peer = null;
      let code = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        code = NP.randomRoomCode();
        try {
          peer = await this._openPeer(NP.PEER_PREFIX + code);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          const type = err && err.type;
          if (type !== 'unavailable-id') break;
        }
      }
      if (!peer) throw lastErr || { type: 'unknown' };

      this.peer = peer;
      this.code = code;
      this.hostPlayers.push({
        id: 1,
        name: NP.sanitizeName(profile.name),
        skinId: NP.getSkin(profile.skin).id,
        rankIndex: NP.getRankIndex(profile.xp),
        isHost: true,
        conn: null,
      });

      peer.on('connection', (conn) => this._onGuestConnection(conn));
      peer.on('error', (err) => {
        console.warn('[net] host peer error', err && err.type);
      });
      peer.on('disconnected', () => {
        // Keep existing P2P connections alive; try to reconnect to the broker for new guests.
        if (!this.destroying && this.peer && !this.peer.destroyed) {
          setTimeout(() => {
            if (!this.destroying && this.peer && !this.peer.destroyed && this.peer.disconnected) {
              try { this.peer.reconnect(); } catch (err) { /* ignore */ }
            }
          }, 1500);
        }
      });

      return { code: this.code, players: this.lobbyList() };
    }

    _onGuestConnection(conn) {
      if (this.destroying) {
        try { conn.close(); } catch (err) { /* ignore */ }
        return;
      }
      conn.on('data', (raw) => this._onHostData(conn, raw));
      conn.on('close', () => this._removeGuest(conn, false));
      conn.on('error', () => this._removeGuest(conn, false));
    }

    _onHostData(conn, raw) {
      const msg = parseMessage(raw);
      if (!msg || !msg.type) return;

      if (msg.type === 'hello') {
        if (this.hostMeta.has(conn)) return;
        if (this.started) {
          this._send(conn, { type: 'reject', reason: 'started' });
          setTimeout(() => { try { conn.close(); } catch (err) { /* ignore */ } }, 120);
          return;
        }
        if (this.hostPlayers.length >= NP.ROOM_SIZE) {
          this._send(conn, { type: 'reject', reason: 'full' });
          setTimeout(() => { try { conn.close(); } catch (err) { /* ignore */ } }, 120);
          return;
        }
        const skin = NP.getSkin(msg.skinId);
        const rankIndex = NP.clamp(Math.floor(Number(msg.rankIndex) || 0), 0, NP.RANKS.length - 1);
        const info = {
          id: this.nextGuestId++,
          name: NP.sanitizeName(msg.name),
          skinId: skin.id,
          rankIndex,
          isHost: false,
          conn,
        };
        this.hostMeta.set(conn, info);
        this.hostPlayers.push(info);
        this._broadcastLobby();
        return;
      }

      const meta = this.hostMeta.get(conn);
      if (!meta) return;

      if (msg.type === 'input') {
        const angle = Number(msg.a);
        if (Number.isFinite(angle) && this.handlers.onGuestInput) {
          this.handlers.onGuestInput(meta.id, angle);
        }
      } else if (msg.type === 'bye') {
        this._removeGuest(conn, true);
      }
    }

    _removeGuest(conn, intentional) {
      const meta = this.hostMeta.get(conn);
      if (!meta) return;
      this.hostMeta.delete(conn);
      this.hostPlayers = this.hostPlayers.filter((p) => p.id !== meta.id);
      try { conn.close(); } catch (err) { /* ignore */ }
      if (this.destroying) return;
      if (this.started) {
        if (this.handlers.onGuestLeft) this.handlers.onGuestLeft(meta.id);
      } else {
        this._broadcastLobby();
      }
      if (intentional) {
        // No further action needed; lobby was already updated.
      }
    }

    lobbyList() {
      return this.hostPlayers.map((p) => ({
        id: p.id,
        name: p.name,
        skinId: p.skinId,
        rankIndex: p.rankIndex,
        isHost: !!p.isHost,
      }));
    }

    _broadcastLobby() {
      const players = this.lobbyList();
      const msg = { type: 'lobby', code: this.code, hostId: 1, players };
      this.hostMeta.forEach((meta, conn) => this._send(conn, msg));
      if (this.handlers.onLobby) this.handlers.onLobby(players, 1);
    }

    _send(conn, msg) {
      try {
        if (conn && conn.open) conn.send(msg);
      } catch (err) { /* a lost guest must not break the room */ }
    }

    startMatch() {
      if (this.role !== 'host' || this.started) return;
      this.started = true;
      const players = this.lobbyList();
      this.hostMeta.forEach((meta, conn) => {
        this._send(conn, { type: 'start', playerId: meta.id, players });
      });
    }

    broadcast(msg) {
      if (this.role !== 'host' || this.destroying) return;
      this.hostMeta.forEach((meta, conn) => {
        if (conn.open) {
          try { conn.send(msg); } catch (err) { /* ignore */ }
        }
      });
    }

    guestCount() {
      return this.hostMeta.size;
    }

    // -------------------------------------------------------------------------
    // Guest
    // -------------------------------------------------------------------------
    async joinRoom(code, profile) {
      if (!Net.available()) {
        const ok = NP.loadPeer ? await NP.loadPeer() : false;
        if (!ok) throw new Error('O componente de multiplayer não carregou. Verifique sua internet e recarregue a página.');
      }
      this.role = 'guest';
      this.destroying = false;
      this.started = false;
      this.closedNotified = false;
      this.joinSettled = false;

      const peer = await this._openPeer(null);
      this.peer = peer;
      this.code = code;

      return new Promise((resolve, reject) => {
        this.joinResolve = resolve;
        this.joinReject = reject;
        this.joinTimer = setTimeout(() => {
          if (!this.joinSettled) {
            this._rejectJoin({ type: 'timeout' });
          }
        }, 14000);

        const conn = peer.connect(NP.PEER_PREFIX + code, { reliable: true });
        this.hostConn = conn;

        peer.on('error', (err) => {
          if (!this.joinSettled) this._rejectJoin(err);
          else console.warn('[net] guest peer error', err && err.type);
        });
        peer.on('disconnected', () => {
          if (!this.destroying && this.peer && !this.peer.destroyed) {
            setTimeout(() => {
              if (!this.destroying && this.peer && !this.peer.destroyed && this.peer.disconnected) {
                try { this.peer.reconnect(); } catch (err) { /* ignore */ }
              }
            }, 1500);
          }
        });

        conn.on('open', () => {
          this._send(conn, {
            type: 'hello',
            name: NP.sanitizeName(profile.name),
            skinId: NP.getSkin(profile.skin).id,
            rankIndex: NP.getRankIndex(profile.xp),
          });
        });
        conn.on('data', (raw) => this._onGuestData(raw));
        conn.on('close', () => {
          if (!this.joinSettled) {
            this._rejectJoin(new Error('Não foi possível entrar na sala.'));
            return;
          }
          this._notifyClosed('connection', 'A conexão com a sala foi encerrada.');
        });
        conn.on('error', () => {
          if (!this.joinSettled) this._rejectJoin(new Error('Não foi possível entrar na sala.'));
        });
      });
    }

    _onGuestData(raw) {
      const msg = parseMessage(raw);
      if (!msg || !msg.type) return;

      if (msg.type === 'lobby') {
        if (!this.joinSettled) {
          this.joinSettled = true;
          clearTimeout(this.joinTimer);
          const resolve = this.joinResolve;
          this.joinResolve = null;
          this.joinReject = null;
          if (this.handlers.onLobby) this.handlers.onLobby(msg.players || [], msg.hostId || 1);
          if (resolve) resolve({ code: this.code, players: msg.players || [] });
        } else if (!this.started && this.handlers.onLobby) {
          this.handlers.onLobby(msg.players || [], msg.hostId || 1);
        }
        return;
      }
      if (msg.type === 'reject') {
        let reason = 'A sala não aceitou a conexão.';
        if (msg.reason === 'full') reason = 'A sala está cheia (8 jogadores).';
        else if (msg.reason === 'started') reason = 'A partida já começou nesta sala.';
        if (!this.joinSettled) this._rejectJoin(new Error(reason));
        else this._notifyClosed('rejected', reason);
        return;
      }
      if (msg.type === 'start') {
        if (this.joinSettled) {
          this.started = true;
          if (this.handlers.onStart) this.handlers.onStart(msg.players || [], msg.playerId);
        }
        return;
      }
      if (msg.type === 'state') {
        if (this.started && this.handlers.onState) this.handlers.onState(msg);
        return;
      }
      if (msg.type === 'closed' || msg.type === 'end') {
        this._notifyClosed('host', msg.message || 'O anfitrião encerrou a sala.');
      }
    }

    _rejectJoin(err) {
      if (this.joinSettled) return;
      this.joinSettled = true;
      clearTimeout(this.joinTimer);
      const reject = this.joinReject;
      this.joinResolve = null;
      this.joinReject = null;
      this._teardownConnection();
      if (reject) reject(err);
    }

    sendInput(angle) {
      if (this.role !== 'guest' || !this.hostConn || !this.hostConn.open) return;
      this._send(this.hostConn, { type: 'input', a: Math.round(angle * 1000) / 1000 });
    }

    _notifyClosed(reason, message) {
      if (this.closedNotified || this.destroying) return;
      this.closedNotified = true;
      if (this.handlers.onClosed) this.handlers.onClosed(reason, message);
    }

    _teardownConnection() {
      this.destroying = true;
      try { if (this.hostConn) this.hostConn.close(); } catch (err) { /* ignore */ }
      try { if (this.peer) this.peer.destroy(); } catch (err) { /* ignore */ }
      this.hostConn = null;
      this.peer = null;
    }

    leave() {
      if (this.role === 'guest') {
        const conn = this.hostConn;
        if (conn && conn.open) {
          try { conn.send({ type: 'bye' }); } catch (err) { /* ignore */ }
          setTimeout(() => {
            try { conn.close(); } catch (err) { /* ignore */ }
          }, 60);
        }
        this.destroying = true;
        const peer = this.peer;
        this.hostConn = null;
        this.peer = null;
        if (peer) setTimeout(() => { try { peer.destroy(); } catch (err) { /* ignore */ } }, 120);
        return;
      }

      if (this.role === 'host') {
        this.destroying = true;
        const conns = [];
        this.hostMeta.forEach((meta, conn) => conns.push(conn));
        // Tell guests explicitly, so they do not have to wait for the socket to close.
        conns.forEach((conn) => this._send(conn, { type: 'closed', message: 'O anfitrião encerrou a sala.' }));
        // A short delay lets the reliable data channel flush the goodbye message.
        setTimeout(() => {
          conns.forEach((conn) => { try { conn.close(); } catch (err) { /* ignore */ } });
          const peer = this.peer;
          if (peer) { try { peer.destroy(); } catch (err) { /* ignore */ } }
        }, 90);
        this.peer = null;
        this.hostMeta.clear();
        this.hostPlayers = [];
        this.hostConn = null;
        return;
      }

      this._teardownConnection();
    }
  }

  NP.Net = Net;
})();
