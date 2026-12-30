'use strict';

const os = require('os');
const { WebSocketServer } = require('ws');
const { GameEngine } = require('./game-engine');
const { DEFAULT_PORT, TICK_MS } = require('../shared/constants');
const { uid } = require('../shared/format');

function lanAddresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

function roomCode(port) {
  const ip = lanAddresses()[0] || '127.0.0.1';
  const last = ip.split('.').slice(-2).join('');
  return `PAIN-${last}${String(port).slice(-2)}`;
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
      this.wss = new WebSocketServer({ port: this.port, host: '0.0.0.0' });
      this.wss.on('listening', () => {
        this.tickTimer = setInterval(() => this.onTick(), TICK_MS);
        resolve(this.info());
      });
      this.wss.on('error', reject);
      this.wss.on('connection', (socket) => this.onConnection(socket));
    });
  }

  info() {
    return {
      port: this.port,
      addresses: lanAddresses(),
      roomCode: roomCode(this.port),
      urlHint: `${lanAddresses()[0] || '127.0.0.1'}:${this.port}`
    };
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
        client.name = msg.name;
        client.joined = true;
        this.engine.addPlayer({ id: client.id, name: msg.name, ownedGames: msg.ownedGames || [] });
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
    if (this.engine.phase !== 'playing') return;
    const before = this.engine.pendingRewards.length;
    this.engine.tick(Date.now());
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
