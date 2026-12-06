// Built-in color themes. Shared by the main process (window background) and
// the renderer (terminal colors and the whole app's chrome).
//
// ansi is the 16-color palette in terminal order:
// black, red, green, yellow, blue, magenta, cyan, white, then the bright row.

export const BUILTIN_THEMES = [
  {
    id: 'neon',
    name: 'Neon',
    dark: true,
    background: '#0b1020',
    foreground: '#c8cff0',
    accent: '#8f86ff',
    cursor: '#c4c9f2',
    selection: '#2a2f5c',
    ansi: [
      '#1a2038', '#ff6b8b', '#6ee7b7', '#fcd34d', '#6c8cff', '#8f86ff', '#38d6f0', '#b8bfdf',
      '#4a5278', '#ff8fa6', '#9af0cf', '#fde68a', '#93acff', '#b3acff', '#7ee6f7', '#eef1ff',
    ],
  },
  {
    id: 'lantern',
    name: 'Lantern',
    dark: true,
    background: '#151d28',
    foreground: '#e3dfd5',
    accent: '#f3ae3d',
    cursor: '#f3ae3d',
    selection: '#31465f',
    ansi: [
      '#2a3646', '#e8695c', '#8fc77c', '#f3ae3d', '#6ca8e8', '#c792dd', '#5cc4be', '#c9ced6',
      '#6b7b8e', '#f58b7e', '#aedd9b', '#ffcb6b', '#93c2f5', '#ddb0ee', '#86ddd7', '#faf6ee',
    ],
  },
  {
    id: 'daybreak',
    name: 'Daybreak',
    dark: false,
    background: '#f7f8fa',
    foreground: '#1e2732',
    accent: '#2f5bd8',
    cursor: '#2f5bd8',
    selection: '#cfdcf8',
    ansi: [
      '#1e2732', '#c2362c', '#2f7d3b', '#9a6a00', '#2f5bd8', '#8b3fb8', '#0e7c7b', '#8a94a3',
      '#5f6b7a', '#d9483d', '#3a9448', '#b07c0a', '#4b74e8', '#a455ce', '#1a9593', '#a8b0bb',
    ],
  },
  {
    id: 'moss',
    name: 'Moss',
    dark: true,
    background: '#1b211c',
    foreground: '#dad7c5',
    accent: '#b5c96a',
    cursor: '#b5c96a',
    selection: '#36422f',
    ansi: [
      '#2c352d', '#d9756a', '#9dbf6e', '#d8b45a', '#7fa6c9', '#c08fb6', '#6fbda5', '#c4c6b4',
      '#6f7a6b', '#e99488', '#b9d68b', '#ebcb78', '#9dc0de', '#d7aacc', '#8fd6bf', '#f0eedd',
    ],
  },
  {
    id: 'rosewood',
    name: 'Rosewood',
    dark: true,
    background: '#221922',
    foreground: '#eadfe4',
    accent: '#f08fa9',
    cursor: '#f08fa9',
    selection: '#46304a',
    ansi: [
      '#3a2b3a', '#f0707f', '#9ccb8c', '#ebb86b', '#8aa8f0', '#d38fe0', '#72c9c9', '#d2c5cc',
      '#7d6a7c', '#ff919d', '#b7e0a8', '#f8d08d', '#a9c1fa', '#e5aef0', '#96dede', '#fbf3f6',
    ],
  },
  {
    id: 'graphite',
    name: 'Graphite',
    dark: true,
    background: '#1c1c1e',
    foreground: '#e4e4e7',
    accent: '#5e9eff',
    cursor: '#5e9eff',
    selection: '#3a3a40',
    ansi: [
      '#2c2c2e', '#ff6b60', '#5fcb6f', '#f5c451', '#5e9eff', '#c583f0', '#56c8d8', '#c7c7cc',
      '#76767c', '#ff8a80', '#84dd91', '#ffd977', '#86b7ff', '#d9a5f7', '#80dbe8', '#ffffff',
    ],
  },
  {
    id: 'phosphor',
    name: 'Phosphor',
    dark: true,
    background: '#0c1410',
    foreground: '#a5e8b5',
    accent: '#5edc83',
    cursor: '#5edc83',
    selection: '#1f3b2a',
    ansi: [
      '#14251b', '#e9705a', '#5edc83', '#c8e36a', '#4fc3a1', '#9fd97a', '#63e6c4', '#a5e8b5',
      '#3f6b4e', '#ff8e78', '#8cf7a8', '#ddf58c', '#7be0c0', '#bdeb9c', '#93f5db', '#d8ffe2',
    ],
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    dark: true,
    background: '#1a1b26',
    foreground: '#c0caf5',
    accent: '#7aa2f7',
    cursor: '#c0caf5',
    selection: '#283457',
    ansi: [
      '#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6',
      '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5',
    ],
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    dark: true,
    background: '#1e1e2e',
    foreground: '#cdd6f4',
    accent: '#cba6f7',
    cursor: '#f5e0dc',
    selection: '#45475a',
    ansi: [
      '#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#bac2de',
      '#585b70', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#a6adc8',
    ],
  },
  {
    id: 'dracula',
    name: 'Dracula',
    dark: true,
    background: '#282a36',
    foreground: '#f8f8f2',
    accent: '#bd93f9',
    cursor: '#f8f8f2',
    selection: '#44475a',
    ansi: [
      '#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2',
      '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff',
    ],
  },
  {
    id: 'nord',
    name: 'Nord',
    dark: true,
    background: '#2e3440',
    foreground: '#d8dee9',
    accent: '#88c0d0',
    cursor: '#d8dee9',
    selection: '#434c5e',
    ansi: [
      '#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0',
      '#4c566a', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4',
    ],
  },
  {
    id: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    dark: true,
    background: '#282828',
    foreground: '#ebdbb2',
    accent: '#fe8019',
    cursor: '#ebdbb2',
    selection: '#504945',
    ansi: [
      '#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984',
      '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2',
    ],
  },
  {
    id: 'one-dark',
    name: 'One Dark',
    dark: true,
    background: '#282c34',
    foreground: '#abb2bf',
    accent: '#61afef',
    cursor: '#528bff',
    selection: '#3e4451',
    ansi: [
      '#3f4451', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf',
      '#5c6370', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#ffffff',
    ],
  },
  {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    dark: true,
    background: '#002b36',
    foreground: '#93a1a1',
    accent: '#268bd2',
    cursor: '#93a1a1',
    selection: '#0a4555',
    ansi: [
      '#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5',
      '#586e75', '#cb4b16', '#93a100', '#c9a000', '#4ba3e3', '#6c71c4', '#3cbcb2', '#fdf6e3',
    ],
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    dark: false,
    background: '#fdf6e3',
    foreground: '#586e75',
    accent: '#268bd2',
    cursor: '#586e75',
    selection: '#eee8d5',
    ansi: [
      '#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#93a1a1',
      '#657b83', '#cb4b16', '#6f8000', '#9a7500', '#1f78b8', '#6c71c4', '#1f8a82', '#839496',
    ],
  },
  {
    id: 'github-light',
    name: 'GitHub Light',
    dark: false,
    background: '#ffffff',
    foreground: '#1f2328',
    accent: '#0969da',
    cursor: '#0969da',
    selection: '#cfe4ff',
    ansi: [
      '#24292f', '#cf222e', '#116329', '#4d2d00', '#0969da', '#8250df', '#1b7c83', '#6e7781',
      '#57606a', '#a40e26', '#1a7f37', '#633c01', '#218bff', '#a475f9', '#3192aa', '#8c959f',
    ],
  },
];

