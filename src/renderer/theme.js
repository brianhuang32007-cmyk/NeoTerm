// Turns a theme into (a) CSS variables that color the whole app and
// (b) the color object xterm.js expects. The app's chrome has no colors of its
// own: everything is derived from the terminal theme.

import { hexToRgb, luminance, rgba } from '../shared/themes.js';

/** Blend two hex colors; t = 0 gives a, t = 1 gives b. */
export function mix(a, b, t) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const ch = (x, y) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${ch(r1, r2)}${ch(g1, g2)}${ch(b1, b2)}`;
}

/** Background opacity for a translucency percentage. */
export function backgroundAlpha(config) {
  return 1 - (config.appearance.translucency || 0) / 100;
}

/**
 * Whether the terminal canvas should paint no background of its own: true when
 * the window is see-through, or in glow mode, where the window's gradient
 * shows behind the text.
 */
export function seeThrough(config) {
  return backgroundAlpha(config) < 1 || document.documentElement.classList.contains('glow');
}

export function applyChrome(theme, config) {
  const root = document.documentElement;
  const alpha = backgroundAlpha(config);
  // The tab strip and status bar sit a step away from the terminal background:
  // darker on dark themes, slightly grayer on light ones.
  const strip = theme.dark ? mix(theme.background, '#000000', 0.3) : mix(theme.background, '#000000', 0.065);
  const vars = {
    '--bg': theme.background,
    '--bg-a': rgba(theme.background, alpha),
    '--strip': strip,
    '--strip-a': rgba(strip, Math.max(0, alpha - (alpha < 1 ? 0.06 : 0))),
    '--fg': theme.foreground,
    '--accent': theme.accent,
    '--on-accent': luminance(theme.accent) > 0.36 ? '#10141a' : '#ffffff',
    '--cursor': theme.cursor,
    '--selection': theme.selection,
    '--pad': `${config.appearance.padding}px`,
    '--dim': String(config.appearance.dimInactivePanes / 100),
  };
  theme.ansi.forEach((color, i) => {
    vars[`--ansi-${i}`] = color;
  });
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  root.dataset.dark = String(theme.dark);
  root.classList.toggle('translucent', alpha < 1);
  root.style.colorScheme = theme.dark ? 'dark' : 'light';
}

export function xtermTheme(theme, translucent) {
  const a = theme.ansi;
  return {
    // When the window is see-through the pane behind the canvas carries the
    // color, so the terminal itself paints no background.
    background: translucent ? rgba(theme.background, 0) : theme.background,
    foreground: theme.foreground,
    cursor: theme.cursor,
    cursorAccent: theme.background,
    selectionBackground: theme.selection,
    selectionInactiveBackground: mix(theme.selection, theme.background, 0.45),
    scrollbarSliderBackground: rgba(theme.foreground, 0.14),
    scrollbarSliderHoverBackground: rgba(theme.foreground, 0.26),
    scrollbarSliderActiveBackground: rgba(theme.foreground, 0.34),
    overviewRulerBorder: 'rgba(0, 0, 0, 0)',
    black: a[0], red: a[1], green: a[2], yellow: a[3], blue: a[4], magenta: a[5], cyan: a[6], white: a[7],
    brightBlack: a[8], brightRed: a[9], brightGreen: a[10], brightYellow: a[11],
    brightBlue: a[12], brightMagenta: a[13], brightCyan: a[14], brightWhite: a[15],
  };
}
