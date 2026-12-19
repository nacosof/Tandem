function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const isMacOS =
  isTauri() &&
  typeof navigator !== "undefined" &&
  (/Macintosh|Mac OS X/.test(navigator.userAgent) || navigator.platform.startsWith("Mac"));
