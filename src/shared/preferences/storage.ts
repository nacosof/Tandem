import type { Locale, Preferences, ThemeId } from "./types";

const KEY = "mmc.preferences";
const DEFAULT_LOCALE: Locale = "en";
const DEFAULT_THEME: ThemeId = "mono";

type StoredPreferences = Partial<Preferences> & {
  localeChosen?: boolean;
};

function isLocale(value: unknown): value is Locale {
  return value === "ru" || value === "en";
}

function isTheme(value: unknown): value is ThemeId {
  return value === "laguna" || value === "mono" || value === "paper";
}

export function defaultPreferences(): Preferences {
  return {
    locale: DEFAULT_LOCALE,
    theme: DEFAULT_THEME,
  };
}

export function parsePreferences(input: StoredPreferences | null | undefined): Preferences {
  const defaults = defaultPreferences();
  const localeChosen = input?.localeChosen === true;
  return {
    locale: localeChosen && isLocale(input?.locale) ? input.locale : defaults.locale,
    theme: isTheme(input?.theme) ? input.theme : defaults.theme,
  };
}

export function loadStoredPreferences(): StoredPreferences | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredPreferences;
  } catch {
    return null;
  }
}

export function loadPreferences(): Preferences {
  return parsePreferences(loadStoredPreferences());
}

export function savePreferences(prefs: Preferences, localeChosen = false) {
  const previous = loadStoredPreferences();
  localStorage.setItem(
    KEY,
    JSON.stringify({
      locale: prefs.locale,
      theme: prefs.theme,
      localeChosen: localeChosen || previous?.localeChosen === true,
    }),
  );
}

export function applyPreferences(prefs: Preferences) {
  document.documentElement.setAttribute("data-theme", prefs.theme);
  document.documentElement.lang = prefs.locale;
}

export function hasChosenLocale() {
  return loadStoredPreferences()?.localeChosen === true;
}

export { isLocale, isTheme };
