'use strict';

const WebSocket = require('ws');

class GameClient {
  constructor() {
    this.ws = null;
    this.playerId = null;
    this.handlers = new Map();
  }

  on(type, fn) {
    this.handlers.set(type, fn);
  }

  connect(url) {
    this.close();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Connexion expirée.'));
      }, 6000);
      ws.on('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(String(raw)); } catch { return; }
        if (msg.type === 'hello') this.playerId = msg.playerId;
        const fn = this.handlers.get(msg.type) || this.handlers.get('*');
        if (fn) fn(msg);
      });
      ws.on('close', () => {
        const fn = this.handlers.get('close');
        if (fn) fn();
      });
    });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  close() {
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
    }
    this.ws = null;
  }
}

module.exports = { GameClient };
