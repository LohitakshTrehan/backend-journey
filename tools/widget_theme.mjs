// The doc's colors, for the tools that draw a widget outside it: widget_shots.mjs and widget_pages.mjs.
// The light values are sampled from the doc's screenshots (2026-12-25); the dark ones approximate its
// dark page, which no tool here can see.
export const LIGHT = {
  'text-primary': '#191919', 'text-secondary': '#515151', 'surface-1': '#ffffff', 'on-primary': '#ffffff',
  'chart-axis': '#c3c2b7', 'chart-grid': 'rgba(0,0,0,.1)', 'chart-reference': '#8a8980', 'chart-muted': '#c3c2b7',
  'chart-reference-tint': 'rgba(0,0,0,.07)', 'chart-categorical-1': '#2a78d6', 'chart-categorical-2': '#f47230',
  'chart-categorical-3': '#00b894', 'chart-status-good': '#0aac23', 'chart-status-warning': '#fbb315', 'chart-status-critical': '#dc3c3d',
};
export const DARK = {
  ...LIGHT, 'text-primary': '#efefef', 'text-secondary': '#b0b0ac', 'surface-1': '#1f1f1e', 'on-primary': '#191919',
  'chart-axis': '#5c5b55', 'chart-grid': 'rgba(255,255,255,.12)', 'chart-reference': '#8a8980', 'chart-muted': '#5c5b55',
  'chart-reference-tint': 'rgba(255,255,255,.08)', 'chart-categorical-1': '#338ced',
};
export const css = (theme) => Object.entries(theme).map(([k, v]) => `--cds-${k}:${v}`).join(';');
export const tokensIn = (code) => [...new Set([...code.matchAll(/--cds-([\w-]+)/g)].map((m) => m[1]))];
