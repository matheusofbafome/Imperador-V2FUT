/* GENERATED FROM tokens.json -- DO NOT EDIT. Run scripts/build-tokens.mjs. */
// Portable design tokens (colors as hex). Web consumes the theme via
// src/index.css; mobile (Expo) and any other platform import this object so the
// whole product shares one source of truth.
export const tokens = {
  "color": {
    "light": {
      "background": "#f8f9fb",
      "foreground": "#0f1219",
      "border": "#dde2ec",
      "card": "#ffffff",
      "cardForeground": "#0f1219",
      "popover": "#ffffff",
      "popoverForeground": "#0f1219",
      "primary": "#4f46e5",
      "primaryForeground": "#ffffff",
      "secondary": "#eceff5",
      "secondaryForeground": "#1e2433",
      "muted": "#eff2f7",
      "mutedForeground": "#5a647a",
      "accent": "#e8ecf6",
      "accentForeground": "#161b29",
      "destructive": "#dc2626",
      "destructiveForeground": "#ffffff",
      "input": "#7d879b",
      "inputSurface": "#cdd5e3",
      "ring": "#4f46e5",
      "chart1": "#4f46e5",
      "chart2": "#059669",
      "chart3": "#d97706",
      "chart4": "#0284c7",
      "chart5": "#e11d48",
      "sidebar": "#f2f4f8",
      "sidebarForeground": "#2b3345",
      "sidebarBorder": "#dfe4ee",
      "sidebarPrimary": "#4f46e5",
      "sidebarPrimaryForeground": "#ffffff",
      "sidebarAccent": "#e4e9f4",
      "sidebarAccentForeground": "#0f1219",
      "sidebarRing": "#4f46e5"
    },
    "dark": {
      "background": "#0b0d12",
      "foreground": "#eceff6",
      "border": "#232838",
      "card": "#12151e",
      "cardForeground": "#eceff6",
      "popover": "#161a25",
      "popoverForeground": "#eceff6",
      "primary": "#5b61eb",
      "primaryForeground": "#ffffff",
      "secondary": "#1a1f2e",
      "secondaryForeground": "#e2e7f2",
      "muted": "#171b26",
      "mutedForeground": "#8d96ab",
      "accent": "#1f2538",
      "accentForeground": "#f3f5fa",
      "destructive": "#e5484d",
      "destructiveForeground": "#ffffff",
      "input": "#687389",
      "inputSurface": "#2a3042",
      "ring": "#818cf8",
      "chart1": "#6366f1",
      "chart2": "#34d399",
      "chart3": "#f59e0b",
      "chart4": "#38bdf8",
      "chart5": "#fb7185",
      "sidebar": "#0e1117",
      "sidebarForeground": "#cbd2e1",
      "sidebarBorder": "#1d2230",
      "sidebarPrimary": "#5b61eb",
      "sidebarPrimaryForeground": "#ffffff",
      "sidebarAccent": "#1b2030",
      "sidebarAccentForeground": "#f3f5fa",
      "sidebarRing": "#818cf8"
    }
  },
  "fontFamily": {
    "sans": [
      "Inter",
      "system-ui",
      "sans-serif"
    ],
    "serif": [
      "Georgia",
      "serif"
    ],
    "mono": [
      "JetBrains Mono",
      "ui-monospace",
      "monospace"
    ]
  },
  "typography": {
    "fontWeight": {
      "normal": 400,
      "medium": 500,
      "semibold": 600,
      "bold": 700
    },
    "textStyles": {
      "micro": {
        "fontSize": "0.625rem",
        "lineHeight": "0.875rem"
      },
      "label": {
        "fontSize": "0.6875rem",
        "lineHeight": "1rem"
      },
      "meta": {
        "fontSize": "0.75rem",
        "lineHeight": "1rem"
      },
      "control": {
        "fontSize": "0.8125rem",
        "lineHeight": "1.25rem"
      },
      "body": {
        "fontSize": "0.875rem",
        "lineHeight": "1.25rem"
      },
      "heading": {
        "fontSize": "1.5rem",
        "lineHeight": "2rem"
      },
      "page-title": {
        "fontSize": "1.75rem",
        "lineHeight": "2.25rem"
      }
    },
    "letterSpacing": {
      "compact": "0.06em",
      "numeric": "0.07em",
      "overline": "0.08em",
      "label": "0.09em",
      "section": "0.11em",
      "kicker": "0.12em",
      "broad": "0.14em",
      "display": "0.16em"
    }
  },
  "radius": "0.5rem",
  "spacing": "0.25rem"
} as const;

export type Tokens = typeof tokens;
export default tokens;
