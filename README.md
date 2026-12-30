# Link our PAIN

Battle Royale Multi-Jeux pour 2 à 4 joueurs. Chaque joueur commence avec **10:00**. On survit en validant des défis, on gagne du temps, et on envoie des malus. Le dernier survivant gagne.

## Installation

Prérequis : [Node.js](https://nodejs.org/) 18+ et npm.

```bash
npm install
npm start
```

Si `npm install` n'a pas téléchargé le binaire Electron (scripts d'install bloqués) :

```bash
node node_modules/electron/install.js
npm start
```

L'application ouvre la fenêtre principale et un overlay transparent toujours au-dessus des autres jeux.

### Linux

Outils utiles pour les malus système (sinon fallback overlay) :

```bash
# Arch / Omarchy
sudo pacman -S xorg-xrandr xdotool libpulse brightnessctl
```

Wayland / Hyprland : la rotation d'écran passe par `hyprctl`. Certains malus souris n'existent qu'en X11 ; dans ce cas l'overlay prend le relais.

### Windows

Les malus système utilisent PowerShell et les API d'affichage. Si une commande échoue, l'overlay visuel s'applique à la place.

## Jouer en LAN

1. Au premier lancement, l'app scanne Steam et les dossiers classiques, puis tu coches tes jeux PC.
2. Un joueur clique **Créer un salon** et communique son **IP:port** (ou le code `PAIN-...`).
3. Les autres cliquent **Rejoindre** avec `IP:port`.
4. L'hôte lance la partie dès qu'il y a 2 à 4 joueurs.

Les jeux web (Lichess, TETR.IO, OpenGuessr, Krillion, Minellion, etc.) sont toujours disponibles et s'ouvrent dans le navigateur.

## Règles rapides

- Timer de survie visible en permanence. À `00:00`, élimination.
- Tableau commun : 1 défi Facile, 1 Moyen, 1 Difficile, sur 3 jeux différents.
- Si tu ne possèdes pas un jeu PC affiché, tu vois un défi de remplacement.
- **Commencer** verrouille le jeu pour tout le monde.
- **Annuler** : pas de pénalité, cooldown 30s, le jeu est libéré.
- **Reroll** : −30s, rafraîchit les défis non pris.
- Validation à l'honneur. Les autres peuvent **Contester**. Majorité contre = temps retiré.
- Facile : +2:30. Toutes les 2 faciles, tu peux retirer 1 malus sur toi.
- Moyen : +10:00, 3 malus, tu choisis la cible **ou** tu bannis 1 malus.
- Difficile : +15:00, tu choisis le malus **et** la cible.
- Ces temps s'appliquent à tous les jeux, même si un fichier de défis indique autre chose.

## Sécurité

- Bouton **Reset Malus** et raccourci **F8**.
- À la fermeture, l'app restaure rotation, luminosité, souris et volume.

## Données remplaçables

Tu pourras remplacer plus tard :

- `src/data/challenges.json` — défis (`gameId`, `difficulty`: `easy|medium|hard`, `title`)
- `src/data/malus.json` — 100 malus (`id`, `name`, `category`, `intensity`, `durationMs`, `stack`, `description`)
- `src/data/games.json` — catalogue des jeux

Tant que les `id` de jeux restent les mêmes, le moteur recharge ces fichiers au démarrage.

## Structure

```
src/main/           Electron (fenêtre, overlay, IPC)
src/server/         Serveur WebSocket + moteur de règles
src/scanner/        Détection Steam / dossiers
src/malus/          Application et restauration des malus
src/launcher/       Lancement Steam / web / Minecraft
src/renderer/       Interface principale
src/overlay/        Overlay click-through
src/data/           JSON jeux, défis, malus
```

## Tests

```bash
npm test
```

## Build

```bash
npm run dist:linux
npm run dist:win
```
