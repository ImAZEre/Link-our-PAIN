#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const currentPath = path.join(root, 'src', 'data', 'challenges.json');
const batchPath = path.resolve(process.argv[2] || path.join(__dirname, 'user-challenges-batch1.json'));

const current = JSON.parse(fs.readFileSync(currentPath, 'utf8'));
const batch = JSON.parse(fs.readFileSync(batchPath, 'utf8'));

function normalizeDifficulty(entry) {
  if (Array.isArray(entry)) return { titles: entry };
  return { titles: entry.titles || [] };
}

const replaced = new Set();
for (const [gameId, byDiff] of Object.entries(batch)) {
  for (const difficulty of Object.keys(byDiff)) {
    replaced.add(`${gameId}:${difficulty}`);
  }
}

const kept = current.challenges.filter((c) => !replaced.has(`${c.gameId}:${c.difficulty}`));
const added = [];

for (const [gameId, byDiff] of Object.entries(batch)) {
  for (const [difficulty, raw] of Object.entries(byDiff)) {
    const { titles } = normalizeDifficulty(raw);
    titles.forEach((title, index) => {
      added.push({
        id: `${gameId}-${difficulty}-${String(index + 1).padStart(2, '0')}`,
        gameId,
        difficulty,
        title,
        honorSystem: true
      });
    });
  }
}

const challenges = [...added, ...kept].sort((a, b) => {
  if (a.gameId !== b.gameId) return a.gameId.localeCompare(b.gameId);
  const order = { easy: 0, medium: 1, hard: 2 };
  if (a.difficulty !== b.difficulty) return order[a.difficulty] - order[b.difficulty];
  return a.id.localeCompare(b.id);
});

const out = {
  schemaVersion: 1,
  note: 'Catalogue utilisateur en cours. Les jeux/difficultés non encore fournis gardent les défis provisoires.',
  challenges
};

fs.writeFileSync(currentPath, JSON.stringify(out, null, 2) + '\n');
console.log(`Merged ${added.length} user challenges from ${path.basename(batchPath)}, kept ${kept.length}. Total ${challenges.length}.`);
