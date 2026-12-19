import { useT } from "../../shared/i18n/useT";
import { usePreferences } from "../../shared/preferences/PreferencesProvider";
import type { Locale, ThemeId } from "../../shared/preferences/types";

const LOCALES: Locale[] = ["en", "ru"];
const THEMES: ThemeId[] = ["mono", "paper", "laguna"];

const THEME_COPY: Record<
  ThemeId,
  {
    name: "settings.theme.mono" | "settings.theme.paper" | "settings.theme.laguna";
    desc: "settings.theme.monoDesc" | "settings.theme.paperDesc" | "settings.theme.lagunaDesc";
  }
> = {
  mono: { name: "settings.theme.mono", desc: "settings.theme.monoDesc" },
  paper: { name: "settings.theme.paper", desc: "settings.theme.paperDesc" },
  laguna: { name: "settings.theme.laguna", desc: "settings.theme.lagunaDesc" },
};

function ThemePreview({ theme }: { theme: ThemeId }) {
  return (
    <div className={`theme-swatch is-${theme}`} aria-hidden="true">
      <div className="theme-swatch-bar">
        <span className="theme-swatch-dot" />
        <span className="theme-swatch-dot" />
        <span className="theme-swatch-dot" />
      </div>
      <div className="theme-swatch-body">
        <div className="theme-swatch-rail" />
        <div className="theme-swatch-panel">
          <span className="theme-swatch-line" />
          <span className="theme-swatch-line is-short" />
          <span className="theme-swatch-line is-accent" />
        </div>
      </div>
    </div>
  );
}

export function AppearanceSettingsPage() {
  const t = useT();
  const { locale, theme, setLocale, setTheme } = usePreferences();

  return (
    <div>
      <section className="appearance-section">
        <h2>{t("settings.language")}</h2>
        <p>{t("settings.languageHint")}</p>
        <div className="locale-row" role="group" aria-label={t("settings.language")}>
          {LOCALES.map((item) => (
            <button
              key={item}
              type="button"
              className={`locale-btn${locale === item ? " is-active" : ""}`}
              aria-pressed={locale === item}
              onClick={() => setLocale(item)}
            >
              {t(item === "ru" ? "settings.locale.ru" : "settings.locale.en")}
            </button>
          ))}
        </div>
      </section>

      <section className="appearance-section">
        <h2>{t("settings.theme")}</h2>
        <p>{t("settings.themeHint")}</p>
        <div className="theme-grid" role="group" aria-label={t("settings.theme")}>
          {THEMES.map((item) => (
            <button
              key={item}
              type="button"
              className={`theme-card${theme === item ? " is-active" : ""}`}
              aria-pressed={theme === item}
              onClick={() => setTheme(item)}
            >
              <ThemePreview theme={item} />
              <div className="theme-card-meta">
                <strong>{t(THEME_COPY[item].name)}</strong>
                <span>{t(THEME_COPY[item].desc)}</span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
