'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { encodeRoomCode, decodeRoomCode, resolveJoinTarget } = require('../src/shared/room-code');
const { GameServer } = require('../src/server/game-server');
const { GameClient } = require('../src/server/game-client');

describe('room codes', () => {
  it('round-trips addresses and ports', () => {
    for (const [ip, port] of [['192.168.1.42', 27182], ['10.0.0.1', 27189], ['255.255.255.255', 27197], ['0.0.0.0', 27182]]) {
      const code = encodeRoomCode(ip, port);
      assert.match(code, /^PAIN-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      assert.deepEqual(decodeRoomCode(code), { host: ip, port, code });
    }
  });

  it('accepts sloppy typing and plain addresses', () => {
    const code = encodeRoomCode('192.168.0.12', 27182);
    assert.equal(resolveJoinTarget(` ${code.toLowerCase().replace(/-/g, ' ')} `).address, '192.168.0.12:27182');
    assert.equal(resolveJoinTarget(code.slice(5)).code, code);
    assert.deepEqual(resolveJoinTarget('192.168.0.12:4000'), { address: '192.168.0.12:4000', code: null });
    assert.equal(resolveJoinTarget('192.168.0.12').address, '192.168.0.12:27182');
  });

  it('rejects invalid codes', () => {
    assert.throws(() => resolveJoinTarget(''));
    assert.throws(() => resolveJoinTarget('PAIN-12'));
    assert.throws(() => resolveJoinTarget('PAIN-UUUU-UUUU'));
    assert.equal(encodeRoomCode('192.168.0.1', 80), null);
  });

  it('lets a player join with the code and refuses a foreign one', async () => {
    const server = new GameServer({ games: [], challenges: [], malus: [], port: 27190 });
    const info = await server.start();
    const join = (code) => new Promise((resolve, reject) => {
      const client = new GameClient();
      const done = (msg) => { client.close(); resolve(msg); };
      client.on('state', done);
      client.on('error', done);
      client.on('hello', () => client.send({ type: 'join', name: 'Test', ownedGames: [], code }));
      client.connect('ws://127.0.0.1:27190').catch(reject);
    });
    try {
      const target = resolveJoinTarget(info.roomCode);
      assert.equal(target.address, info.urlHint);
      assert.equal((await join(target.code)).type, 'state');
      assert.equal((await join(encodeRoomCode('203.0.113.9', 27190))).type, 'error');
    } finally {
      server.stop();
    }
  });
});
