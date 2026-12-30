'use strict';

const START_TIME_MS = 10 * 60 * 1000;
const REROLL_COST_MS = 30 * 1000;
const CANCEL_COOLDOWN_MS = 30 * 1000;
const CONTEST_WINDOW_MS = 20 * 1000;
const TICK_MS = 250;
const DEFAULT_PORT = 27182;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;

const REWARDS = {
  easy: { timeMs: 2.5 * 60 * 1000, malusCount: 0 },
  medium: { timeMs: 10 * 60 * 1000, malusCount: 3 },
  hard: { timeMs: 15 * 60 * 1000, malusCount: 3 }
};

const DIFFICULTIES = ['easy', 'medium', 'hard'];

module.exports = {
  START_TIME_MS,
  REROLL_COST_MS,
  CANCEL_COOLDOWN_MS,
  CONTEST_WINDOW_MS,
  TICK_MS,
  DEFAULT_PORT,
  MIN_PLAYERS,
  MAX_PLAYERS,
  REWARDS,
  DIFFICULTIES
};
