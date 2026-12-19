import { invoke } from "@tauri-apps/api/core";
import type { AppSettings } from "./types";
import type { Locale, ThemeId } from "../preferences/types";

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function getSettings() {
  if (!isTauri()) {
    return Promise.resolve<AppSettings>({
      model: "GPT-4o",
      locale: null,
      theme: null,
      localeChosen: false,
    });
  }
  return invoke<AppSettings>("get_settings");
}

export function setModel(model: string) {
  return invoke<AppSettings>("set_model", { model });
}

export function setPreferences(input: { locale?: Locale; theme?: ThemeId; localeChosen?: boolean }) {
  if (!isTauri()) {
    return Promise.resolve<AppSettings>({
      model: "GPT-4o",
      locale: input.locale ?? null,
      theme: input.theme ?? null,
      localeChosen: input.localeChosen ?? false,
    });
  }
  return invoke<AppSettings>("set_preferences", {
    locale: input.locale ?? null,
    theme: input.theme ?? null,
    localeChosen: input.localeChosen ?? null,
  });
}
