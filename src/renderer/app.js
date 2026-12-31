'use strict';

const screens = ['setup', 'home', 'lobby', 'game', 'end'];
const state = {
  bootstrap: null,
  settings: null,
  scan: null,
  socket: null,
  playerId: null,
  server: null,
  game: null,
  hosting: false,
  joinCode: null,
  clockOffset: 0,
  overlayVisible: null
};

const $ = (id) => document.getElementById(id);

function setHtml(id, html) {
  const el = $(id);
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

function serverNow() {
  return Date.now() + state.clockOffset;
}

function cleanError(error, fallback) {
  return String(error?.message || fallback).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function show(name) {
  for (const screen of screens) {
    $(`screen-${screen}`).classList.toggle('hidden', screen !== name);
  }
}

function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

function formatTime(ms) {
  const clamped = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

function diffLabel(d) {
  return { easy: 'FACILE', medium: 'MOYEN', hard: 'DIFFICILE' }[d] || d;
}

function ownedIds() {
  return (state.settings.ownedGames || []).filter(Boolean);
}

function send(payload) {
  if (state.socket && state.socket.readyState === 1) {
    state.socket.send(JSON.stringify(payload));
  }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('Connexion impossible.'));
    }, 6000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      state.socket = ws;
      resolve();
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('Connexion refusée.'));
    });
    ws.addEventListener('message', (event) => onMessage(JSON.parse(event.data)));
    ws.addEventListener('close', () => {
      if (state.socket !== ws) return;
      state.socket = null;
      if (state.game?.phase === 'ended') return;
      toast('Connexion au salon perdue.');
      leaveRoom();
    });
  });
}

async function onMessage(msg) {
  if (msg.type === 'hello') {
    state.playerId = msg.playerId;
    state.server = msg.server;
    send({
      type: 'join',
      name: state.settings.playerName,
      ownedGames: ownedIds(),
      code: state.joinCode
    });
    return;
  }
  if (msg.type === 'error') {
    toast(msg.error);
    if (!state.game) await leaveRoom();
    return;
  }
  if (msg.type === 'launch_game') {
    await window.pain.launchGame(msg.gameId);
    return;
  }
  if (msg.type === 'apply_malus') {
    await window.pain.applyMalus(msg.malus);
    return;
  }
  if (msg.type === 'force_reset_malus') return;
  if (msg.type === 'state') {
    state.game = msg.state;
    if (msg.state.now) state.clockOffset = msg.state.now - Date.now();
    state.server = msg.server || state.server;
    const me = msg.state.players.find((p) => p.id === state.playerId);
    const playing = msg.state.phase === 'playing';
    if (state.overlayVisible !== playing) {
      state.overlayVisible = playing;
      window.pain.setOverlayVisible(playing);
    }
    window.pain.updateOverlayHud({ players: msg.state.players.map(({ name, timeMs, eliminated }) => ({ name, timeMs, eliminated })), phase: msg.state.phase });
    render();
    if (me) window.pain.syncMalus(me.activeMalus || []);
  }
}

function renderScan() {
  const scanGames = state.scan?.games || [];
  setHtml('scan-list', scanGames.map((game) => {
    const checked = game.type === 'web' || ownedIds().includes(game.id) || game.owned;
    const disabled = game.type === 'web' ? 'disabled' : '';
    return `
      <label class="game-card">
        <div>
          <strong>${game.name}</strong><br/>
          <small>${game.type === 'web' ? 'Toujours disponible' : (game.detected ? 'Détecté sur ce PC' : 'Non détecté')}</small>
        </div>
        <div>
          <span class="tag ${game.type}">${game.type.toUpperCase()}</span>
          <input type="checkbox" data-game="${game.id}" ${checked ? 'checked' : ''} ${disabled} />
        </div>
      </label>
    `;
  }).join(''));
}

function collectOwnedFromUi() {
  const boxes = [...document.querySelectorAll('#scan-list input[type=checkbox]')];
  const owned = boxes.filter((b) => b.checked || b.disabled).map((b) => b.dataset.game);
  return owned;
}

