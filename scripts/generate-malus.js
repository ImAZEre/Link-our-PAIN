#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const rows = [
  ['duck_walk', 'Canard promeneur', 'overlay', 'medium', 45, 'intensity', 'Un canard animé traverse lentement l\'écran en faisant coin-coin et gêne la vue.'],
  ['fake_popup', 'Pubs de 2005', 'overlay', 'medium', 40, 'intensity', 'Des fausses fenêtres pop-up publicitaires apparaissent toutes les 8 secondes (fermables en cliquant).'],
  ['blur_light', 'Brouillard léger', 'overlay', 'medium', 35, 'intensity', 'Un léger flou gaussien recouvre tout l\'écran.'],
  ['confetti', 'Pluie de confettis', 'overlay', 'medium', 30, 'intensity', 'Une pluie dense de confettis colorés tombe sur tout l\'écran.'],
  ['dead_pixels', 'Pixels morts', 'overlay', 'medium', 60, 'intensity', '50 gros pixels noirs/verts clignotants apparaissent aléatoirement sur l\'écran.'],
  ['screen_fly', 'Mouche sur l\'écran', 'overlay', 'medium', 50, 'intensity', 'Une mouche réaliste bourdonne et se déplace de façon erratique sur l\'écran.'],
  ['sepia', 'Filtre Sépia', 'overlay', 'medium', 60, 'refresh', 'Un filtre vieux film sépia avec rayures recouvre l\'écran.'],
  ['screen_crack', 'Écran fissuré', 'overlay', 'medium', 60, 'refresh', 'Un overlay de vitre brisée très réaliste masque partiellement la visibilité.'],
  ['vignette_dark', 'Vignette sombre', 'overlay', 'medium', 45, 'intensity', 'Les bords de l\'écran deviennent très sombres (effet tunnel léger).'],
  ['fake_update', 'Fausse mise à jour Windows', 'overlay', 'heavy', 25, 'refresh', 'Un écran bleu/noir « Mise à jour en cours 98% » opaque à 85% recouvre l\'écran.'],
  ['tunnel_extreme', 'Vision Tunnel Extrême', 'overlay', 'heavy', 40, 'refresh', 'Seul un petit cercle autour de la souris reste visible, le reste est noir.'],
  ['flashbang', 'Flashbang', 'overlay', 'heavy', 15, 'intensity', 'L\'écran devient tout blanc avec un sifflement aigu, puis revient progressivement.'],
  ['blur_heavy', 'Brouillard épais', 'overlay', 'heavy', 35, 'intensity', 'Un flou gaussien très fort rend les petits textes presque illisibles.'],
  ['mirror_screen', 'Effet Miroir Horizontal', 'overlay', 'heavy', 45, 'toggle', 'L\'affichage est inversé gauche/droite (2x annule l\'effet).'],
  ['strobe_soft', 'Stroboscope doux', 'overlay', 'medium', 25, 'refresh', 'Un léger filtre de couleur change de teinte toutes les 2 secondes.'],
  ['rain_drops', 'Gouttes de pluie', 'overlay', 'medium', 50, 'intensity', 'De grosses gouttes d\'eau coulent sur l\'écran comme sur un pare-brise.'],
  ['fake_bsod', 'Faux BSOD partiel', 'overlay', 'heavy', 20, 'refresh', 'Un faux écran bleu de plantage s\'affiche au centre sur 60% de l\'écran.'],
  ['coffee_stain', 'Tache de café', 'overlay', 'medium', 60, 'intensity', 'Une grosse tache marron semi-transparente reste collée au milieu de l\'écran.'],
  ['quake_zoom', 'Zoom 120% instable', 'overlay', 'heavy', 35, 'refresh', 'L\'écran tremble légèrement comme lors d\'un tremblement de terre.'],
  ['breaking_news', 'Bandeau Breaking News', 'overlay', 'medium', 45, 'intensity', 'Un énorme bandeau d\'infos défilant masque le bas de l\'écran.'],
  ['sleeping_cat', 'Chat qui dort', 'overlay', 'medium', 50, 'intensity', 'Un gros chat animé s\'installe au centre-bas de l\'écran et remue la queue.'],
  ['invert_colors', 'Mode Négatif', 'overlay', 'heavy', 45, 'toggle', 'Toutes les couleurs affichées sont inversées en négatif (2x remet normal).'],
  ['static_noise', 'Neige télévisée', 'overlay', 'heavy', 30, 'intensity', 'Un grain de neige TV semi-transparent perturbe toute l\'image.'],
  ['infinite_load', 'Faux chargement infini', 'overlay', 'medium', 45, 'intensity', 'Un gros icône de chargement tourne en plein milieu du viseur/centre.'],
  ['meme_rain', 'Pluie de mèmes', 'overlay', 'heavy', 35, 'intensity', 'Des images de mèmes rebondissent façon logo DVD partout sur l\'écran.'],
  ['bad_3d', 'Lunettes 3D ratées', 'overlay', 'medium', 45, 'refresh', 'Un décalage chromatique rouge/cyan donne une impression de flou 3D.'],
  ['red_curtain', 'Rideau qui tombe', 'overlay', 'heavy', 30, 'refresh', 'La moitié supérieure de l\'écran est masquée par un rideau rouge.'],
  ['fake_twitch', 'Faux chat Twitch', 'overlay', 'medium', 45, 'intensity', 'Un faux chat qui spamme des messages recouvre le tiers droit de l\'écran.'],
  ['gameboy', 'Mode GameBoy', 'overlay', 'medium', 50, 'refresh', 'Un filtre vert monochrome pixelisé recouvre l\'écran.'],
  ['giant_target', 'Cible géante', 'overlay', 'medium', 45, 'refresh', 'Une grille rouge opaque à 30% quadrille entièrement l\'écran.'],

  ['duck_steal_cursor', 'Canard voleur de souris', 'input', 'heavy', 50, 'intensity', 'Toutes les 12 secondes, un canard attrape ton curseur et le tire vers un bord de l\'écran.'],
  ['invert_mouse_axes', 'Souris inversée (X & Y)', 'input', 'heavy', 40, 'toggle', 'Les mouvements de la souris sont totalement inversés (2x remet à l\'endroit).'],
  ['invert_mouse_x', 'Axe X inversé', 'input', 'medium', 45, 'toggle', 'Gauche et droite de la souris sont inversés (2x annule).'],
  ['invert_mouse_y', 'Axe Y inversé', 'input', 'medium', 45, 'toggle', 'Haut et bas de la souris sont inversés (2x annule).'],
  ['swap_mouse_buttons', 'Clics inversés', 'input', 'heavy', 45, 'toggle', 'Le clic gauche et le clic droit sont échangés (2x remet normal).'],
  ['cursor_teleport', 'Micro-téléportation', 'input', 'medium', 45, 'intensity', 'Toutes les 5 secondes, le curseur se téléporte de 80 pixels dans une direction aléatoire.'],
  ['drunk_cursor', 'Curseur ivre', 'input', 'medium', 45, 'intensity', 'Le curseur oscille légèrement en permanence comme s\'il avait bu.'],
  ['giant_cursor', 'Curseur géant', 'input', 'medium', 50, 'refresh', 'Un faux curseur 5x trop gros suit ta souris et cache où tu cliques.'],
  ['invisible_cursor', 'Curseur invisible', 'input', 'heavy', 30, 'refresh', 'Le curseur de la souris est masqué (ou recouvert d\'un leurre immobile).'],
  ['snail_mouse', 'Souris escargot', 'input', 'medium', 40, 'refresh', 'La sensibilité de la souris est fortement réduite.'],
  ['hyper_mouse', 'Souris hyperactive', 'input', 'heavy', 35, 'refresh', 'La sensibilité de la souris est multipliée par 3.'],
  ['corner_magnet', 'Aimant de bordure', 'input', 'heavy', 40, 'refresh', 'Le curseur est doucement attiré vers le coin supérieur gauche en continu.'],
  ['force_double_click', 'Double-clic forcé', 'input', 'medium', 40, 'refresh', 'Chaque clic gauche déclenche un double-clic automatique.'],
  ['crazy_wheel', 'Molette folle', 'input', 'medium', 45, 'intensity', 'La molette de la souris défile aléatoirement vers le haut ou le bas toutes les 6s.'],
  ['cursor_freeze', 'Pause forcée du curseur', 'input', 'heavy', 35, 'intensity', 'Toutes les 8 secondes, la souris se fige pendant 1,5 seconde.'],
  ['space_capricious', 'Clavier capricieux (Espace)', 'input', 'heavy', 35, 'refresh', 'La touche Espace a 30% de chance de ne pas s\'activer ou de s\'activer deux fois.'],
  ['caps_chaos', 'Majuscules forcées', 'input', 'medium', 45, 'refresh', 'Le verrouillage majuscule s\'active et se désactive aléatoirement.'],
  ['cursor_clones', 'Clones de curseur', 'input', 'medium', 45, 'intensity', '8 faux curseurs bougent en miroir autour de ton vrai curseur.'],
  ['mouse_gravity', 'Gravité sur la souris', 'input', 'medium', 45, 'intensity', 'Ton curseur tombe lentement vers le bas de l\'écran si tu ne le remontes pas.'],
  ['mouse_lag', 'Délai de souris', 'input', 'heavy', 30, 'refresh', 'Un léger décalage s\'ajoute aux déplacements du curseur.'],
  ['bounce_mouse', 'Souris rebondissante', 'input', 'medium', 45, 'refresh', 'Quand le curseur touche un bord de l\'écran, il rebondit vers le centre.'],
  ['ghost_click', 'Clic fantôme', 'input', 'heavy', 40, 'intensity', 'Un clic droit aléatoire est envoyé toutes les 10 secondes.'],
  ['cursor_trail', 'Traînée aveuglante', 'input', 'medium', 45, 'intensity', 'Ta souris laisse une épaisse traînée fluo qui met 3 secondes à disparaître.'],
  ['fake_alt_tab', 'Touche Alt-Tab farceuse', 'input', 'heavy', 25, 'refresh', 'Une fois pendant la durée, la fenêtre de l\'app passe au premier plan pendant 2s.'],
  ['forbidden_zone', 'Zone interdite', 'input', 'heavy', 40, 'refresh', 'Une zone circulaire rouge au centre repousse ton curseur si tu essaies d\'y entrer.'],

  ['creeper_hiss', 'Sifflement de Creeper', 'audio', 'medium', 60, 'intensity', 'Un bruit de Creeper prêt à exploser se joue aléatoirement toutes les 12-20s.'],
  ['elevator_music', 'Musique d\'ascenseur', 'audio', 'medium', 60, 'refresh', 'Une musique d\'ascenseur très répétitive tourne en boucle par-dessus ton jeu.'],
  ['fake_discord', 'Fausses notifs Discord', 'audio', 'medium', 60, 'intensity', 'Des sons de ping Discord (et d\'appel entrant) se jouent à intervalles aléatoires.'],
  ['volume_yoyo', 'Volume yo-yo', 'audio', 'heavy', 45, 'refresh', 'Le volume de l\'application/système monte et descend en permanence.'],
  ['ghost_steps', 'Bruits de pas fantômes', 'audio', 'medium', 50, 'intensity', 'Des bruits de pas réalistes gauche/droite créent la paranoïa.'],
  ['mlg_horn', 'Klaxon MLG', 'audio', 'medium', 45, 'intensity', 'Un gros coup de klaxon retentit toutes les 15 secondes.'],
  ['low_battery_beep', 'Bip de batterie faible', 'audio', 'medium', 60, 'intensity', 'Un bip agaçant de détecteur de fumée retentit toutes les 8 secondes.'],
  ['mock_laugh', 'Rire moqueur', 'audio', 'medium', 50, 'intensity', 'Un rire de dessin animé éclate dès que tu bouges vite la souris.'],
  ['mosquito', 'Moustique à l\'oreille', 'audio', 'medium', 45, 'intensity', 'Un bourdonnement de moustique passe de l\'oreille gauche à l\'oreille droite.'],
  ['usb_unplug', 'Fausse déconnexion USB', 'audio', 'medium', 50, 'intensity', 'Le son de périphérique USB débranché se joue toutes les 10 secondes.'],
  ['alarm_siren', 'Sirène d\'alarme', 'audio', 'heavy', 30, 'refresh', 'Une alarme de bunker résonne en fond pendant 30 secondes.'],
  ['full_mute', 'Sourdine totale', 'audio', 'heavy', 40, 'refresh', 'Le son du système est coupé (mute) temporairement.'],
  ['bad_flute', 'Flûte ratée', 'audio', 'medium', 50, 'refresh', 'Une reprise catastrophique à la flûte à bec joue en fond.'],
  ['loud_keyboard', 'Clavier mécanique géant', 'audio', 'medium', 50, 'refresh', 'Chaque frappe de touche déclenche un bruit assourdissant de machine à écrire.'],
  ['commentator', 'Voix de commentateur', 'audio', 'medium', 45, 'intensity', 'Des commentaires stressants générés en TTS te pressent de te dépêcher.'],
  ['bomb_tick', 'Compte à rebours stressant', 'audio', 'medium', 45, 'refresh', 'Un tic-tac de bombe qui accélère joue en continu.'],
  ['glass_break', 'Bruit de verre brisé', 'audio', 'medium', 45, 'intensity', 'Un bruit soudain de vitre cassée retentit aléatoirement.'],
  ['door_knock', 'Toque à la porte', 'audio', 'medium', 60, 'intensity', 'Un bruit de quelqu\'un qui frappe à une porte en bois (en stéréo).'],
  ['baby_cry', 'Bébé qui pleure', 'audio', 'heavy', 35, 'refresh', 'Des pleurs de bébé en boucle mettent tes nerfs à rude épreuve.'],
  ['alarm_clock', 'Sonnerie de réveil', 'audio', 'heavy', 30, 'refresh', 'Une sonnerie stridente de réveil matin sonne par intermittence.'],
  ['angry_ducks', 'Bruits de canards en furie', 'audio', 'medium', 45, 'intensity', 'Une dizaine de canards caquettent en stéréo autour de toi.'],
  ['mic_static', 'Grésillement micro', 'audio', 'medium', 45, 'refresh', 'Un bruit blanc/grésillement radio perturbe l\'écoute.'],
  ['slow_clap', 'Applaudissements sarcastiques', 'audio', 'medium', 50, 'intensity', 'Une foule applaudit lentement toutes les 12 secondes.'],
  ['ref_whistle', 'Sifflet d\'arbitre', 'audio', 'medium', 45, 'intensity', 'Un coup de sifflet strident retentit à des moments imprévisibles.'],
  ['wrong_count', 'Voix qui compte faux', 'audio', 'medium', 45, 'refresh', 'Une voix lit des chiffres aléatoires à haute voix pour casser ta concentration.'],

  ['rotate_180', 'Écran retourné 180°', 'system', 'heavy', 45, 'toggle', 'Pivote l\'affichage système à 180° (2x remet l\'écran à l\'endroit ; fallback overlay).'],
  ['rotate_90_right', 'Rotation 90° droite', 'system', 'heavy', 35, 'intensity', 'Pivote l\'affichage de 90° vers la droite (fallback overlay).'],
  ['rotate_90_left', 'Rotation 90° gauche', 'system', 'heavy', 35, 'intensity', 'Pivote l\'affichage de 90° vers la gauche (fallback overlay).'],
  ['brightness_min', 'Luminosité minimale', 'system', 'heavy', 40, 'refresh', 'Baisse la luminosité de l\'écran à 15% (fallback filtre sombre).'],
  ['brightness_max', 'Luminosité maximale', 'system', 'medium', 40, 'refresh', 'Pousse la luminosité à 100% avec léger filtre lumineux.'],
  ['grayscale', 'Mode Niveaux de gris', 'system', 'medium', 60, 'refresh', 'Passe tout l\'écran en noir et blanc (filtre système ou overlay).'],
  ['fake_explorer_restart', 'Faux redémarrage explorateur', 'system', 'heavy', 15, 'refresh', 'Cache brièvement les éléments visuels puis les rétablit (sans fermer les jeux).'],
  ['os_notify_spam', 'Notification système spam', 'system', 'medium', 45, 'intensity', 'Envoie une vraie notification OS toutes les 7 secondes avec des messages trolls.'],
  ['troll_wallpaper', 'Fond d\'écran troll temporaire', 'system', 'medium', 60, 'refresh', 'Change temporairement le fond d\'écran puis restaure l\'original (ou affiche en fenêtre).'],
  ['contrast_sat', 'Contraste saturé', 'system', 'medium', 50, 'refresh', 'Augmente drastiquement le contraste et la saturation des couleurs.'],
  ['colorblind', 'Mode daltonien forcé', 'system', 'medium', 50, 'refresh', 'Applique un filtre de simulation daltonienne sur l\'écran.'],
  ['fps_30', 'Brider à 30 FPS (visuel)', 'system', 'heavy', 40, 'refresh', 'Simule un saccadement / framerate réduit via rafraîchissement saccadé.'],
  ['clipboard_troll', 'Presse-papiers troll', 'system', 'medium', 45, 'refresh', 'Remplace temporairement le presse-papiers par « COIN COIN ».'],
  ['night_extreme', 'Mode Nuit extrême', 'system', 'medium', 50, 'refresh', 'Applique un filtre orange/rouge ultra intense (lumière bleue à 0%).'],
  ['wandering_window', 'Fenêtre baladeuse', 'system', 'medium', 45, 'refresh', 'La fenêtre de l\'app Battle Royale se déplace toute seule et rebondit sur ton écran.'],
  ['battery_alert', 'Alerte batterie critique', 'system', 'medium', 40, 'intensity', 'Affiche une fausse alerte système « Batterie à 2% - Extinction imminente ».'],
  ['mini_screen', 'Mini-écran', 'system', 'heavy', 35, 'refresh', 'Encadre l\'écran de grosses bandes noires réduisant la zone visible de 40%.'],
  ['eco_mode', 'Mode Éco forcé', 'system', 'medium', 45, 'refresh', 'Réduit la luminosité et ajoute un message « Mode Économie Extrême ».'],
  ['screen_off_pulse', 'Écran qui s\'éteint 2s', 'system', 'heavy', 35, 'intensity', 'Toutes les 10 secondes, l\'écran devient tout noir pendant 1,5 seconde.'],
  ['os_invert_combo', 'Inversion complète OS', 'system', 'heavy', 40, 'toggle', 'Combine couleurs inversées + axe X souris inversé (2x annule tout).']
];

if (rows.length !== 100) {
  throw new Error(`Expected 100 malus, got ${rows.length}`);
}

const malus = rows.map(([id, name, category, intensity, seconds, stack, description]) => ({
  id,
  name,
  category,
  intensity,
  durationMs: seconds * 1000,
  stack,
  description
}));

const dest = path.join(__dirname, '..', 'src', 'data', 'malus.json');
fs.writeFileSync(dest, JSON.stringify({
  schemaVersion: 2,
  note: 'Catalogue utilisateur : 100 malus. Moyen = medium, Difficile = heavy. stack toggle = 2x annule.',
  malus
}, null, 2) + '\n');
console.log(`Wrote ${malus.length} malus to ${dest}`);
