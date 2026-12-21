import { GRAPH_ALL_LIMIT, type GraphKind, type GraphMode } from "../../shared/api/graph";

const KEY = "mmc.graphSettings";

export type GraphSettings = {
  mode: GraphMode;
  kinds: GraphKind[];
  focusKind: GraphKind | null;
  limit: number;
};

export const ALL_KINDS: GraphKind[] = [
  "note",
  "chat",
  "idea",
  "doc",
  "link",
  "voice",
  "photo",
  "vault",
];

const DEFAULTS: GraphSettings = {
  mode: "overview",
  kinds: [],
  focusKind: null,
  limit: GRAPH_ALL_LIMIT,
};

function isTag(value: unknown): value is GraphKind {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 32;
}

function isMode(value: unknown): value is GraphMode {
  return value === "overview" || value === "network";
}

export function showsAllTags(kinds: string[]) {
  return kinds.length === 0 || ALL_KINDS.every((kind) => kinds.includes(kind));
}

export function loadGraphSettings(): GraphSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS, kinds: [] };
    const parsed = JSON.parse(raw) as Partial<GraphSettings> & { mode?: string };
    const mode = isMode(parsed.mode) ? parsed.mode : "overview";
    const kinds = Array.isArray(parsed.kinds)
      ? parsed.kinds.filter(isTag).map((kind) => kind.trim().toLowerCase())
      : [];
    const focusKind = isTag(parsed.focusKind) ? parsed.focusKind.trim().toLowerCase() : null;
    return {
      mode,
      kinds,
      focusKind,
      limit: mode === "network" && focusKind === null ? GRAPH_ALL_LIMIT : DEFAULTS.limit,
    };
  } catch {
    return { ...DEFAULTS, kinds: [] };
  }
}

export function saveGraphSettings(settings: GraphSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