function renderLobby() {
  const game = state.game;
  setHtml('lobby-players', (game?.players || []).map((p) => `
    <article class="player-card">
      <strong>${p.name}</strong>
      <div class="muted">${p.isHost ? 'Hôte' : 'Joueur'} · ${p.ownedGames.length} jeux</div>
    </article>
  `).join(''));
  $('room-ip').textContent = state.server?.urlHint || '—';
  $('room-code').textContent = state.server?.roomCode || '—';
  const others = state.hosting ? (state.server?.rooms || []).slice(1, 4) : [];
  $('room-alternates').textContent = others.length
    ? `Autres réseaux : ${others.map((r) => `${r.code} (${r.address})`).join(' · ')}`
    : '';
  const me = game?.players.find((p) => p.id === state.playerId);
  $('btn-start').classList.toggle('hidden', !me?.isHost);
  $('btn-start').disabled = (game?.players.length || 0) < 2;
}

function renderGame() {
  const game = state.game;
  const me = game.players.find((p) => p.id === state.playerId);
  setHtml('timers', game.players.map((p) => `
    <article class="timer ${p.eliminated ? 'dead' : ''} ${p.timeMs < 60000 ? 'low' : ''}">
      <div class="who">${p.name}${p.id === state.playerId ? ' · toi' : ''}</div>
      <div class="clock">${p.eliminated ? 'OUT' : formatTime(p.timeMs)}</div>
    </article>
  `).join(''));

  setHtml('self-card', me ? `
    <strong>${me.name}</strong>
    <div class="muted">Faciles: ${me.easyCompleted} · Bonus malus: ${me.malusClearsAvailable}</div>
  ` : '');

  if (me?.currentTask) {
    const left = Math.max(0, me.currentTask.cancelAvailableAt - serverNow());
    setHtml('task-box', `
      <div class="diff">${diffLabel(me.currentTask.difficulty)}</div>
      <strong>${me.currentTask.title}</strong>
      <div class="muted">${left > 0 ? `Annulation dans ${Math.ceil(left / 1000)}s` : 'Annulation disponible'}</div>
    `);
  } else {
    setHtml('task-box', '<span class="muted">Aucun défi en cours.</span>');
  }

  $('btn-validate').disabled = !me?.currentTask;
  $('btn-cancel').disabled = !me?.currentTask || serverNow() < (me.currentTask.cancelAvailableAt || 0);
  $('btn-reroll').disabled = Boolean(me?.eliminated);

  const view = game.boardView || [];
  setHtml('board', view.map((slot, index) => {
    const locked = slot.lockedBy && slot.lockedBy !== state.playerId;
    const mine = me?.currentTask;
    return `
      <article class="challenge ${slot.difficulty}">
        <div class="diff">${diffLabel(slot.difficulty)} · +${formatTime(slot.rewardMs || 0)}</div>
        <h3>${slot.gameName}</h3>
        <p>${slot.title}</p>
        ${slot.replacement ? `<div class="muted">Remplacement : tu n'as pas ${slot.originalGameName || slot.originalGameId}</div>` : ''}
        ${locked ? `<div class="lock">Jeu verrouillé</div>` : ''}
        <button class="btn primary" data-start="${index}" ${locked || slot.unavailable || mine || me?.eliminated ? 'disabled' : ''}>Commencer</button>
      </article>
    `;
  }).join(''));

  setHtml('feed', [...(game.activity || [])].reverse().map((item) => `
    <div class="feed-item">${item.text}</div>
  `).join(''));

  setHtml('validations', (game.pendingValidations || []).map((v) => {
    const mine = v.playerId === state.playerId;
    const voted = v.votes?.[state.playerId];
    return `
      <div class="validation">
        <strong>${v.playerName}</strong> a validé « ${v.title} »
        <div class="muted">Récompense déjà accordée. Sans contestation, c’est accepté.</div>
        ${mine ? '<div class="muted">Tu peux déjà choisir ton malus.</div>' : `
          <div class="row">
            <button class="btn ghost" data-contest="${v.id}" data-oppose="0" ${voted ? 'disabled' : ''}>Accepter</button>
            <button class="btn danger" data-contest="${v.id}" data-oppose="1" ${voted ? 'disabled' : ''}>Contester</button>
          </div>
        `}
      </div>
    `;
  }).join(''));

  setHtml('malus-self', (me?.activeMalus || []).map((m) => `
    <div class="malus-chip">
      <span>${m.name}</span>
      ${me.malusClearsAvailable > 0 ? `<button class="btn ghost" data-clear="${m.instanceId}">Retirer</button>` : ''}
    </div>
  `).join('') || '<div class="muted">Aucun malus actif.</div>');

  const reward = (game.pendingRewards || [])[0];
  if (reward) openRewardModal(reward, game);
  else if ($('modal').dataset.lock) closeModal();
}

function renderEnd() {
  const winner = state.game.players.find((p) => p.id === state.game.winnerId);
  $('end-title').textContent = winner ? `${winner.name} gagne !` : 'Partie terminée';
  $('end-text').textContent = winner?.id === state.playerId
    ? 'Tu es le dernier survivant. Respect.'
    : 'Le timer a parlé. Revanche ?';
}

function render() {
  const phase = state.game?.phase;
  if (!phase) return;
  if (phase === 'lobby') {
    show('lobby');
    renderLobby();
  } else if (phase === 'playing') {
    show('game');
    renderGame();
  } else if (phase === 'ended') {
    closeModal();
    show('end');
    renderEnd();
  }
}

function openModal(html, lock = false) {
  setHtml('modal-card', html);
  $('modal').classList.remove('hidden');
  $('modal').dataset.lock = lock ? '1' : '';
}
function closeModal() {
  $('modal').classList.add('hidden');
  $('modal').dataset.lock = '';
}

function openRewardModal(reward, game) {
  if ($('modal').dataset.lock === reward.id) return;
  const others = game.players.filter((p) => !p.eliminated && p.id !== state.playerId);
  if (reward.difficulty === 'medium') {
    openModal(`
      <h2>Tâche moyenne réussie</h2>
      <p>3 malus tirés. Choisis une option :</p>
      <div class="choice-grid">
        ${reward.drawnMalus.map((m) => `<div class="choice"><strong>${m.name}</strong><div class="muted">${m.description}</div></div>`).join('')}
      </div>
      <h3>Option A — choisir la cible (malus aléatoire)</h3>
      <div class="choice-grid">
        ${others.map((p) => `<button class="choice" data-medium="choose_target" data-reward="${reward.id}" data-target="${p.id}">Envoyer à ${p.name}</button>`).join('')}
      </div>
      <h3>Option B — bannir 1 malus (cible aléatoire)</h3>
      <div class="choice-grid">
        ${reward.drawnMalus.map((m) => `<button class="choice" data-medium="ban" data-reward="${reward.id}" data-ban="${m.id}">Bannir ${m.name}</button>`).join('')}
      </div>
    `, reward.id);
  } else {
    openModal(`
      <h2>Tâche difficile réussie</h2>
      <p>Choisis le malus ET la cible.</p>
      <div class="choice-grid">
        ${reward.drawnMalus.map((m) => `<button class="choice" data-hard-malus="${m.id}" data-reward="${reward.id}"><strong>${m.name}</strong><div class="muted">${m.description}</div></button>`).join('')}
      </div>
      <div id="hard-targets" class="choice-grid hidden">
        ${others.map((p) => `<button class="choice" data-hard-target="${p.id}">Cible : ${p.name}</button>`).join('')}
      </div>
    `, reward.id);
  }
}

function openSettings() {
  const scanGames = state.scan?.games || state.bootstrap.settings.lastScan?.games || [];
  openModal(`
    <h2>Paramètres</h2>
    <label>Pseudo <input id="settings-name" value="${state.settings.playerName || ''}" maxlength="18" /></label>
    <div class="game-grid">
      ${scanGames.map((game) => `
        <label class="game-card">
          <span>${game.name}</span>
          <input type="checkbox" data-set-game="${game.id}" ${game.type === 'web' || ownedIds().includes(game.id) ? 'checked' : ''} ${game.type === 'web' ? 'disabled' : ''} />
        </label>
      `).join('')}
    </div>
    <div class="row">
      <button class="btn ghost" id="settings-rescan">Rescanner</button>
      <button class="btn primary" id="settings-save">Enregistrer</button>
    </div>
  `);
}

async function installBrowserPreview() {
  if (window.pain) return;
  let catalog = [];
  try {
    const res = await fetch('../data/games.json');
    catalog = (await res.json()).games;
  } catch {
    catalog = [];
  }
  const games = catalog.map((g) => ({
    id: g.id,
    name: g.name,
    type: g.type,
    detected: g.type === 'web' || g.id === 'minecraft',
    owned: g.type === 'web' || g.id === 'minecraft'
  }));
  window.pain = {
    getBootstrap: async () => ({
      settings: { playerName: 'Joueur', firstLaunchDone: false, ownedGames: games.filter((g) => g.owned).map((g) => g.id), lastScan: { games } },
      games: catalog,
      platform: 'linux'
    }),
    saveSettings: async (s) => s,
    scanGames: async () => ({ games }),
    launchGame: async () => true,
    hostGame: async () => ({ port: 27182, urlHint: '127.0.0.1:27182', roomCode: 'PAIN-TEST' }),
    stopHost: async () => true,
    resolveJoin: async (input) => {
      if (!input.includes(':')) throw new Error('Utilise le format IP:port');
      return { address: input, code: null };
    },
    copyText: async (text) => navigator.clipboard?.writeText(text),
    resetMalus: async () => true,
    applyMalus: async () => true,
    syncMalus: async () => true,
    setOverlayInteractive: () => {},
    updateOverlayHud: () => {},
    setOverlayVisible: () => {},
    on: () => () => {}
  };
}

async function boot() {
  await installBrowserPreview();
  state.bootstrap = await window.pain.getBootstrap();
  state.settings = state.bootstrap.settings;
  state.scan = state.settings.lastScan;
  $('host-name').value = state.settings.playerName || 'Joueur';
  $('join-name').value = state.settings.playerName || 'Joueur';
  renderScan();
  show(state.settings.firstLaunchDone ? 'home' : 'setup');
}

$('btn-rescan').onclick = async () => {
  state.scan = await window.pain.scanGames();
  state.settings = { ...state.settings, ownedGames: state.scan.games.filter((g) => g.owned).map((g) => g.id), lastScan: state.scan };
  renderScan();
};
$('btn-setup-done').onclick = async () => {
  const owned = collectOwnedFromUi();
  state.settings = await window.pain.saveSettings({ ...state.settings, ownedGames: owned, firstLaunchDone: true, lastScan: state.scan });
  show('home');
};
$('btn-settings').onclick = openSettings;
$('btn-reset').onclick = async () => {
  await window.pain.resetMalus();
};

$('btn-host').onclick = async () => {
  try {
    state.settings.playerName = $('host-name').value.trim() || 'Hôte';
    await window.pain.saveSettings(state.settings);
    const info = await window.pain.hostGame();
    state.hosting = true;
    state.joinCode = null;
    state.game = null;
    state.server = info;
    await connect(`ws://127.0.0.1:${info.port}`);
    show('lobby');
  } catch (error) {
    toast(cleanError(error, 'Impossible d\'héberger.'));
  }
};

$('btn-join').onclick = async () => {
  const button = $('btn-join');
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = 'Connexion…';
  try {
    const target = await window.pain.resolveJoin($('join-address').value);
    if (target.error) throw new Error(target.error);
    state.settings.playerName = $('join-name').value.trim() || 'Joueur';
    await window.pain.saveSettings(state.settings);
    state.joinCode = target.code;
    state.game = null;
    await connect(`ws://${target.address}`);
    show('lobby');
  } catch (error) {
    toast(cleanError(error, 'Impossible de rejoindre.'));
  } finally {
    button.disabled = false;
    button.textContent = 'Rejoindre';
  }
};
$('join-address').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') $('btn-join').click();
});
$('btn-copy-code').onclick = async () => {
  if (!state.server?.roomCode) return;
  await window.pain.copyText(state.server.roomCode);
  toast(`Code ${state.server.roomCode} copié.`);
};

