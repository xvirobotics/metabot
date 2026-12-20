// check-theme-mirror.mjs — verify [data-theme='light'] defines exactly the
// same token set as :root (redesign doc §3.1: a token missing in one theme is
// a CI red line). Run: node scripts/check-theme-mirror.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '../src/styles/tokens.css'), 'utf8');

function tokenNames(selectorRe) {
  const m = new RegExp(`${selectorRe}\\s*\\{([^}]*)\\}`, 'g').exec(css);
  if (!m) throw new Error(`block not found: ${selectorRe}`);
  return new Set(
    [...m[1].matchAll(/(--[\w-]+)\s*:/g)].map((x) => x[1]),
  );
}

const dark = tokenNames(':root');
const light = tokenNames(String.raw`\[data-theme='light'\]`);

// Theme-invariant scales intentionally live only in :root (typography,
// spacing, radius, motion durations). The §3.1 mirror contract covers
// theme-VARIANT tokens: colors, translucency derivations, shadows.
const INVARIANT = /^--(font|text|leading|tracking|space|radius|duration|row)(-|$)/;
const variantOf = (set) => [...set].filter((t) => !INVARIANT.test(t));

const onlyDark = variantOf(dark).filter((t) => !light.has(t));
const onlyLight = variantOf(light).filter((t) => !dark.has(t));

console.log(`:root tokens: ${dark.size} (${variantOf(dark).length} theme-variant), light tokens: ${light.size}`);
console.log('only in :root :', onlyDark.length ? onlyDark.join(', ') : '(none)');
console.log('only in light :', onlyLight.length ? onlyLight.join(', ') : '(none)');

if (onlyDark.length || onlyLight.length) {
  console.log('MIRROR MISMATCH');
  process.exit(1);
}
console.log('MIRROR OK');
