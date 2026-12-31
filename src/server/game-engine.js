'use strict';

const {
  START_TIME_MS,
  REROLL_COST_MS,
  CANCEL_COOLDOWN_MS,
  CONTEST_WINDOW_MS,
  MIN_PLAYERS,
  MAX_PLAYERS,
  REWARDS,
  DIFFICULTIES
} = require('../shared/constants');
const { uid, pick, shuffle, difficultyLabel, formatTime } = require('../shared/format');

class GameEngine {
  constructor({ games, challenges, malus }) {
    this.games = games;
    this.gamesById = Object.fromEntries(games.map((g) => [g.id, g]));
    this.challenges = challenges;
    this.malusCatalog = malus;
    this.malusById = Object.fromEntries(malus.map((m) => [m.id, m]));
    this.resetLobby();
  }

  resetLobby() {
    this.phase = 'lobby';
    this.players = [];
    this.board = [];
    this.lockedGames = {};
    this.activity = [];
    this.pendingValidations = [];
    this.pendingRewards = [];
    this.winnerId = null;
    this.usedChallengeIds = new Set();
    this.replacements = new Map();
    this.startedAt = null;
  }

  addPlayer({ id, name, ownedGames }) {
    if (this.phase !== 'lobby') throw new Error('La partie a déjà commencé.');
    if (this.players.length >= MAX_PLAYERS) throw new Error('Le salon est plein (4 joueurs max).');
    if (this.players.some((p) => p.id === id)) return this.getPlayer(id);
    const player = {
      id,
      name: String(name || 'Joueur').replace(/[<>&"']/g, '').slice(0, 18) || 'Joueur',
      ownedGames: this.normalizeOwned(ownedGames),
      timeMs: START_TIME_MS,
      eliminated: false,
      connected: true,
      currentTask: null,
      easyCompleted: 0,
      malusClearsAvailable: 0,
      activeMalus: [],
      isHost: this.players.length === 0
    };
    this.players.push(player);
    this.pushActivity(`${player.name} a rejoint le salon.`);
    return player;
  }

  setOwnedGames(playerId, ownedGames) {
    const player = this.requirePlayer(playerId);
    player.ownedGames = this.normalizeOwned(ownedGames);
  }

  setConnected(playerId, connected) {
    const player = this.players.find((p) => p.id === playerId);
    if (player) player.connected = connected;
  }

  removePlayer(playerId) {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;
    if (this.phase === 'lobby') {
      this.players = this.players.filter((p) => p.id !== playerId);
      if (this.players[0]) this.players[0].isHost = true;
      this.pushActivity(`${player.name} a quitté le salon.`);
      return;
    }
    player.connected = false;
    if (player.currentTask) {
      delete this.lockedGames[player.currentTask.gameId];
      player.currentTask = null;
    }
    this.pushActivity(`${player.name} s'est déconnecté.`);
  }

  startGame(hostId) {
    const host = this.requirePlayer(hostId);
    if (!host.isHost) throw new Error('Seul l\'hôte peut lancer la partie.');
    if (this.players.length < MIN_PLAYERS) throw new Error('Il faut au moins 2 joueurs.');
    this.phase = 'playing';
    this.startedAt = Date.now();
    this.winnerId = null;
    this.usedChallengeIds = new Set();
    this.replacements = new Map();
    this.lockedGames = {};
    this.pendingValidations = [];
    this.pendingRewards = [];
    for (const player of this.players) {
      player.timeMs = START_TIME_MS;
      player.eliminated = false;
      player.currentTask = null;
      player.easyCompleted = 0;
      player.malusClearsAvailable = 0;
      player.activeMalus = [];
    }
    this.refillBoard(true);
    this.pushActivity('La Battle Royale commence ! 10:00 pour tout le monde.');
  }

  tick(now = Date.now(), elapsedMs = 250) {
    if (this.phase !== 'playing') return { events: [] };
    const events = [];
    for (const player of this.players) {
      if (player.eliminated) continue;
      player.timeMs = Math.max(0, player.timeMs - elapsedMs);
      if (player.timeMs <= 0) {
        this.eliminate(player, 'temps écoulé');
        events.push({ type: 'eliminated', playerId: player.id });
      }
      player.activeMalus = player.activeMalus.filter((m) => m.expiresAt > now);
    }
    this.resolveExpiredValidations(now, events);
    this.checkWinner();
    return { events };
  }

  startChallenge(playerId, slotIndex) {
    this.assertPlaying();
    const player = this.requireAlive(playerId);
    if (player.currentTask) throw new Error('Tu as déjà un défi en cours.');
    if (this.pendingRewards.some((r) => r.playerId === playerId)) {
      throw new Error('Termine d\'abord le choix de malus.');
    }
    const view = this.boardViewFor(playerId);
    const slot = view[slotIndex];
    if (!slot) throw new Error('Défi introuvable.');
    if (slot.unavailable) throw new Error('Ce défi n\'est pas disponible.');
    if (this.lockedGames[slot.gameId]) throw new Error('Ce jeu est déjà pris.');
    const now = Date.now();
    player.currentTask = {
      slotIndex,
      challengeId: slot.challengeId,
      gameId: slot.gameId,
      difficulty: slot.difficulty,
      title: slot.title,
      rewardMs: REWARDS[slot.difficulty].timeMs,
      startedAt: now,
      cancelAvailableAt: now + CANCEL_COOLDOWN_MS
    };
    this.lockedGames[slot.gameId] = playerId;
    this.replaceSlot(slot.boardIndex ?? slotIndex);
    this.pushActivity(`${player.name} lance « ${slot.title} » (${this.gameName(slot.gameId)}).`);
    return { launchGameId: slot.gameId };
  }

  cancelChallenge(playerId) {
    this.assertPlaying();
    const player = this.requireAlive(playerId);
    const task = player.currentTask;
    if (!task) throw new Error('Aucun défi en cours.');
    if (Date.now() < task.cancelAvailableAt) {
      throw new Error('Annulation possible dans quelques secondes.');
    }
    delete this.lockedGames[task.gameId];
    player.currentTask = null;
    this.pushActivity(`${player.name} abandonne son défi. Le jeu est libéré.`);
  }

  reroll(playerId) {
    this.assertPlaying();
    const player = this.requireAlive(playerId);
    if (player.timeMs <= REROLL_COST_MS) throw new Error('Pas assez de temps pour reroll.');
    player.timeMs -= REROLL_COST_MS;
    this.refillBoard(false);
    this.pushActivity(`${player.name} reroll le tableau (−30s).`);
    if (player.timeMs <= 0) this.eliminate(player, 'reroll fatal');
    this.checkWinner();
  }

  validateChallenge(playerId) {
    this.assertPlaying();
    const player = this.requireAlive(playerId);
    const task = player.currentTask;
    if (!task) throw new Error('Aucun défi à valider.');
    const reward = REWARDS[task.difficulty];
    const timeGained = reward.timeMs;
    const validation = {
      id: uid('val'),
      playerId,
      playerName: player.name,
      challengeId: task.challengeId,
      gameId: task.gameId,
      difficulty: task.difficulty,
      title: task.title,
      timeGained,
      votes: {},
      createdAt: Date.now(),
      expiresAt: Date.now() + CONTEST_WINDOW_MS,
      resolved: false
    };
    player.timeMs += timeGained;
    delete this.lockedGames[task.gameId];
    player.currentTask = null;
    this.pendingValidations.push(validation);
    this.pushActivity(`${player.name} valide « ${task.title} » (+${formatTime(timeGained)}). Contestation ouverte.`);
    // The task counts as finished right away: rewards and malus choice open now.
    // A majority contest later takes the time back and cancels the malus.
    this.grantValidationRewards(validation);
    return validation;
  }

  contest(playerId, validationId, oppose) {
    this.assertPlaying();
    const voter = this.requireAlive(playerId);
    const validation = this.pendingValidations.find((v) => v.id === validationId && !v.resolved);
    if (!validation) throw new Error('Validation introuvable.');
    if (validation.playerId === playerId) throw new Error('Tu ne peux pas contester ta propre validation.');
    validation.votes[playerId] = oppose ? 'contest' : 'accept';
    this.pushActivity(`${voter.name} ${oppose ? 'conteste' : 'accepte'} la validation de ${validation.playerName}.`);
    this.tryResolveValidation(validation, Date.now());
  }

  chooseMediumReward(playerId, rewardId, mode, payload) {
    const reward = this.requireReward(playerId, rewardId, 'medium');
    const aliveOthers = this.alivePlayers().filter((p) => p.id !== playerId);
    if (!aliveOthers.length) {
      this.finishReward(reward);
      return [];
    }
    let chosenMalus;
    let targetId;
    if (mode === 'choose_target') {
      targetId = payload.targetId;
      if (!aliveOthers.some((p) => p.id === targetId)) throw new Error('Cible invalide.');
      chosenMalus = pick(reward.drawnMalus);
    } else if (mode === 'ban') {
      const banned = payload.bannedMalusId;
      const remaining = reward.drawnMalus.filter((m) => m.id !== banned);
      if (remaining.length !== 2) throw new Error('Malus à bannir invalide.');
      chosenMalus = pick(remaining);
      targetId = pick(aliveOthers).id;
    } else {
      throw new Error('Choix moyen invalide.');
    }
    return this.applyChosenMalus(reward, chosenMalus, targetId);
  }

  chooseHardReward(playerId, rewardId, malusId, targetId) {
    const reward = this.requireReward(playerId, rewardId, 'hard');
    const chosen = reward.drawnMalus.find((m) => m.id === malusId);
    if (!chosen) throw new Error('Malus invalide.');
    const aliveOthers = this.alivePlayers().filter((p) => p.id !== playerId);
    if (!aliveOthers.length) {
      this.finishReward(reward);
      return [];
    }
    if (!aliveOthers.some((p) => p.id === targetId)) throw new Error('Cible invalide.');
    return this.applyChosenMalus(reward, chosen, targetId);
  }

  clearOwnMalus(playerId, instanceId) {
    const player = this.requireAlive(playerId);
    if (player.malusClearsAvailable <= 0) throw new Error('Aucun bonus de suppression disponible.');
    const idx = player.activeMalus.findIndex((m) => m.instanceId === instanceId);
    if (idx < 0) throw new Error('Malus introuvable.');
    const [removed] = player.activeMalus.splice(idx, 1);
    player.malusClearsAvailable -= 1;
    const grant = this.pendingValidations.find((v) => !v.resolved && v.playerId === playerId && v.grantedClear && !v.clearSpent);
    if (grant) {
      grant.clearSpent = true;
      grant.clearedMalus = removed;
    }
    this.pushActivity(`${player.name} supprime le malus « ${removed.name} ».`);
    return removed;
  }

  resetPlayerMalus(playerId) {
    const player = this.requirePlayer(playerId);
    const removed = [...player.activeMalus];
    player.activeMalus = [];
    return removed;
  }

  snapshot(forPlayerId) {
    return {
      phase: this.phase,
      winnerId: this.winnerId,
      players: this.players.map((p) => this.publicPlayer(p)),
      board: this.board,
      boardView: forPlayerId ? this.boardViewFor(forPlayerId) : this.board,
      lockedGames: this.lockedGames,
      activity: this.activity.slice(-80),
      pendingValidations: this.pendingValidations.filter((v) => !v.resolved),
      pendingRewards: this.pendingRewards.filter((r) => !forPlayerId || r.playerId === forPlayerId),
      games: this.games,
      now: Date.now(),
      you: forPlayerId
    };
  }

  boardViewFor(playerId) {
    const player = this.requirePlayer(playerId);
    return this.board.map((slot, boardIndex) => {
      const owns = this.playerOwns(player, slot.gameId);
      if (owns) {
        return { ...slot, boardIndex, replacement: false, lockedBy: this.lockedGames[slot.gameId] || null };
      }
      // Keep the same replacement while the shared slot stays the same.
      const key = `${playerId}:${boardIndex}`;
      let cached = this.replacements.get(key);
      if (!cached || cached.slot !== slot || (cached.replacement && !this.playerOwns(player, cached.replacement.gameId))) {
        cached = { slot, replacement: this.findReplacement(player, slot.difficulty, slot.gameId) };
        this.replacements.set(key, cached);
      }
      const { replacement } = cached;
      if (!replacement) {
        return { ...slot, boardIndex, replacement: false, unavailable: true, lockedBy: this.lockedGames[slot.gameId] || null };
      }
      return {
        ...replacement,
        boardIndex,
        replacement: true,
        originalGameId: slot.gameId,
        originalGameName: this.gameName(slot.gameId),
        lockedBy: this.lockedGames[replacement.gameId] || null
      };
    });
  }

  refillBoard(resetAll) {
    if (resetAll || this.board.length !== 3) {
      const used = [];
      this.board = DIFFICULTIES.map((difficulty) => {
        const slot = this.makeSlot(difficulty, used);
        used.push(slot.gameId);
        return slot;
      });
      return;
    }
    const keptGames = [];
    this.board = this.board.map((slot) => {
      const next = this.makeSlot(slot.difficulty, keptGames);
      keptGames.push(next.gameId);
      return next;
    });
  }

  replaceSlot(boardIndex) {
    const difficulty = DIFFICULTIES[boardIndex] || this.board[boardIndex]?.difficulty || 'easy';
    const usedGames = this.board.filter((_, i) => i !== boardIndex).map((s) => s.gameId);
    this.board[boardIndex] = this.makeSlot(difficulty, usedGames);
  }

  makeSlot(difficulty, excludedGames) {
    const available = this.availableGameIds(difficulty);
    const poolGames = available.filter((id) => !excludedGames.includes(id) && !this.lockedGames[id]);
    const fallbackGames = available.filter((id) => !excludedGames.includes(id));
    const gameId = pick(poolGames.length ? poolGames : fallbackGames.length ? fallbackGames : available);
    const challenge = this.drawChallenge(gameId, difficulty);
    return {
      difficulty,
      gameId,
      gameName: this.gameName(gameId),
      challengeId: challenge.id,
      title: challenge.title,
      rewardMs: REWARDS[difficulty].timeMs
    };
  }

  findReplacement(player, difficulty, excludedGameId) {
    const owned = player.ownedGames.filter((id) => id !== excludedGameId && this.hasChallenges(id, difficulty));
    const unlocked = owned.filter((id) => !this.lockedGames[id]);
    const gameId = pick(unlocked.length ? unlocked : owned);
    if (!gameId) return null;
    const challenge = this.drawChallenge(gameId, difficulty);
    return {
      difficulty,
      gameId,
      gameName: this.gameName(gameId),
      challengeId: challenge.id,
      title: challenge.title,
      rewardMs: REWARDS[difficulty].timeMs
    };
  }

  drawChallenge(gameId, difficulty) {
    const pool = this.challenges.filter((c) => c.gameId === gameId && c.difficulty === difficulty);
    const unused = pool.filter((c) => !this.usedChallengeIds.has(c.id));
    const chosen = pick(unused.length ? unused : pool);
    if (!chosen) {
      return { id: `${gameId}-${difficulty}-fallback`, title: `Défi ${difficultyLabel(difficulty)} sur ${this.gameName(gameId)}` };
    }
    this.usedChallengeIds.add(chosen.id);
    return chosen;
  }

  resolveExpiredValidations(now, events) {
    for (const validation of this.pendingValidations) {
      if (!validation.resolved) this.tryResolveValidation(validation, now, events);
    }
    this.pendingValidations = this.pendingValidations.filter((v) => !v.resolved || now - v.expiresAt < 15000);
  }

  tryResolveValidation(validation, now, events = []) {
    if (validation.resolved) return;
    const others = this.players.filter((p) => p.id !== validation.playerId && !p.eliminated);
    const contestVotes = Object.values(validation.votes).filter((v) => v === 'contest').length;
    const majority = others.length === 0 ? 0 : Math.floor(others.length / 2) + 1;
    const allVoted = others.every((p) => validation.votes[p.id]);
    if (contestVotes >= majority && others.length > 0) {
      this.failValidation(validation, 'majorité contre');
      events.push({ type: 'validation_failed', validationId: validation.id });
      return;
    }
    // Silence is acceptance: if nobody contests before the deadline, the task stays validated.
    if (now >= validation.expiresAt || allVoted) {
      this.succeedValidation(validation);
      events.push({ type: 'validation_ok', validationId: validation.id, playerId: validation.playerId });
    }
  }

  grantValidationRewards(validation) {
    const player = this.getPlayer(validation.playerId);
    if (!player || player.eliminated || validation.granted) return;
    validation.granted = true;
    if (validation.difficulty === 'easy') {
      player.easyCompleted += 1;
      if (player.easyCompleted % 2 === 0) {
        player.malusClearsAvailable += 1;
        validation.grantedClear = true;
        this.pushActivity(`${player.name} gagne un bonus : supprimer 1 malus actif.`);
      }
      return;
    }
    this.pendingRewards.push({
      id: uid('rew'),
      playerId: player.id,
      validationId: validation.id,
      difficulty: validation.difficulty,
      drawnMalus: this.drawMalus(validation.difficulty)
    });
  }

  succeedValidation(validation) {
    validation.resolved = true;
    validation.success = true;
    const player = this.getPlayer(validation.playerId);
    if (!player || player.eliminated) return;
    this.pushActivity(`Validation confirmée pour ${player.name}.`);
  }

  failValidation(validation, reason) {
    validation.resolved = true;
    validation.success = false;
    const player = this.getPlayer(validation.playerId);
    if (player) {
      player.timeMs = Math.max(0, player.timeMs - validation.timeGained);
      this.undoValidationRewards(validation, player);
      this.pushActivity(`Validation de ${player.name} annulée (${reason}). Temps et malus retirés.`);
      if (player.timeMs <= 0) this.eliminate(player, 'contestation');
    }
    this.checkWinner();
  }

  undoValidationRewards(validation, player) {
    if (!validation.granted) return;
    validation.granted = false;
    this.pendingRewards = this.pendingRewards.filter((r) => r.validationId !== validation.id);
    if (validation.difficulty === 'easy') {
      player.easyCompleted = Math.max(0, player.easyCompleted - 1);
      if (validation.grantedClear) {
        if (validation.clearSpent && validation.clearedMalus && !player.eliminated) {
          player.activeMalus.push(validation.clearedMalus);
        } else if (player.malusClearsAvailable > 0) {
          player.malusClearsAvailable -= 1;
        }
      }
    }
    const sent = validation.sentMalus;
    if (!sent) return;
    const target = this.getPlayer(sent.targetId);
    if (!target || target.eliminated) return;
    if (sent.instanceId) target.activeMalus = target.activeMalus.filter((m) => m.instanceId !== sent.instanceId);
    for (const instance of sent.removed || []) {
      if (!target.activeMalus.some((m) => m.instanceId === instance.instanceId)) target.activeMalus.push(instance);
    }
  }

  drawMalus(difficulty) {
    const wanted = difficulty === 'hard' ? ['heavy'] : ['light', 'medium'];
    let pool = this.malusCatalog.filter((m) => wanted.includes(m.intensity));
    if (pool.length < 3) pool = this.malusCatalog;
    return shuffle(pool).slice(0, 3);
  }

  applyChosenMalus(reward, malus, targetId) {
    const target = this.requireAlive(targetId);
    const before = [...target.activeMalus];
    const applied = this.stackMalus(target, malus);
    const validation = this.pendingValidations.find((v) => v.id === reward.validationId);
    if (validation) {
      validation.sentMalus = {
        targetId,
        instanceId: applied.cancelled ? null : applied.malus.instanceId,
        removed: before.filter((m) => !target.activeMalus.some((cur) => cur.instanceId === m.instanceId))
      };
    }
    const source = this.getPlayer(reward.playerId);
    this.pushActivity(`${source?.name || 'Un joueur'} envoie « ${malus.name} » à ${target.name}.`);
    this.finishReward(reward);
    return applied;
  }

  stackMalus(target, malus) {
    const now = Date.now();
    const existing = target.activeMalus.filter((m) => m.id === malus.id);
    if (malus.stack === 'toggle' && existing.length % 2 === 1) {
      target.activeMalus = target.activeMalus.filter((m) => m.id !== malus.id);
      return { cancelled: true, malus, targetId: target.id, activeMalus: target.activeMalus };
    }
    if (malus.stack === 'refresh' && existing.length) {
      target.activeMalus = target.activeMalus.filter((m) => m.id !== malus.id);
    }
    const instance = {
      instanceId: uid('mal'),
      id: malus.id,
      name: malus.name,
      category: malus.category,
      intensity: malus.intensity,
      description: malus.description,
      stack: malus.stack,
      appliedAt: now,
      expiresAt: now + malus.durationMs,
      durationMs: malus.durationMs
    };
    target.activeMalus.push(instance);
    return { cancelled: false, malus: instance, targetId: target.id, activeMalus: target.activeMalus };
  }

  finishReward(reward) {
    this.pendingRewards = this.pendingRewards.filter((r) => r.id !== reward.id);
  }

  requireReward(playerId, rewardId, difficulty) {
    const reward = this.pendingRewards.find((r) => r.id === rewardId && r.playerId === playerId);
    if (!reward) throw new Error('Récompense introuvable.');
    if (reward.difficulty !== difficulty) throw new Error('Mauvais type de récompense.');
    return reward;
  }

  eliminate(player, reason) {
    if (player.eliminated) return;
    player.eliminated = true;
    player.activeMalus = [];
    this.pendingRewards = this.pendingRewards.filter((r) => r.playerId !== player.id);
    player.timeMs = 0;
    if (player.currentTask) {
      delete this.lockedGames[player.currentTask.gameId];
      player.currentTask = null;
    }
    this.pushActivity(`${player.name} est éliminé (${reason}).`);
  }

  checkWinner() {
    if (this.phase !== 'playing') return;
    const alive = this.alivePlayers();
    if (alive.length <= 1) {
      this.phase = 'ended';
      for (const p of this.players) p.activeMalus = [];
      this.pendingRewards = [];
      this.winnerId = alive[0]?.id || null;
      if (alive[0]) this.pushActivity(`${alive[0].name} gagne la Battle Royale !`);
      else this.pushActivity('Plus aucun survivant.');
    }
  }

  publicPlayer(player) {
    return {
      id: player.id,
      name: player.name,
      ownedGames: player.ownedGames,
      timeMs: player.timeMs,
      eliminated: player.eliminated,
      connected: player.connected,
      currentTask: player.currentTask,
      easyCompleted: player.easyCompleted,
      malusClearsAvailable: player.malusClearsAvailable,
      activeMalus: player.activeMalus,
      isHost: player.isHost
    };
  }

  normalizeOwned(ownedGames) {
    const web = this.games.filter((g) => g.type === 'web').map((g) => g.id);
    const pc = (ownedGames || []).filter((id) => this.gamesById[id]?.type === 'pc');
    return [...new Set([...pc, ...web])];
  }

  playerOwns(player, gameId) {
    const game = this.gamesById[gameId];
    if (!game) return false;
    if (game.type === 'web') return true;
    return player.ownedGames.includes(gameId);
  }

  hasChallenges(gameId, difficulty) {
    return this.challenges.some((c) => c.gameId === gameId && c.difficulty === difficulty);
  }

  availableGameIds(difficulty) {
    const union = new Set(this.games.filter((g) => g.type === 'web').map((g) => g.id));
    for (const player of this.players) {
      for (const id of player.ownedGames) union.add(id);
    }
    const ids = [...union];
    if (!difficulty) return ids;
    return ids.filter((id) => this.hasChallenges(id, difficulty));
  }

  gameName(gameId) {
    return this.gamesById[gameId]?.name || gameId;
  }

  alivePlayers() {
    return this.players.filter((p) => !p.eliminated);
  }

  getPlayer(id) {
    return this.players.find((p) => p.id === id);
  }

  requirePlayer(id) {
    const player = this.getPlayer(id);
    if (!player) throw new Error('Joueur introuvable.');
    return player;
  }

  requireAlive(id) {
    const player = this.requirePlayer(id);
    if (player.eliminated) throw new Error('Tu es éliminé.');
    return player;
  }

  assertPlaying() {
    if (this.phase !== 'playing') throw new Error('La partie n\'est pas en cours.');
  }

  pushActivity(text) {
    this.activity.push({ id: uid('act'), at: Date.now(), text });
    if (this.activity.length > 120) this.activity.shift();
  }
}

module.exports = { GameEngine };
