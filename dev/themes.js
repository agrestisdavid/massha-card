// Simulated Home Assistant themes for the preview (dev only: fixed values are allowed here).
// "light"/"dark" approximate the HA default theme, "mocha"/"latte" follow Catppuccin.
// Flat themes stress surface contrast: the secondary background equals the card background,
// dividers are weak, the accent is pale and corners are rounded.

const common = {
  "--ha-card-border-radius": "12px",
  "--ha-card-border-width": "1px",
  "--ha-card-box-shadow": "none",
  "--ha-font-family-body": "Roboto, Noto, system-ui, sans-serif",
  "--success-color": "#43a047",
  "--info-color": "#039be5",
};

export const THEMES = {
  light: {
    label: "HA light",
    darkMode: false,
    vars: {
      ...common,
      "--primary-color": "#03a9f4",
      "--accent-color": "#ff9800",
      "--primary-text-color": "#212121",
      "--secondary-text-color": "#727272",
      "--text-primary-color": "#ffffff",
      "--disabled-text-color": "#bdbdbd",
      "--primary-background-color": "#fafafa",
      "--secondary-background-color": "#e5e5e5",
      "--card-background-color": "#ffffff",
      "--divider-color": "rgba(0, 0, 0, 0.12)",
      "--ha-card-border-color": "#e0e0e0",
      "--error-color": "#db4437",
      "--warning-color": "#ffa600",
    },
  },
  dark: {
    label: "HA dark",
    darkMode: true,
    vars: {
      ...common,
      "--primary-color": "#03a9f4",
      "--accent-color": "#ff9800",
      "--primary-text-color": "#e1e1e1",
      "--secondary-text-color": "#9b9b9b",
      "--text-primary-color": "#ffffff",
      "--disabled-text-color": "#6f6f6f",
      "--primary-background-color": "#111111",
      "--secondary-background-color": "#282828",
      "--card-background-color": "#1c1c1c",
      "--divider-color": "rgba(225, 225, 225, 0.12)",
      "--ha-card-border-color": "rgba(225, 225, 225, 0.12)",
      "--error-color": "#ef5350",
      "--warning-color": "#ffa600",
    },
  },
  mocha: {
    label: "Catppuccin Mocha",
    darkMode: true,
    vars: {
      ...common,
      "--ha-card-border-radius": "18px",
      "--primary-color": "#cba6f7",
      "--accent-color": "#f5c2e7",
      "--primary-text-color": "#cdd6f4",
      "--secondary-text-color": "#a6adc8",
      "--text-primary-color": "#1e1e2e",
      "--disabled-text-color": "#6c7086",
      "--primary-background-color": "#11111b",
      "--secondary-background-color": "#313244",
      "--card-background-color": "#1e1e2e",
      "--divider-color": "#45475a",
      "--ha-card-border-color": "#45475a",
      "--error-color": "#f38ba8",
      "--warning-color": "#fab387",
    },
  },
  "flat-light": {
    label: "Flat light (test)",
    darkMode: false,
    vars: {
      ...common,
      "--ha-card-border-radius": "24px",
      "--ha-card-border-width": "0px",
      "--primary-color": "#8db9f6",
      "--accent-color": "#f4b35e",
      "--primary-text-color": "#16181d",
      "--secondary-text-color": "#737885",
      // Dark text on the accent in light mode, white in dark mode.
      "--text-primary-color": "#16181d",
      "--disabled-text-color": "#b3b7c1",
      "--primary-background-color": "#fcfcfe",
      "--secondary-background-color": "#f3f5fa",
      "--card-background-color": "#f3f5fa",
      "--divider-color": "#e8ebf2",
      "--ha-card-border-color": "#e8ebf2",
      "--error-color": "#e5484d",
      "--warning-color": "#f2a03d",
    },
  },
  "flat-dark": {
    label: "Flat dark (test)",
    darkMode: true,
    vars: {
      ...common,
      "--ha-card-border-radius": "24px",
      "--ha-card-border-width": "0px",
      "--primary-color": "#8db9f6",
      "--accent-color": "#f4b35e",
      "--primary-text-color": "#eceef3",
      "--secondary-text-color": "#8b909b",
      "--text-primary-color": "#ffffff",
      "--disabled-text-color": "#4c5059",
      "--primary-background-color": "#050608",
      "--secondary-background-color": "#121419",
      "--card-background-color": "#121419",
      "--divider-color": "#1b1d23",
      "--ha-card-border-color": "#1b1d23",
      "--error-color": "#f2555a",
      "--warning-color": "#f2a03d",
    },
  },
  latte: {
    label: "Catppuccin Latte",
    darkMode: false,
    vars: {
      ...common,
      "--ha-card-border-radius": "18px",
      "--ha-card-border-width": "0px",
      "--ha-card-box-shadow": "0 2px 8px rgba(76, 79, 105, 0.15)",
      "--primary-color": "#8839ef",
      "--accent-color": "#ea76cb",
      "--primary-text-color": "#4c4f69",
      "--secondary-text-color": "#6c6f85",
      "--text-primary-color": "#eff1f5",
      "--disabled-text-color": "#9ca0b0",
      "--primary-background-color": "#dce0e8",
      "--secondary-background-color": "#e6e9ef",
      "--card-background-color": "#eff1f5",
      "--divider-color": "#ccd0da",
      "--ha-card-border-color": "#ccd0da",
      "--error-color": "#d20f39",
      "--warning-color": "#fe640b",
    },
  },
};

/** Applies a theme to the document root. */
export function applyTheme(name) {
  const theme = THEMES[name] ?? THEMES.light;
  const root = document.documentElement;
  for (const t of Object.values(THEMES)) for (const key of Object.keys(t.vars)) root.style.removeProperty(key);
  for (const [key, value] of Object.entries(theme.vars)) root.style.setProperty(key, value);
  root.style.colorScheme = theme.darkMode ? "dark" : "light";
  return theme;
}
