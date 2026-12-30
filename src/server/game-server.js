'use strict';

const os = require('os');
const { WebSocketServer } = require('ws');
const { GameEngine } = require('./game-engine');
const { DEFAULT_PORT, TICK_MS } = require('../shared/constants');
const { uid } = require('../shared/format');

const { encodeRoomCode } = require('../shared/room-code');

const VIRTUAL_IFACE = /^(docker|br-|veth|virbr|vmnet|vboxnet|lxc|lxd|podman|cni|flannel|zt|tun|utun|wg)|vethernet|virtualbox|vmware|wsl|loopback/i;

function addressRank(name, ip) {
  if (VIRTUAL_IFACE.test(name)) return 9;
  if (/tailscale/i.test(name) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return 5;
  if (ip.startsWith('169.254.')) return 8;
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

function lanAddresses() {
  const out = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) out.push({ ip: net.address, rank: addressRank(name, net.address) });
    }
  }
  return out.sort((a, b) => a.rank - b.rank).map((e) => e.ip);
}

function roomCode(port, ip = lanAddresses()[0] || '127.0.0.1') {
  return encodeRoomCode(ip, port);
}

class GameServer {
  constructor({ games, challenges, malus, port = DEFAULT_PORT }) {
    this.engine = new GameEngine({ games, challenges, malus });
    this.port = port;
    this.wss = null;
    this.clients = new Map();
    this.tickTimer = null;
  }

  start() {
    return new Promise((resolve, reject) => {
      this.wss = new WebSocketServer({ port: this.port, host: '0.0.0.0', maxPayload: 64 * 1024 });
      this.wss.on('listening', () => {
        this.tickTimer = setInterval(() => this.onTick(), TICK_MS);
        resolve(this.info());
      });
      this.wss.on('error', reject);
      this.wss.on('connection', (socket) => this.onConnection(socket));
    });
  }

  info() {
    if (!this.cachedInfo) {
      const addresses = lanAddresses();
      const ip = addresses[0] || '127.0.0.1';
      const codes = (addresses.length ? addresses : [ip]).map((a) => ({ address: `${a}:${this.port}`, code: roomCode(this.port, a) }));
      this.cachedInfo = {
        port: this.port,
        addresses,
        roomCode: codes[0].code,
        rooms: codes,
        urlHint: `${ip}:${this.port}`
      };
    }
    return this.cachedInfo;
  }

  stop() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    for (const socket of this.clients.keys()) {
      try { socket.close(); } catch { /* ignore */ }
    }
    this.clients.clear();
    if (this.wss) this.wss.close();
    this.wss = null;
  }

  onConnection(socket) {
    const client = { id: uid('p'), name: 'Joueur', socket };
    this.clients.set(socket, client);
    socket.on('message', (raw) => this.onMessage(socket, raw));
    socket.on('close', () => this.onClose(socket));
    socket.on('error', () => socket.terminate());
    this.send(socket, { type: 'hello', playerId: client.id, server: this.info() });
  }

  onClose(socket) {
    const client = this.clients.get(socket);
    this.clients.delete(socket);
    if (client?.joined) {
      this.engine.removePlayer(client.id);
      this.broadcastState();
    }
  }

  onMessage(socket, raw) {
    const client = this.clients.get(socket);
    if (!client) return;
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return this.send(socket, { type: 'error', error: 'Message invalide.' });
    }
    try {
      this.handle(client, msg);
    } catch (error) {
      this.send(socket, { type: 'error', error: error.message || String(error) });
    }
  }

  handle(client, msg) {
    switch (msg.type) {
      case 'join': {
        if (msg.code && !this.info().rooms.some((r) => r.code === msg.code)) {
          throw new Error('Ce code ne correspond plus à ce salon.');
        }
        client.name = msg.name;
        this.engine.addPlayer({ id: client.id, name: msg.name, ownedGames: Array.isArray(msg.ownedGames) ? msg.ownedGames : [] });
        client.joined = true;
        this.broadcastState();
        break;
      }
      case 'owned': {
        this.engine.setOwnedGames(client.id, msg.ownedGames || []);
        this.broadcastState();
        break;
      }
      case 'start': {
        this.engine.startGame(client.id);
        this.broadcastState();
        break;
      }
      case 'start_challenge': {
        const result = this.engine.startChallenge(client.id, msg.slotIndex);
        this.send(client.socket, { type: 'launch_game', gameId: result.launchGameId });
        this.broadcastState();
        break;
      }
      case 'cancel_challenge': {
        this.engine.cancelChallenge(client.id);
        this.broadcastState();
        break;
      }
      case 'reroll': {
        this.engine.reroll(client.id);
        this.broadcastState();
        break;
      }
      case 'validate': {
        this.engine.validateChallenge(client.id);
        this.broadcastState();
        break;
      }
      case 'contest': {
        this.engine.contest(client.id, msg.validationId, Boolean(msg.oppose));
        this.broadcastState();
        break;
      }
      case 'reward_medium': {
        const applied = this.engine.chooseMediumReward(client.id, msg.rewardId, msg.mode, msg.payload || {});
        this.broadcastMalus(applied);
        this.broadcastState();
        break;
      }
      case 'reward_hard': {
        const applied = this.engine.chooseHardReward(client.id, msg.rewardId, msg.malusId, msg.targetId);
        this.broadcastMalus(applied);
        this.broadcastState();
        break;
      }
      case 'clear_malus': {
        this.engine.clearOwnMalus(client.id, msg.instanceId);
        this.broadcastState();
        break;
      }
      case 'reset_malus': {
        this.engine.resetPlayerMalus(client.id);
        this.send(client.socket, { type: 'force_reset_malus' });
        this.broadcastState();
        break;
      }
      default:
        throw new Error(`Action inconnue: ${msg.type}`);
    }
  }

  onTick() {
    if (this.engine.phase !== 'playing') {
      this.lastTick = null;
      return;
    }
    const before = this.engine.pendingRewards.length;
    const now = Date.now();
    this.engine.tick(now, this.lastTick ? now - this.lastTick : TICK_MS);
    this.lastTick = now;
    this.broadcastState();
    if (this.engine.pendingRewards.length !== before) this.broadcastState();
  }

  broadcastMalus(applied) {
    if (!applied || applied.cancelled) return;
    const target = [...this.clients.values()].find((c) => c.id === applied.targetId);
    if (target) this.send(target.socket, { type: 'apply_malus', malus: applied.malus });
  }

  broadcastState() {
    for (const client of this.clients.values()) {
      if (!client.joined) continue;
      this.send(client.socket, { type: 'state', state: this.engine.snapshot(client.id), server: this.info() });
    }
  }

  send(socket, payload) {
    if (socket.readyState === 1) socket.send(JSON.stringify(payload));
  }
}

module.exports = { GameServer, lanAddresses, roomCode };
