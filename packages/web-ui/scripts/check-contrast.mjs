// check-contrast.mjs — one-shot WCAG contrast audit for tokens.css (M6 acceptance)
// Parses the OKLCH literals in src/styles/tokens.css, converts OKLCH → sRGB,
// resolves color-mix(in oklch, X p%, transparent) composited over --background,
// and reports contrast ratios for the semantic pairs the redesign doc (§3.1 /
// §9) cares about. No dependencies; run: node scripts/check-contrast.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '../src/styles/tokens.css'), 'utf8');

function parseBlock(selector) {
  const re = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g');
  const m = re.exec(css);
  if (!m) throw new Error(`block not found: ${selector}`);
  const vars = {};
  for (const line of m[1].split('\n')) {
    const kv = /(--[\w-]+)\s*:\s*([^;]+);/.exec(line.trim());
    if (kv) vars[kv[1]] = kv[2].trim();
  }
  return vars;
}

const dark = parseBlock(':root');
const light = parseBlock(`[data-theme='light']`);

// --- OKLCH → linear sRGB (Ottosson matrices) ---
function oklchToLinearSrgb(L, C, Hdeg) {
  const H = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function resolveColor(raw, vars) {
  // returns linear sRGB triple, alpha-composited over --background when translucent
  raw = raw.trim();
  const varRef = /^var\((--[\w-]+)\)$/.exec(raw);
  if (varRef) return resolveColor(vars[varRef[1]], vars);
  const ok = /^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)$/.exec(raw);
  if (ok) return oklchToLinearSrgb(+ok[1], +ok[2], +ok[3]);
  const mix = /^color-mix\(in oklch,\s*(.+?)\s+([\d.]+)%,\s*transparent\)$/.exec(raw);
  if (mix) {
    const fgLin = resolveColor(mix[1], vars);
    const p = +mix[2] / 100;
    // alpha compositing happens on gamma-encoded sRGB over the page background
    const bg = resolveColor(vars['--background'], vars).map(toGamma);
    const fg = fgLin.map(toGamma);
    const out = fg.map((c, i) => p * c + (1 - p) * bg[i]);
    // back to linear for luminance
    return out.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  }
  throw new Error(`unparsed color: ${raw}`);
}

const contrast = (a, b) => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

const PAIRS = [
  // [fg token, bg token, min ratio, note]
  ['--foreground', '--background', 4.5, 'body text (§9)'],
  ['--muted-foreground', '--background', 4.5, 'muted text (§9)'],
  ['--muted-foreground', '--card', 4.5, 'muted text on cards'],
  ['--muted-foreground', '--muted', 4.5, 'muted text on muted fill (kbd/chips)'],
  ['--secondary-foreground', '--secondary', 4.5, 'hover row text'],
  ['--accent-foreground', '--accent', 4.5, 'selected row text'],
  ['--primary-foreground', '--primary', 4.5, 'primary button label'],
  ['--destructive-foreground', '--destructive', 4.5, 'destructive button label'],
  ['--sidebar-foreground', '--sidebar-background', 4.5, 'sidebar text'],
  ['--sidebar-foreground', '--sidebar-accent', 4.5, 'sidebar selected text'],
  ['--primary', '--background', 3.0, 'accent glyphs/links (large/icon floor)'],
  ['--success', '--background', 3.0, 'status: success'],
  ['--warning', '--background', 3.0, 'status: warning'],
  ['--info', '--background', 3.0, 'status: info'],
  ['--destructive', '--background', 3.0, 'status: error text/glyph'],
  // --border is a pure divider hairline — EXEMPT from the non-text 3:1
  // rule by design decision (tokens.css "--border is a pure divider"
  // comment): it carries no interactive boundary (inputs use --input),
  // floor lowered to 1.6:1. --input keeps the full 3:1.
  ['--border', '--background', 1.6, 'divider hairline (exempt, floor 1.6)'],
  ['--input', '--background', 3.0, 'input border'],
];

let fail = 0;
for (const [name, vars] of [['dark (:root)', dark], ['light', light]]) {
  console.log(`\n== ${name} ==`);
  for (const [fg, bg, min, note] of PAIRS) {
    if (!vars[fg] || !vars[bg]) {
      console.log(`  SKIP ${fg} on ${bg} (token missing)`);
      continue;
    }
    const r = contrast(resolveColor(vars[fg], vars), resolveColor(vars[bg], vars));
    const ok = r >= min;
    if (!ok) fail++;
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'} ${fg} vs ${bg}: ${r.toFixed(2)}:1 (min ${min}:1) — ${note}`,
    );
  }
}
console.log(`\n${fail === 0 ? 'ALL PASS' : `${fail} FAILURES`}`);
process.exit(fail === 0 ? 0 : 1);
