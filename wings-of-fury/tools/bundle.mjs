// Flattens the ES modules and the stylesheet into one self-contained HTML
// file. Useful for hosting somewhere with a strict CSP, and for opening the
// game straight off disk -- a single classic script has no module loader and
// so no file:// restriction.
//
//   node tools/bundle.mjs [outfile]

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || join(root, 'dist', 'wings-of-fury.html'));

// Dependency order. Every module only references the ones above it, so a
// straight concatenation resolves without a loader.
const MODULES = [
  'src/core/math.js',
  'src/core/input.js',
  'src/core/audio.js',
  'src/core/fx.js',
  'src/world/backdrop.js',
  'src/entities/destructible.js',
  'src/entities/ordnance.js',
  'src/entities/plane.js',
  'src/world/carrier.js',
  'src/world/island.js',
  'src/world/ships.js',
  'src/game/missions.js',
  'src/game/game.js',
  'src/ui/hud.js',
  'src/ui/screens.js',
  'src/main.js',
];

/** Strip the module wrapper so the body can live in a classic script. */
function flatten(source, path) {
  const stripped = source
    .replace(/^import[^;]*from\s*['"][^'"]*['"];?[ \t]*\n?/gm, '')
    .replace(/^export\s+/gm, '');

  if (/^\s*(import|export)\b/m.test(stripped)) {
    throw new Error(`${path}: module syntax survived flattening`);
  }
  return stripped.trim();
}

const declared = new Map();
const DECL = /^(?:const|let|var|class|function)\s+([A-Za-z_$][\w$]*)/gm;

const chunks = MODULES.map((rel) => {
  const src = readFileSync(join(root, rel), 'utf8');
  const body = flatten(src, rel);

  // Concatenation only works while top-level names stay unique.
  for (const m of body.matchAll(DECL)) {
    const name = m[1];
    if (declared.has(name)) {
      throw new Error(`duplicate top-level name "${name}" in ${rel} and ${declared.get(name)}`);
    }
    declared.set(name, rel);
  }

  return `// ${'='.repeat(66)}\n// ${rel}\n// ${'='.repeat(66)}\n\n${body}`;
});

const css = readFileSync(join(root, 'css', 'style.css'), 'utf8').trim();

const html = `<title>Wings of Fury — Modern</title>

<style>
${css}
</style>

<canvas id="game" aria-label="Wings of Fury game view"></canvas>
<div id="ui"></div>

<script>
"use strict";
${chunks.join('\n\n')}
<\/script>
`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);

const kb = (html.length / 1024).toFixed(1);
console.log(`wrote ${out} (${kb} kB, ${declared.size} top-level names)`);