$('btn-start').onclick = () => send({ type: 'start' });
async function leaveRoom() {
  const socket = state.socket;
  state.socket = null;
  socket?.close();
  state.game = null;
  state.joinCode = null;
  state.overlayVisible = false;
  window.pain.setOverlayVisible(false);
  window.pain.syncMalus([]);
  closeModal();
  show('home');
  if (state.hosting) {
    state.hosting = false;
    await window.pain.stopHost();
  }
}
$('btn-leave').onclick = leaveRoom;
$('btn-back-home').onclick = leaveRoom;
$('btn-reroll').onclick = () => send({ type: 'reroll' });
$('btn-validate').onclick = () => send({ type: 'validate' });
$('btn-cancel').onclick = () => send({ type: 'cancel_challenge' });

document.body.addEventListener('click', async (event) => {
  const start = event.target.closest('[data-start]');
  if (start) send({ type: 'start_challenge', slotIndex: Number(start.dataset.start) });

  const contest = event.target.closest('[data-contest]');
  if (contest) send({ type: 'contest', validationId: contest.dataset.contest, oppose: contest.dataset.oppose === '1' });

  const clear = event.target.closest('[data-clear]');
  if (clear) send({ type: 'clear_malus', instanceId: clear.dataset.clear });

  const medium = event.target.closest('[data-medium]');
  if (medium) {
    const payload = medium.dataset.medium === 'choose_target'
      ? { targetId: medium.dataset.target }
      : { bannedMalusId: medium.dataset.ban };
    send({ type: 'reward_medium', rewardId: medium.dataset.reward, mode: medium.dataset.medium, payload });
    closeModal();
  }

  const hardMalus = event.target.closest('[data-hard-malus]');
  if (hardMalus) {
    document.querySelectorAll('[data-hard-malus]').forEach((el) => el.classList.toggle('selected', el === hardMalus));
    $('modal').dataset.hardMalus = hardMalus.dataset.hardMalus;
    $('modal').dataset.reward = hardMalus.dataset.reward;
    $('hard-targets').classList.remove('hidden');
  }
  const hardTarget = event.target.closest('[data-hard-target]');
  if (hardTarget) {
    send({
      type: 'reward_hard',
      rewardId: $('modal').dataset.reward,
      malusId: $('modal').dataset.hardMalus,
      targetId: hardTarget.dataset.hardTarget
    });
    closeModal();
  }

  if (event.target.id === 'settings-save') {
    const name = $('settings-name').value.trim() || 'Joueur';
    const owned = [...document.querySelectorAll('[data-set-game]')].filter((b) => b.checked || b.disabled).map((b) => b.dataset.setGame);
    state.settings = await window.pain.saveSettings({ ...state.settings, playerName: name, ownedGames: owned });
    $('host-name').value = name;
    $('join-name').value = name;
    if (state.socket) send({ type: 'owned', ownedGames: owned });
    closeModal();
  }
  if (event.target.id === 'settings-rescan') {
    state.scan = await window.pain.scanGames();
    state.settings.lastScan = state.scan;
    openSettings();
  }
});

setInterval(() => {
  if (state.game?.phase === 'playing') renderGame();
}, 500);

boot().then(() => {
  window.pain.on('malus:received', (malus) => toast(`Malus reçu : ${malus.name}`));
  window.pain.on('malus:reset', () => {
    send({ type: 'reset_malus' });
    toast('Malus reset.');
  });
}).catch((error) => {
  toast(error.message || String(error));
});
