'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { GameEngine } = require('../src/server/game-engine');

const root = path.join(__dirname, '..', 'src', 'data');
const games = JSON.parse(fs.readFileSync(path.join(root, 'games.json'), 'utf8')).games;
const challenges = JSON.parse(fs.readFileSync(path.join(root, 'challenges.json'), 'utf8')).challenges;
const malus = JSON.parse(fs.readFileSync(path.join(root, 'malus.json'), 'utf8')).malus;

function makeEngine() {
  const engine = new GameEngine({ games, challenges, malus });
  engine.addPlayer({ id: 'a', name: 'Alice', ownedGames: ['minecraft'] });
  engine.addPlayer({ id: 'b', name: 'Bob', ownedGames: ['portal1'] });
  engine.startGame('a');
  return engine;
}

describe('GameEngine', () => {
  it('starts with 10 minutes and a 3-slot board', () => {
    const engine = makeEngine();
    assert.equal(engine.players[0].timeMs, 10 * 60 * 1000);
    assert.equal(engine.board.length, 3);
    assert.deepEqual(engine.board.map((s) => s.difficulty), ['easy', 'medium', 'hard']);
  });

  it('locks a game when a challenge starts', () => {
    const engine = makeEngine();
    const view = engine.boardViewFor('a');
    const gameId = view[0].gameId;
    engine.startChallenge('a', 0);
    assert.equal(engine.lockedGames[gameId], 'a');
    const bobView = engine.boardViewFor('b');
    const lockedSlot = bobView.findIndex((slot) => slot.gameId === gameId);
    if (lockedSlot >= 0) {
      assert.throws(() => engine.startChallenge('b', lockedSlot));
    }
  });

  it('applies easy reward after contest window', () => {
    const engine = makeEngine();
    engine.startChallenge('a', 0);
    const before = engine.getPlayer('a').timeMs;
    engine.validateChallenge('a');
    const validation = engine.pendingValidations[0];
    engine.contest('b', validation.id, false);
    assert.ok(engine.getPlayer('a').timeMs >= before);
    assert.equal(engine.getPlayer('a').easyCompleted, 1);
  });

  it('opens the malus choice as soon as a medium task is validated', () => {
    const engine = makeEngine();
    const player = engine.getPlayer('a');
    player.currentTask = {
      challengeId: 'manual-medium',
      gameId: 'snake',
      difficulty: 'medium',
      title: 'Défi moyen',
      rewardMs: 10 * 60 * 1000,
      startedAt: Date.now(),
      cancelAvailableAt: Date.now()
    };
    engine.validateChallenge('a');
    assert.equal(engine.pendingRewards.length, 1);
    assert.equal(engine.pendingRewards[0].playerId, 'a');
    const reward = engine.pendingRewards[0];
    const applied = engine.chooseMediumReward('a', reward.id, 'choose_target', { targetId: 'b' });
    assert.equal(applied.cancelled, false);
    assert.equal(engine.getPlayer('b').activeMalus.length, 1);
    engine.pendingValidations[0].expiresAt = Date.now() - 1;
    engine.tick(Date.now(), 250);
    assert.equal(engine.getPlayer('b').activeMalus.length, 1);
    assert.equal(engine.pendingValidations[0].success, true);
  });

  it('cancels the sent malus when the validation is contested', () => {
    const engine = makeEngine();
    const player = engine.getPlayer('a');
    player.currentTask = {
      challengeId: 'manual-hard',
      gameId: 'snake',
      difficulty: 'hard',
      title: 'Défi difficile',
      rewardMs: 15 * 60 * 1000,
      startedAt: Date.now(),
      cancelAvailableAt: Date.now()
    };
    engine.validateChallenge('a');
    const reward = engine.pendingRewards[0];
    engine.chooseHardReward('a', reward.id, reward.drawnMalus[0].id, 'b');
    assert.equal(engine.getPlayer('b').activeMalus.length, 1);
    engine.contest('b', engine.pendingValidations[0].id, true);
    assert.equal(engine.getPlayer('b').activeMalus.length, 0);
    assert.equal(engine.pendingRewards.length, 0);
    assert.ok(engine.getPlayer('a').timeMs < 10 * 60 * 1000 + 15 * 60 * 1000);
  });

  it('reverts time if the other player contests in a duel', () => {
    const engine = makeEngine();
    engine.startChallenge('a', 0);
    engine.validateChallenge('a');
    const gained = engine.getPlayer('a').timeMs;
    const validation = engine.pendingValidations[0];
    engine.contest('b', validation.id, true);
    assert.ok(engine.getPlayer('a').timeMs < gained);
  });

  it('gives every easy challenge +2:30, including Google Snake', () => {
    const engine = makeEngine();
    const snakeEasy = challenges.find((c) => c.gameId === 'snake' && c.difficulty === 'easy');
    const player = engine.getPlayer('a');
    player.currentTask = {
      challengeId: snakeEasy.id,
      gameId: 'snake',
      difficulty: 'easy',
      title: snakeEasy.title,
      rewardMs: 60000,
      startedAt: Date.now(),
      cancelAvailableAt: Date.now()
    };
    const before = player.timeMs;
    engine.validateChallenge('a');
    assert.equal(engine.pendingValidations[0].timeGained, 2.5 * 60 * 1000);
    assert.equal(player.timeMs, before + 2.5 * 60 * 1000);
  });

  it('keeps Tetris easy-only on the board', () => {
    const tetrisMedium = challenges.filter((c) => c.gameId === 'tetris' && c.difficulty !== 'easy');
    assert.equal(tetrisMedium.length, 0);
    const engine = makeEngine();
    for (let i = 0; i < 40; i += 1) {
      engine.refillBoard(true);
      const medium = engine.board.find((slot) => slot.difficulty === 'medium');
      const hard = engine.board.find((slot) => slot.difficulty === 'hard');
      assert.notEqual(medium.gameId, 'tetris');
      assert.notEqual(hard.gameId, 'tetris');
    }
  });

  it('stacks toggle malus back to normal', () => {
    const engine = makeEngine();
    const rotate = malus.find((m) => m.id === 'rotate_180');
    const target = engine.getPlayer('b');
    engine.stackMalus(target, rotate);
    assert.equal(target.activeMalus.length, 1);
    const second = engine.stackMalus(target, rotate);
    assert.equal(second.cancelled, true);
    assert.equal(target.activeMalus.length, 0);
  });
});
