# Test de la release Link our PAIN

À donner tel quel à l'agent qui teste le fichier téléchargé. Il doit répondre avec le modèle de rapport en bas, sans rien inventer.

Release : https://github.com/ImAZEre/Link-our-PAIN/releases/tag/v1.0.1

## Fichiers

- Linux : `LinkOurPAIN-1.0.1-linux-x86_64.AppImage` ou `LinkOurPAIN-1.0.1-linux-amd64.deb`
- Windows : `LinkOurPAIN-1.0.1-win-setup.exe` ou `LinkOurPAIN-1.0.1-win-portable.exe`

## Règles

- Tester le fichier téléchargé, pas le dépôt source.
- Ne pas modifier le système, sauf si une étape le demande.
- Si une étape échoue, noter le message exact et continuer les étapes suivantes quand c'est possible.
- À la fin, fermer l'application et vérifier que la souris, l'écran et le volume sont revenus à la normale.
- Le bouton **Reset Malus** ou **F8** doit toujours pouvoir tout arrêter.

## Linux

1. Télécharger l'AppImage, puis :

```bash
chmod +x LinkOurPAIN-1.0.1-linux-x86_64.AppImage
./LinkOurPAIN-1.0.1-linux-x86_64.AppImage
```

2. La fenêtre **Link our PAIN** s'ouvre. Au premier lancement, l'écran de scan des jeux apparaît. Cliquer **Continuer**.
3. Dans **Rejoindre**, saisir `PAIN-12` puis **Rejoindre**. Le message doit être `Code salon invalide. Vérifie les caractères.`
4. Dans **Héberger**, pseudo `Test`, puis **Créer un salon**. Noter le code `PAIN-XXXX-XXXX` et l'adresse IP.
5. Cliquer **Copier**. Le presse-papiers doit contenir le même code.
6. Ouvrir une seconde copie de l'application, ou demander à un second joueur sur le même réseau de saisir ce code et de rejoindre. Les deux pseudos apparaissent dans le salon.
7. L'hôte clique **Lancer la partie**. Un bandeau avec les chronos apparaît en haut de l'écran, par-dessus les autres fenêtres. Les clics doivent encore atteindre le jeu ou le bureau, sauf sur le bouton **Reset Malus**.
8. Jouer un défi facile jusqu'à la validation, ou au minimum vérifier que **Commencer** lance un jeu et que le chrono descend.
9. Pendant la partie, cliquer **Reset Malus**. Le bandeau reste, aucun effet ne doit rester bloqué.
10. Fermer l'application. Aucune fenêtre `PAIN Overlay` ne doit rester. Sous Hyprland :

```bash
hyprctl getoption decoration:screen_shader
hyprctl getoption input:rotation
hyprctl clients | grep -E 'PAIN Overlay|Link our PAIN' || true
```

Le shader doit être vide, la rotation à `0`, et aucune fenêtre de l'application ne doit rester.

## Windows

1. Lancer le portable, ou installer puis lancer.
2. Refaire les étapes 2 à 10. Pour l'étape 10, vérifier à l'œil que l'écran n'est pas tourné, que les couleurs sont normales, que la souris bouge normalement et que le son n'est pas coupé.

## Rapport à renvoyer

```text
Système :
Fichier testé :
1 lancement :
2 premier écran :
3 code invalide :
4 code salon et IP :
5 copie :
6 second joueur :
7 overlay et chronos :
8 défi ou chrono :
9 reset :
10 fermeture et restauration :
Bugs :
```
