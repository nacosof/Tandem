import { invoke } from "@tauri-apps/api/core";

export type GraphKind = string;

export type GraphMode = "overview" | "network";

export const GRAPH_POOL = 30_000;
export const GRAPH_NETWORK_LIMIT = 1_500;
export const GRAPH_ALL_LIMIT = 30_000;

export type GraphNodeDto = {
  id: number;
  kind: GraphKind;
  title: string;
  x: number;
  y: number;
  r: number;
  degree: number;
  cluster?: boolean;
  count?: number;
};

export type GraphLinkDto = {
  id: string;
  source: number;
  target: number;
};

export type MemoryGraphDto = {
  nodes: GraphNodeDto[];
  links: GraphLinkDto[];
  world: number;
  mode: GraphMode | string;
  total: number;
};

export type GraphQuery = {
  mode: GraphMode;
  kinds?: GraphKind[] | null;
  limit?: number | null;
  focusKind?: GraphKind | null;
  pool?: number | null;
};

export function memoryGraph(query: GraphQuery) {
  return invoke<MemoryGraphDto>("memory_graph", { query });
}
