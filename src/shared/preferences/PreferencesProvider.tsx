import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getSettings, setPreferences } from "../api/settings";
import {
  applyPreferences,
  hasChosenLocale,
  isLocale,
  isTheme,
  loadPreferences,
  parsePreferences,
  savePreferences,
} from "./storage";
import type { Locale, Preferences, ThemeId } from "./types";

type PreferencesContextValue = Preferences & {
  setLocale: (locale: Locale) => void;
  setTheme: (theme: ThemeId) => void;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

const initial = loadPreferences();
applyPreferences(initial);

async function persistPreferences(prefs: Preferences, localeChosen = hasChosenLocale()) {
  savePreferences(prefs, localeChosen);
  applyPreferences(prefs);
  try {
    await setPreferences({
      locale: prefs.locale,
      theme: prefs.theme,
      localeChosen,
    });
  } catch {
    // Local cache still keeps the last choice if the database write fails.
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(initial);
  const prefsRef = useRef(prefs);
  const dirtyRef = useRef(false);
  prefsRef.current = prefs;

  useEffect(() => {
    let cancelled = false;

    getSettings()
      .then((settings) => {
        if (cancelled || dirtyRef.current) return;

        const localeChosen = settings.localeChosen === true || hasChosenLocale();
        const storedLocale = localeChosen && isLocale(settings.locale) ? settings.locale : null;
        const storedTheme = isTheme(settings.theme) ? settings.theme : null;

        const next = parsePreferences({
          locale: storedLocale ?? prefsRef.current.locale,
          theme: storedTheme ?? prefsRef.current.theme,
          localeChosen,
        });
        setPrefs(next);
        void persistPreferences(next, localeChosen);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const setLocale = useCallback((locale: Locale) => {
    dirtyRef.current = true;
    setPrefs((prev) => {
      const next = { ...prev, locale };
      void persistPreferences(next, true);
      return next;
    });
  }, []);

  const setTheme = useCallback((theme: ThemeId) => {
    dirtyRef.current = true;
    setPrefs((prev) => {
      const next = { ...prev, theme };
      void persistPreferences(next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      ...prefs,
      setLocale,
      setTheme,
    }),
    [prefs, setLocale, setTheme],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("PreferencesProvider missing");
  return ctx;
}
