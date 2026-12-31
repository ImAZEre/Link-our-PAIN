# Link our PAIN

Battle Royale multi-jeux pour 2 à 4 joueurs, sur Windows et Linux. Chaque joueur commence avec **10:00** au compteur. Réussis des défis dans différents jeux pour gagner du temps et envoie des malus à tes adversaires : canards à l'écran, souris inversée, klaxon, écran retourné… Le dernier survivant gagne.

Au programme : **363 défis** sur **15 jeux** et **98 malus**.

## Installation

Télécharge la dernière version depuis la [page des releases](https://github.com/ImAZEre/Link-our-PAIN/releases/latest).

| Système | Fichier | Lancement |
| --- | --- | --- |
| Windows 10/11 | `LinkOurPAIN-*-win-setup.exe` | Installeur classique |
| Windows 10/11 | `LinkOurPAIN-*-win-portable.exe` | Se lance sans installation |
| Linux | `LinkOurPAIN-*.AppImage` | `chmod +x LinkOurPAIN-*.AppImage && ./LinkOurPAIN-*.AppImage` |
| Debian / Ubuntu | `LinkOurPAIN-*.deb` | `sudo apt install ./LinkOurPAIN-*.deb` |

L'application n'est pas signée : Windows SmartScreen peut afficher un avertissement. Clique sur **Informations complémentaires**, puis **Exécuter quand même**.

## Lancer une partie

1. Au premier lancement, l'application cherche les jeux installés (Steam et dossiers habituels). Coche ceux que tu possèdes. Tu peux modifier ce choix plus tard dans **Paramètres**.
2. Un joueur saisit son pseudo et clique sur **Créer un salon**.
3. Il partage le code du salon, de la forme `PAIN-XXXX-XXXX`. Le bouton **Copier** le met dans le presse-papiers.
4. Les autres saisissent ce code dans **Rejoindre**, puis appuient sur Entrée.
5. L'hôte clique sur **Lancer la partie** dès que 2 joueurs sont présents (4 maximum).

Le code contient l'adresse locale de l'hôte : les joueurs doivent être sur le même réseau. Pour jouer à distance, utilisez un VPN comme Tailscale, ZeroTier ou Radmin VPN et partagez le code correspondant, affiché sous **Autres réseaux**. Le champ accepte aussi une adresse `IP` ou `IP:port`.

Si la connexion échoue, autorise l'application dans le pare-feu de l'hôte (port TCP 27182, ou l'un des sept suivants s'il est occupé).

## Règles

- Ton temps s'écoule en continu. À `00:00`, tu es éliminé.
- Le tableau commun propose un défi facile, un moyen et un difficile, sur trois jeux différents.
- Si tu ne possèdes pas le jeu affiché, tu reçois un défi de remplacement de même difficulté.
- **Commencer** lance le jeu et le verrouille pour les autres joueurs.
- **Annuler** est possible après 30 secondes, sans pénalité.
- **Reroll** coûte 30 secondes et renouvelle le tableau.
- **Valider** termine le défi tout de suite : le temps est ajouté, et pour un défi moyen ou difficile le choix du malus s’ouvre immédiatement.
- Les autres ont 20 secondes pour contester. Si personne ne fait rien, la validation est acceptée.
- Si la majorité conteste, le temps est repris et le malus envoyé est annulé.

| Difficulté | Temps gagné | Bonus |
| --- | --- | --- |
| Facile | +2:30 | Tous les 2 défis, tu peux retirer un malus qui te touche |
| Moyen | +10:00 | 3 malus moyens sont tirés. Tu choisis la cible (malus au hasard) ou tu en bannis un (cible au hasard) |
| Difficile | +15:00 | 3 malus lourds sont tirés. Tu choisis le malus et la cible |

Ces récompenses sont les mêmes pour tous les jeux.

## Jeux

- **PC** : Minecraft, Portal 1, Cuphead, Plague Inc., Stardew Valley, Hollow Knight, Undertale.
- **Web** (toujours disponibles) : Échecs (chess.com), Dames (lidraughts.org), Google Snake, Tetris sur TETR.IO, OpenGuessr, OpenFront, Krillion.io, Minellion.io.

Tetris n'apparaît que dans les défis faciles.

## Malus

Les malus durent de 15 à 60 secondes et se répartissent en quatre familles : effets visuels, souris et clavier, sons, et réglages système. Selon le malus, en recevoir un deuxième identique renforce l'effet, relance sa durée ou l'annule.

Pendant la partie, un bandeau affiche les chronos par-dessus les autres fenêtres. Les jeux en plein écran exclusif peuvent le masquer : préfère le mode fenêtré sans bordure.

### Compatibilité

| Effets | Windows | Hyprland | X11 | Autres Wayland (GNOME, KDE…) |
| --- | --- | --- | --- | --- |
| Visuels et sons | Oui | Oui | Oui | Oui |
| Déplacement de la souris | Oui | Oui | Avec `xdotool` | Partiel, avec `/dev/uinput` |
| Souris inversée | Oui | Oui | Avec `xdotool` | Non |
| Vitesse et clics inversés | Oui | Oui | Avec `xdotool` / `xmodmap` | GNOME uniquement |
| Molette, clic fantôme, Verr. Maj | Oui | Avec `/dev/uinput` | Avec `xdotool` | Avec `/dev/uinput` |
| Rotation de l'écran | Oui | Oui | Avec `xrandr` | Non |
| Filtres de couleur | Oui | Oui | Teinte de remplacement | Teinte de remplacement |
| Flou, miroir, secousses | Effet de remplacement | Oui | Effet de remplacement | Effet de remplacement |
| Volume et sourdine | Oui | Oui | Oui | Oui |

Quand un effet système n'est pas disponible, l'application affiche un équivalent visuel ou indique que le malus n'est pas pris en charge. Sur les autres bureaux Wayland, le compositeur décide aussi de la position de l'overlay.

### Linux

Outils recommandés :

```bash
# Arch / Omarchy
sudo pacman -S --needed libpulse brightnessctl python xdotool xorg-xrandr xorg-xmodmap
# Debian / Ubuntu
sudo apt install pulseaudio-utils brightnessctl python3 xdotool x11-xserver-utils
```

Pour les malus qui passent par une souris virtuelle, ton utilisateur doit pouvoir écrire dans `/dev/uinput` (c'est souvent déjà le cas avec Steam) :

```bash
echo 'KERNEL=="uinput", SUBSYSTEM=="misc", TAG+="uaccess", OPTIONS+="static_node=uinput"' | sudo tee /etc/udev/rules.d/60-link-our-pain-uinput.rules
echo uinput | sudo tee /etc/modules-load.d/uinput.conf
```

Redémarre ensuite la session. Sur Hyprland, l'application passe par XWayland pour que les clics traversent l'overlay, et ne modifie aucun fichier de ta configuration.

### Windows

Les effets système utilisent un petit programme PowerShell intégré, lancé avec l'application. La luminosité ne peut être modifiée que sur les écrans qui le permettent (surtout les portables).

## Arrêter les malus

- **F8** pendant une partie, ou le bouton **Reset Malus**, retire immédiatement tous tes malus. Sur GNOME et KDE en Wayland, le raccourci global peut ne pas répondre : utilise le bouton.
- À la fin de chaque malus, en fin de partie et à la fermeture, l'application rétablit les réglages qu'elle a modifiés.
- Sur Windows et Hyprland (0.55 ou plus récent), les réglages sont aussi rétablis si l'application plante.

Le malus « Clavier mécanique géant » détecte seulement qu'une touche est pressée. Il ne lit et n'enregistre jamais laquelle.

## Développement

Prérequis : [Node.js](https://nodejs.org/) 20 ou plus récent.

```bash
npm install
npm start          # lancer l'application
npm test           # lancer les tests
npm run dist:linux # AppImage et .deb dans dist/
npm run dist:win   # installeur et version portable dans dist/
```

Si le binaire Electron manque après l'installation : `node node_modules/electron/install.js`.

Pour publier une version, mets à jour `version` dans `package.json` et les notes dans `.github/RELEASE_NOTES.md`, puis pousse un tag `vX.Y.Z`. GitHub Actions compile les versions Windows et Linux et crée la release.

### Données

- `src/data/games.json` : catalogue des jeux.
- `src/data/challenges.json` : défis (`id`, `gameId`, `difficulty` parmi `easy`, `medium`, `hard`, `title`). `node scripts/merge-user-challenges.js <fichier>` remplace les défis d'un jeu à partir d'un lot comme `scripts/user-challenges-batch1.json`.
- `src/data/malus.json` : malus, généré par `node scripts/generate-malus.js`. Chaque `id` doit avoir un effet dans `src/overlay/overlay.js` ou `src/malus/`.
- `src/shared/constants.js` : durée de départ, récompenses et coûts.

### Structure

```
src/main/       Fenêtres Electron, overlay, IPC
src/server/     Serveur WebSocket et règles du jeu
src/shared/     Constantes et codes de salon
src/malus/      Effets souris et système (Windows, Hyprland, X11)
src/overlay/    Effets visuels et sons
src/renderer/   Interface principale
src/scanner/    Détection des jeux installés
src/launcher/   Lancement des jeux
src/data/       Jeux, défis et malus
scripts/        Génération des données et des sons
tests/          Tests automatisés
```

## Crédits

Les bruitages proviennent de [Freesound](https://freesound.org) sous licence CC0. Les voix ont été générées avec [Piper](https://github.com/OHF-Voice/piper1-gpl) et la voix `fr_FR-siwis-medium`. Le détail est dans [`src/overlay/sounds/CREDITS.md`](src/overlay/sounds/CREDITS.md).