export const ANSI_NAMES = [
  'Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White',
  'Bright black', 'Bright red', 'Bright green', 'Bright yellow',
  'Bright blue', 'Bright magenta', 'Bright cyan', 'Bright white',
];

const HEX = /^#[0-9a-f]{6}$/i;

/** Fill in anything a hand-edited or partial theme is missing. */
export function normalizeTheme(theme, fallback = BUILTIN_THEMES[0]) {
  const color = (value, backup) => (typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : backup);
  const ansi = Array.from({ length: 16 }, (_, i) => color(theme?.ansi?.[i], fallback.ansi[i]));
  const background = color(theme?.background, fallback.background);
  return {
    id: String(theme?.id || fallback.id),
    name: String(theme?.name || 'Untitled theme'),
    custom: Boolean(theme?.custom),
    dark: typeof theme?.dark === 'boolean' ? theme.dark : luminance(background) < 0.4,
    background,
    foreground: color(theme?.foreground, fallback.foreground),
    accent: color(theme?.accent, fallback.accent),
    cursor: color(theme?.cursor, color(theme?.accent, fallback.cursor)),
    selection: color(theme?.selection, fallback.selection),
    ansi,
  };
}

export function allThemes(config) {
  const custom = Array.isArray(config?.customThemes) ? config.customThemes : [];
  return [
    ...BUILTIN_THEMES.map((t) => normalizeTheme(t)),
    ...custom.map((t) => normalizeTheme({ ...t, custom: true })),
  ];
}

export function findTheme(config, id) {
  const themes = allThemes(config);
  return themes.find((t) => t.id === id) || themes[0];
}

/** The theme in effect, honoring "match system appearance". */
export function resolveTheme(config, systemIsDark) {
  const a = config?.appearance || {};
  const id = a.matchSystem ? (systemIsDark ? a.darkTheme : a.lightTheme) : a.theme;
  return findTheme(config, id);
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
