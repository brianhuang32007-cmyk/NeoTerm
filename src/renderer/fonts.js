// Font loading. Three fonts ship with the app so it looks right on any Mac;
// anything installed on the system can be used as well.

const NODE_MODULES = '../../node_modules';

export const BUNDLED_FONTS = [
  { family: 'Commit Mono', pkg: '@fontsource/commit-mono', weights: [200, 300, 400, 500, 600, 700] },
  { family: 'JetBrains Mono', pkg: '@fontsource/jetbrains-mono', weights: [100, 200, 300, 400, 500, 600, 700, 800] },
  { family: 'IBM Plex Mono', pkg: '@fontsource/ibm-plex-mono', weights: [100, 200, 300, 400, 500, 600, 700] },
];

export const SYSTEM_MONO = 'ui-monospace';
const FALLBACKS = 'Menlo, Monaco, "Apple Symbols", "Courier New", monospace';

/** The CSS font-family value for a chosen font, with safe fallbacks. */
export function fontStack(family) {
  if (!family || family === SYSTEM_MONO) return `ui-monospace, "SF Mono", ${FALLBACKS}`;
  return `"${family}", ${FALLBACKS}`;
}

const linked = new Set();

function linkStylesheet(href) {
  if (linked.has(href)) return Promise.resolve();
  linked.add(href);
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = resolve;
    link.onerror = resolve;
    document.head.append(link);
  });
}

function nearest(weights, wanted) {
  return weights.reduce((best, w) => (Math.abs(w - wanted) < Math.abs(best - wanted) ? w : best), weights[0]);
}

/**
 * Make sure a font is ready before the terminal measures it. The terminal
 * draws glyphs onto a canvas, and a font that arrives late would leave it
 * showing fallback letters at the wrong width.
 */
export async function loadFont(family, weight = 400, boldWeight = 700) {
  const bundled = BUNDLED_FONTS.find((f) => f.family === family);
  const weights = [...new Set([weight, boldWeight])];
  if (bundled) {
    const files = [];
    for (const wanted of weights) {
      const w = nearest(bundled.weights, wanted);
      files.push(`${NODE_MODULES}/${bundled.pkg}/${w}.css`, `${NODE_MODULES}/${bundled.pkg}/${w}-italic.css`);
    }
    await Promise.all(files.map(linkStylesheet));
    // Load every script subset (Latin, Cyrillic, Greek…) up front.
    const faces = [...document.fonts].filter((face) => face.family.replace(/["']/g, '') === family);
    await Promise.allSettled(faces.map((face) => face.load()));
    return;
  }
  if (!family || family === SYSTEM_MONO) return;
  const loads = [];
  for (const w of weights) {
    loads.push(document.fonts.load(`${w} 16px "${family}"`), document.fonts.load(`italic ${w} 16px "${family}"`));
  }
  await Promise.allSettled(loads);
}

let systemFontsPromise = null;

function isFixedWidth(ctx, family) {
  ctx.font = `24px "${family}", serif`;
  const narrow = ctx.measureText('iiiiiiiiii').width;
  const wide = ctx.measureText('MMMMMMMMMM').width;
  const digits = ctx.measureText('1111111111').width;
  if (!(narrow > 0) || Math.abs(narrow - wide) > 0.01 || Math.abs(narrow - digits) > 0.01) return false;
  // A font with no Latin letters falls through to serif, which is never fixed
  // width, so anything that got here really is the named font.
  return true;
}

/** Fixed-width font families installed on this computer, sorted by name. */
export function systemMonospaceFonts() {
  if (systemFontsPromise) return systemFontsPromise;
  systemFontsPromise = (async () => {
    const ctx = document.createElement('canvas').getContext('2d');
    let families = [];
    try {
      const fonts = await window.queryLocalFonts();
      families = [...new Set(fonts.map((f) => f.family))];
    } catch {
      // Listing wasn't allowed; fall back to checking well-known names.
      families = [
        'SF Mono', 'Menlo', 'Monaco', 'Courier New', 'Andale Mono', 'PT Mono', 'Fira Code', 'Hack', 'Source Code Pro',
        'Cascadia Code', 'MesloLGS NF', 'Iosevka', 'Inconsolata', 'Roboto Mono', 'Ubuntu Mono', 'Victor Mono', 'Geist Mono',
        'Monaspace Neon', 'Berkeley Mono', 'Input Mono', 'Operator Mono', 'Dank Mono', 'Maple Mono',
      ];
    }
    const bundled = new Set(BUNDLED_FONTS.map((f) => f.family));
    return families
      .filter((family) => family && !family.startsWith('.') && !bundled.has(family))
      .filter((family) => isFixedWidth(ctx, family))
      .sort((a, b) => a.localeCompare(b));
  })();
  return systemFontsPromise;
}
