#!/usr/bin/env node
'use strict';

// Catalogue provisoire d'origine. Le fichier live est src/data/challenges.json.
// Pour intégrer un lot utilisateur : node scripts/merge-user-challenges.js


const fs = require('fs');
const path = require('path');

const banks = {
  minecraft: {
    easy: [
      'Récolte 16 bûches de bois.',
      'Fabrique une pioche en pierre.',
      'Trouve et ramasse 8 blocs de charbon.',
      'Construis un abri 5x5 fermé.',
      'Cuisine 5 steaks ou côtelettes.',
      'Plante 8 graines de blé.',
      'Trouve 10 blocs de fer brut ou lingots.',
      'Dors dans un lit.',
      'Fabrique un bouclier.',
      'Atteins le niveau 5 d\'expérience.'
    ],
    medium: [
      'Trouve du fer et fabrique une armure complète en fer.',
      'Descends jusqu\'à la couche diamant (Y négatif) et remonte vivant.',
      'Tue un Enderman.',
      'Entre dans le Nether et ramasse 8 quartz.',
      'Trouve un village et parle à 3 villageois.',
      'Fabrique une table d\'enchantement.',
      'Apprivoise un loup ou un chat.',
      'Explore une mine abandonnée et ouvre 2 coffres.',
      'Fabrique 16 TNT ou un stack de rails.',
      'Survis une nuit entière sans dormir, dehors.'
    ],
    hard: [
      'Trouve un diamant.',
      'Tue un Warden, un Elder Guardian ou un Wither (au choix selon le monde).',
      'Bats le dragon de l\'Ender (si le monde le permet) ou ramène 1 œil de l\'Ender crafté.',
      'Trouve un temple du désert ou de la jungle et pille le coffre principal.',
      'Obtiens une netherite scrap.',
      'Termine un monument océanique (ou bats un Elder Guardian).',
      'Fais un beacon niveau 1.',
      'Trouve une cité de l\'End ou ramène une élytre (si End disponible).',
      'Survis 10 minutes dans le Nether sans mourir.',
      'Obtiens 30 niveaux d\'expérience.'
    ]
  },
  portal1: {
    easy: [
      'Termine la chambre 00.',
      'Termine la chambre 01.',
      'Termine 2 chambres d\'affilée sans mourir.',
      'Place 10 portails volontairement.',
      'Termine la chambre 02.',
      'Récupère le pistolet de portail complet.',
      'Termine la chambre 03.',
      'Traverse une salle en moins de 2 minutes.',
      'Écoute un monologue de GLaDOS jusqu\'au bout.',
      'Termine la chambre 04.'
    ],
    medium: [
      'Termine jusqu\'à la chambre 08 incluse.',
      'Termine 5 chambres sans utiliser de sauvegarde manuelle.',
      'Termine une chambre avec cubes en moins de 3 minutes.',
      'Termine la chambre 10.',
      'Termine la chambre 11.',
      'Réussis une salle à tourelles sans mourir.',
      'Termine jusqu\'à la chambre 13.',
      'Enchaîne 3 chambres sans recharger la partie.',
      'Termine la chambre 14.',
      'Termine la chambre 15.'
    ],
    hard: [
      'Termine jusqu\'à la chambre 16.',
      'Termine jusqu\'à la chambre 17.',
      'Termine jusqu\'à la chambre 18.',
      'Bats GLaDOS.',
      'Termine le jeu jusqu\'au générique.',
      'Termine 4 chambres avancées d\'affilée sans mourir.',
      'Termine la chambre 19 si disponible dans ta version.',
      'Finis une salle de fluides/énergie sans mourir.',
      'Termine le jeu en moins de 90 minutes depuis le début (nouvelle partie).',
      'Termine 6 chambres à la suite sans pause.'
    ]
  },
  cuphead: {
    easy: [
      'Termine le tutoriel.',
      'Bats The Root Pack (légumes).',
      'Atteins l\'île 1 complètement débloquée.',
      'Termine un niveau Run & Gun simple.',
      'Bats Goopy Le Grande.',
      'Collecte 3 pièces dans un niveau.',
      'Bats Hilda Berg.',
      'Termine un niveau sans utiliser de Super.',
      'Parle à tous les PNJ de l\'île de départ.',
      'Bats Cagney Carnation.'
    ],
    medium: [
      'Bats Ribby and Croaks.',
      'Termine un Run & Gun de l\'île 1 sans mourir.',
      'Bats Baroness Von Bon Bon.',
      'Bats Beppi the Clown.',
      'Atteins l\'île 2.',
      'Bats Djimmi the Great.',
      'Termine un boss en mode Regular avec un rang B ou mieux.',
      'Bats Grim Matchstick.',
      'Achète une arme dans la boutique.',
      'Bats Wally Warbles.'
    ],
    hard: [
      'Bats un boss de l\'île 2 sans mourir.',
      'Bats Rumor Honeybottoms ou Sally Stageplay.',
      'Termine un Run & Gun de l\'île 2.',
      'Bats un boss en Expert.',
      'Atteins l\'île 3 / Inkwell Hell.',
      'Bats un chevalier du Roi Dé.',
      'Termine le jeu (bats The Devil) si ta progression le permet, sinon bats 2 boss d\'affilée sans mourir.',
      'Obtiens un rang A sur un boss.',
      'Bats 3 boss d\'affilée sans quitter vers la carte.',
      'Termine un niveau Run & Gun sans prendre de dégâts.'
    ]
  },
  plagueinc: {
    easy: [
      'Infecte 1 million de personnes.',
      'Fais évoluer 3 transmissions.',
      'Fais apparaître la maladie dans un pays froid.',
      'Tue 100 000 personnes.',
      'Infecte tous les continents.',
      'Fais évoluer un symptôme visible.',
      'Atteins 50% d\'infection mondiale.',
      'Gagne une partie en difficulté Facile.',
      'Ferme 3 ports ou aéroports via les pays.',
      'Débloque le génome Necroa ou un type spécial (si dispo), sinon infecte 10 pays.'
    ],
    medium: [
      'Gagne une partie en difficulté Normale.',
      'Infecte le Groenland et les Caraïbes.',
      'Tue 50% de la population mondiale.',
      'Gagne avant que le vaccin n\'atteigne 50%.',
      'Fais une partie Bacteria sans soigner trop tôt.',
      'Infecte tous les pays.',
      'Gagne avec le virus.',
      'Termine une partie en moins de 400 jours in-game.',
      'Élimine l\'humanité en difficulté Normale.',
      'Garde le taux de létalité bas jusqu\'à 80% d\'infection, puis gagne.'
    ],
    hard: [
      'Gagne en difficulté Difficile.',
      'Gagne avec le nano-virus.',
      'Gagne avec le parasite.',
      'Gagne sans jamais faire évoluer de symptôme létal avant 100% d\'infection.',
      'Gagne en Mega Brutal (ou Difficile si Mega Brutal indisponible).',
      'Infecte le monde entier avant le premier mort.',
      'Gagne une partie Fungus.',
      'Gagne Neurax Worm.',
      'Termine 2 parties d\'affilée.',
      'Gagne avec un score biohazard élevé (3 biohazards ou plus).'
    ]
  },
  stardew: {
    easy: [
      'Récolte 15 cultures.',
      'Parle à 5 villageois.',
      'Pêche 3 poissons.',
      'Gagne 1000 pièces.',
      'Arrose tout ton champ.',
      'Offre un cadeau à un PNJ.',
      'Mine jusqu\'au niveau 5.',
      'Cuisine un plat.',
      'Coupe 20 arbres ou souches.',
      'Va te coucher avant 1h du matin.'
    ],
    medium: [
      'Atteins le niveau 20 de la mine.',
      'Gagne 5000 pièces.',
      'Termine un lot du centre communautaire (ou une quête équivalente).',
      'Pêche un poisson de qualité or.',
      'Monte une compétence au niveau 3.',
      'Offre 3 cadeaux aimés le même jour.',
      'Construis ou améliore un bâtiment de ferme.',
      'Atteins 2 cœurs avec un villageois.',
      'Récolte une culture rare de saison.',
      'Descends 10 niveaux de mine d\'affilée.'
    ],
    hard: [
      'Atteins le niveau 40 de la mine.',
      'Gagne 15000 pièces.',
      'Termine 2 lots du centre communautaire.',
      'Attrape un poisson légendaire ou de niveau difficile.',
      'Monte une compétence au niveau 5.',
      'Atteins 5 cœurs avec un villageois.',
      'Bats 50 monstres dans les mines.',
      'Réussis le festival / une quête spéciale du jour si disponible, sinon gagne 8000 pièces en un jour.',
      'Atteins le fond d\'une section de mine (niveau 40/80).',
      'Fais une journée parfaite: 0 énergie gaspillée et toutes les cultures arrosées + 1 don.'
    ]
  },
  hollowknight: {
    easy: [
      'Sors de Dirtmouth vers Forgotten Crossroads.',
      'Bats un Gruzzer et un Crawlid.',
      'Trouve un banc et sauvegarde.',
      'Récupère 200 Geo.',
      'Ouvre la carte de Forgotten Crossroads.',
      'Bats le False Knight (ou atteins son arène).',
      'Achète un objet chez Sly.',
      'Trouve le sort Vengeful Spirit.',
      'Libère une larve.',
      'Atteins Greenpath.'
    ],
    medium: [
      'Bats Hornet à Greenpath.',
      'Obtiens le Mothwing Cloak (dash).',
      'Bats le Mantis Lords (ou atteins le village Mantis).',
      'Récupère 800 Geo.',
      'Trouve la City of Tears.',
      'Bats Soul Master.',
      'Obtiens le Desolate Dive ou Crystal Heart.',
      'Libère 3 larves.',
      'Termine le Colosseum of Fools niveau 1.',
      'Bats Broken Vessel ou un boss équivalent de progression.'
    ],
    hard: [
      'Bats Hornet Sentinel.',
      'Obtiens les Monarch Wings.',
      'Bats un Dreamer ou atteins un Dreamer.',
      'Termine le Path of Pain (ou White Palace si Path trop long: bats 2 boss d\'affilée).',
      'Bats The Collector ou Uumuu.',
      'Récupère 2000 Geo.',
      'Bats Watcher Knights.',
      'Atteins l\'œuf noir / Temple of the Black Egg.',
      'Bats The Hollow Knight (fin de base).',
      'Termine le Colosseum niveau 2.'
    ]
  },
  undertale: {
    easy: [
      'Sors des Ruines.',
      'Épargne 3 monstres.',
      'Bats ou épargne Toriel selon ta run, puis continue.',
      'Parle à Sans et Papyrus.',
      'Traverse Snowdin jusqu\'à la ville.',
      'Achète un Nice Cream.',
      'Résous 3 puzzles de Papyrus.',
      'Atteins Waterfall.',
      'Trouve un point de sauvegarde dans Waterfall.',
      'Gagne 50 GOLD.'
    ],
    medium: [
      'Termine Waterfall.',
      'Bats ou épargne Undyne.',
      'Atteins Hotland.',
      'Résous un puzzle de Hotland sans aide.',
      'Bats Muffet ou traverse son combat.',
      'Atteins le CORE.',
      'Gagne 200 GOLD.',
      'Épargne un mini-boss.',
      'Termine un combat de boss sans utiliser d\'objet.',
      'Atteins New Home.'
    ],
    hard: [
      'Atteins Asgore.',
      'Termine une fin Neutre.',
      'Bats Asgore.',
      'Termine le combat contre Photoshop Flowey / Omega Flowey.',
      'Fais une run Pacifiste jusqu\'à Waterfall sans tuer personne.',
      'Bats Undyne the Undying (Génocide) ou, en pacifiste, termine True Lab.',
      'Termine le jeu (crédits).',
      'Gagne 500 GOLD.',
      'Termine un boss sans prendre plus de 3 hits.',
      'Enchaîne 2 boss sans mourir.'
    ]
  },
  chess: {
    easy: [
      'Résous 3 puzzles Lichess / Chess.com.',
      'Joue une partie rapide et termine-la.',
      'Gagne une partie contre un bot débutant.',
      'Fais 5 coups d\'ouverture sans perdre de pièce.',
      'Résous 5 puzzles de mat en 1.',
      'Joue 10 coups dans une partie classée ou casual.',
      'Capture une pièce adverse sans perdre la tienne.',
      'Roque dans une partie.',
      'Résous 2 puzzles de tactique faciles.',
      'Termine une partie sans être maté en moins de 15 coups.'
    ],
    medium: [
      'Résous 8 puzzles.',
      'Gagne une partie contre un bot niveau intermédiaire.',
      'Trouve un mat en 2 dans un puzzle.',
      'Joue une partie de 10+ minutes et ne perds pas avant le 25e coup.',
      'Gagne une pièce mineure d\'avantage et convertis (ou gagne la partie).',
      'Résous 5 puzzles à la suite sans erreur.',
      'Fais un échec et mat en partie réelle ou bot.',
      'Atteins 70% de précision sur une partie analysée (si dispo), sinon gagne 2 parties bot.',
      'Joue la défense sicilienne ou une ouverture imposée pendant 8 coups.',
      'Résous 10 puzzles.'
    ],
    hard: [
      'Résous 15 puzzles.',
      'Gagne contre un bot fort.',
      'Enchaîne 8 puzzles sans erreur.',
      'Trouve un mat en 3.',
      'Gagne 2 parties d\'affilée contre bot ou joueur.',
      'Résous un puzzle de finale (pion / tour).',
      'Joue une partie sans perdre de pièce majeure.',
      'Atteins une série Puzzle Rush / Streak de 10.',
      'Gagne une partie classée.',
      'Résous 20 puzzles.'
    ]
  },
  checkers: {
    easy: [
      'Joue une partie de dames jusqu\'au bout.',
      'Capture 3 pièces adverses.',
      'Fais une dame.',
      'Gagne une partie contre l\'IA facile.',
      'Joue 15 coups sans perdre de pièce.',
      'Capture 2 pièces en un seul tour (rafle).',
      'Termine une partie en moins de 10 minutes.',
      'Protège tes pièces arrière pendant 10 coups.',
      'Gagne une pièce d\'avance.',
      'Joue 2 parties.'
    ],
    medium: [
      'Gagne une partie contre l\'IA moyenne.',
      'Fais 2 dames dans la même partie.',
      'Gagne avec au moins 4 pièces restantes.',
      'Capture 8 pièces dans une partie.',
      'Gagne 2 parties d\'affilée contre IA facile.',
      'Réussis une rafle de 3 captures.',
      'Joue une partie sans perdre de dame une fois obtenue.',
      'Gagne en moins de 25 coups.',
      'Termine 3 parties.',
      'Gagne une partie en jouant les noirs (si possible).'
    ],
    hard: [
      'Gagne contre l\'IA difficile.',
      'Gagne 2 parties d\'affilée contre IA moyenne.',
      'Gagne sans perdre plus de 2 pièces.',
      'Fais 3 dames dans une partie.',
      'Réussis une rafle de 4.',
      'Gagne 3 parties d\'affilée contre IA facile.',
      'Gagne une partie en étant mené de 2 pièces.',
      'Termine 5 parties.',
      'Gagne contre un joueur humain en ligne.',
      'Gagne 2 parties sans jamais reculer une pièce non-dame (si règles locales: gagne 2 parties propres).'
    ]
  },
  snake: {
    easy: [
      'Atteins un score de 10.',
      'Atteins un score de 15.',
      'Mange 8 pommes sans toucher un mur.',
      'Joue 2 parties.',
      'Atteins un score de 20.',
      'Survis 45 secondes.',
      'Atteins un score de 12 en mode lent si dispo, sinon 12.',
      'Fais une partie sans te mordre pendant 30 secondes.',
      'Atteins un score de 18.',
      'Termine 3 parties avec au moins 8 points.'
    ],
    medium: [
      'Atteins un score de 30.',
      'Atteins un score de 35.',
      'Survis 90 secondes.',
      'Atteins un score de 40.',
      'Fais 2 parties à 25+.',
      'Atteins un score de 28 sans pause.',
      'Remplis assez l\'écran pour que le serpent fasse 30 de long.',
      'Atteins un score de 32 en restant au centre autant que possible.',
      'Joue 4 parties et dépasse 20 à chaque fois... ou 1 partie à 40.',
      'Atteins un score de 45.'
    ],
    hard: [
      'Atteins un score de 50.',
      'Atteins un score de 60.',
      'Atteins un score de 70.',
      'Survis 3 minutes.',
      'Fais 2 parties à 50+.',
      'Atteins un score de 55 sans accélérer volontairement les erreurs (partie propre).',
      'Atteins un score de 80.',
      'Remplis le plateau à plus de la moitié.',
      'Atteins un score de 65.',
      'Atteins un score de 100.'
    ]
  },
  tetris: {
    easy: [
      'Termine une partie Sprint ou Marathon et pose 20 pièces.',
      'Fais 5 lignes.',
      'Atteins 5000 points.',
      'Fais un Tetris (4 lignes d\'un coup).',
      'Joue 2 parties.',
      'Survis 1 minute en mode 40 lignes ou zen.',
      'Fais 10 lignes.',
      'Atteins le niveau 2.',
      'Pose 40 pièces.',
      'Fais 2 Tetris dans une partie.'
    ],
    medium: [
      'Fais 40 lignes (Sprint) en moins de 3 minutes.',
      'Atteins 20000 points.',
      'Fais 4 Tetris dans une partie.',
      'Atteins le niveau 5.',
      'Joue une partie Cheese ou Custom et clear 10 lignes de garbage.',
      'Fais un T-Spin.',
      'Survis 3 minutes en Blitz.',
      'Fais 80 lignes au total sur une ou plusieurs parties.',
      'Termine un 40 lignes.',
      'Atteins 30000 points en Blitz.'
    ],
    hard: [
      '40 lignes en moins de 1:45.',
      'Atteins 50000 points en Blitz.',
      'Fais 8 Tetris dans une partie.',
      'Fais 3 T-Spins.',
      'Atteins le niveau 10.',
      'Gagne une partie en ligne Quick Play.',
      'Clear un board presque plein ( clutch ) et continue 1 minute.',
      '40 lignes en moins de 1:30.',
      'Atteins 80000 points.',
      'Fais un Perfect Clear.'
    ]
  },
  openguessr: {
    easy: [
      'Joue une partie de 5 manches.',
      'Trouve un pays correctement.',
      'Marque plus de 5000 points sur une manche.',
      'Termine 2 parties.',
      'Reconnais un continent correctement 3 fois.',
      'Marque plus de 10000 points sur une partie.',
      'Joue une manche sans bouger le Street View plus de 30 secondes et place un pin.',
      'Trouve une capitale ou un pays frontalier proche.',
      'Fais un score total de 8000.',
      'Joue le mode monde.'
    ],
    medium: [
      'Marque plus de 15000 points sur une partie de 5 manches.',
      'Fais un 5000 (perfect ou quasi) sur une manche.',
      'Trouve 3 pays d\'affilée.',
      'Marque plus de 18000 points.',
      'Joue 3 parties et dépasse 12000 à chaque fois.',
      'Identifie correctement un pays hors Europe.',
      'Fais moins de 200 km d\'erreur sur une manche.',
      'Marque plus de 20000 points.',
      'Termine une partie en moins de 6 minutes avec 12000+.',
      'Gagne un duel si le mode existe, sinon 18000 points.'
    ],
    hard: [
      'Marque plus de 22000 points.',
      'Fais deux manches à moins de 50 km.',
      'Marque plus de 23000 points.',
      'Enchaîne 4 pays trouvés.',
      'Marque 24000+.',
      'Fais un 25 000 presque parfait (24500+).',
      'Joue sans zoomer la carte (si tu t\'imposes la règle) et fais 15000+.',
      'Gagne 2 duels, ou 2 parties à 20000+.',
      'Marque 20000+ en mode monde difficile / NMPZ si dispo.',
      'Marque 25000 points pile ou le maximum de la partie.'
    ]
  },
  openfront: {
    easy: [
      'Rejoins une partie et survive 3 minutes.',
      'Capture 5 territoires.',
      'Élimine 1 joueur ou bot.',
      'Atteins le top 50% d\'une partie.',
      'Construis une armée de base et attaque une fois.',
      'Joue 2 parties.',
      'Tiens une frontière pendant 2 minutes.',
      'Capture une capitale ou un point clé.',
      'Termine une partie jusqu\'à ton élimination ou la victoire.',
      'Atteins 10% de la carte.'
    ],
    medium: [
      'Atteins le top 10 d\'une partie.',
      'Capture 25% de la carte.',
      'Élimine 3 adversaires.',
      'Gagne une partie contre des bots / lobby facile.',
      'Survive 10 minutes.',
      'Fais une alliance puis trahis... ou tiens une alliance jusqu\'au top 5.',
      'Atteins le top 5.',
      'Contrôle 2 continents / zones majeures.',
      'Gagne 2 parties d\'affilée en lobby calme.',
      'Élimine le leader de la partie.'
    ],
    hard: [
      'Gagne une partie.',
      'Gagne 2 parties.',
      'Atteins 50% de la carte.',
      'Gagne sans perdre plus de 20% de troupes sur une attaque.',
      'Élimine 6 adversaires dans une partie.',
      'Gagne en partant d\'un spawn défavorable (bord de carte).',
      'Finis premier avec plus de 60% de la carte.',
      'Gagne une partie ranked / lobby plein si dispo.',
      'Survive jusqu\'au 1v1 final et gagne.',
      'Gagne 3 parties.'
    ]
  },
  krillion: {
    easy: [
      'Ouvre Krillion et termine une session de 3 minutes.',
      'Atteins le score / objectif affiché de débutant.',
      'Termine 2 runs.',
      'Survis 60 secondes dans une run.',
      'Collecte le premier palier de ressources.',
      'Bats le premier obstacle ou ennemi.',
      'Atteins 2 minutes de survie.',
      'Termine un tutoriel ou une première mission.',
      'Rejoue et bats ton premier score.',
      'Atteins 3 minutes de survie.'
    ],
    medium: [
      'Survis 5 minutes.',
      'Bats 2 paliers / vagues.',
      'Double ton score de départ.',
      'Termine une run complète courte.',
      'Atteins un objectif intermédiaire du jeu.',
      'Fais 3 runs et améliore ton score à chaque fois... ou bats le record 1 fois.',
      'Survis 7 minutes.',
      'Débloque un upgrade.',
      'Termine une mission moyenne.',
      'Atteins le top local de ta session (meilleur de 3 runs).'
    ],
    hard: [
      'Survis 10 minutes.',
      'Termine une run difficile.',
      'Bats 4 paliers / vagues.',
      'Triple ton premier score.',
      'Termine le jeu / mode principal si court, sinon 12 minutes de survie.',
      'Fais une run sans perdre de vie (si le jeu a des vies).',
      'Débloque 3 upgrades.',
      'Bats un boss ou événement majeur.',
      'Enchaîne 2 runs réussies.',
      'Atteins un score élevé défini par le jeu (palier expert).'
    ]
  },
  minellion: {
    easy: [
      'Ouvre Minellion et joue 3 minutes.',
      'Termine une première partie / run.',
      'Collecte les ressources de départ.',
      'Survis 60 secondes.',
      'Termine 2 parties.',
      'Atteins le premier checkpoint.',
      'Bats le premier ennemi ou obstacle.',
      'Améliore un outil ou un stat.',
      'Joue 5 minutes au total.',
      'Bats ton premier score.'
    ],
    medium: [
      'Survis 5 minutes.',
      'Atteins un checkpoint intermédiaire.',
      'Termine une mission moyenne.',
      'Double ton score initial.',
      'Craft ou débloque un palier.',
      'Gagne une partie.',
      'Fais 3 runs.',
      'Survis 7 minutes.',
      'Atteins un objectif de ressources moyen.',
      'Bats un mini-boss ou événement.'
    ],
    hard: [
      'Survis 10 minutes.',
      'Gagne 2 parties.',
      'Termine une run difficile.',
      'Triple ton score initial.',
      'Bats un boss.',
      'Atteins un palier expert.',
      'Fais une run propre sans reset.',
      'Débloque 3 améliorations.',
      'Enchaîne 2 victoires.',
      'Termine le mode principal si possible, sinon 12 minutes de survie.'
    ]
  }
};

const difficulties = ['easy', 'medium', 'hard'];
const challenges = [];

for (const [gameId, byDiff] of Object.entries(banks)) {
  for (const difficulty of difficulties) {
    byDiff[difficulty].forEach((title, index) => {
      challenges.push({
        id: `${gameId}-${difficulty}-${String(index + 1).padStart(2, '0')}`,
        gameId,
        difficulty,
        title,
        honorSystem: true
      });
    });
  }
}

const out = {
  schemaVersion: 1,
  note: 'Fichier remplaçable. Environ 30 défis par jeu, 10 par difficulté. Validation à l\'honneur.',
  challenges
};

const dest = path.join(__dirname, '..', 'src', 'data', 'challenges.json');
fs.writeFileSync(dest, JSON.stringify(out, null, 2) + '\n');
console.log(`Wrote ${challenges.length} challenges to ${dest}`);
