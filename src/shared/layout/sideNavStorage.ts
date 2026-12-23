const WIDTH_KEY = "mmc.sideNav.width";
const COLLAPSED_KEY = "mmc.sideNav.collapsed";
const DEFAULT_REV_KEY = "mmc.sideNav.defaultRev";
const DEFAULT_REV = "2";

export const SIDE_NAV_MIN = 48;
export const SIDE_NAV_MAX = 220;
export const SIDE_NAV_DEFAULT = SIDE_NAV_MAX;

function clampWidth(value: number) {
  return Math.min(SIDE_NAV_MAX, Math.max(SIDE_NAV_MIN, value));
}

export function readSideNavWidth(): number {
  const raw = localStorage.getItem(WIDTH_KEY);
  const parsed = raw == null ? NaN : Number(raw);
  const stored = Number.isFinite(parsed) ? clampWidth(parsed) : null;

  if (localStorage.getItem(DEFAULT_REV_KEY) !== DEFAULT_REV) {
    localStorage.setItem(DEFAULT_REV_KEY, DEFAULT_REV);
    if (stored == null || stored <= SIDE_NAV_MIN) return SIDE_NAV_DEFAULT;
    return stored;
  }

  return stored ?? SIDE_NAV_DEFAULT;
}

export function writeSideNavWidth(width: number) {
  localStorage.setItem(WIDTH_KEY, String(width));
}

export function readSideNavCollapsed(): boolean {
  return localStorage.getItem(COLLAPSED_KEY) === "1";
}

export function writeSideNavCollapsed(collapsed: boolean) {
  localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
}
