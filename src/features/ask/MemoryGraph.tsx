import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  GRAPH_POOL,
  memoryGraph,
  type GraphKind,
  type GraphLinkDto,
  type GraphNodeDto,
} from "../../shared/api/graph";
import { usePreferences } from "../../shared/preferences/PreferencesProvider";
import type { ThemeId } from "../../shared/preferences/types";
import { useCaptureModal } from "../capture/CaptureModalContext";
import type { GraphSettings } from "./graphSettings";

type Camera = {
  cx: number;
  cy: number;
  k: number;
};

type MutableNode = GraphNodeDto & {
  fx?: number | null;
  fy?: number | null;
};

type GraphPalette = {
  kind: Record<string, string>;
  core: string;
  edge: string;
  labelBg: string;
  labelInk: string;
  labelMuted: string;
};

function tagColor(palette: GraphPalette, kind: string) {
  const known = palette.kind[kind];
  if (known) return known;
  let hash = 0;
  for (let i = 0; i < kind.length; i += 1) hash = (hash * 31 + kind.charCodeAt(i)) >>> 0;
  const swatches = Object.values(palette.kind);
  return swatches[hash % Math.max(swatches.length, 1)] ?? palette.core;
}

const MIN_ZOOM = 0.06;
const MAX_ZOOM = 40;
const LABEL_SCALE = 2.0;

const PALETTES: Record<ThemeId, GraphPalette> = {
  laguna: {
    kind: {
      note: "#9aabba",
      chat: "#7eb5ae",
      idea: "#c4a574",
      doc: "#9aa0bc",
      link: "#8faf92",
      voice: "#b0a0c4",
      photo: "#c9a08a",
      vault: "#8eb8a8",
    },
    core: "#7eb5ae",
    edge: "#ecece8",
    labelBg: "#141413",
    labelInk: "#f2f1ec",
    labelMuted: "#c9c8c2",
  },
  mono: {
    kind: {
      note: "#f2f2f2",
      chat: "#e2e2e2",
      idea: "#d2d2d2",
      doc: "#c2c2c2",
      link: "#b2b2b2",
      voice: "#a2a2a2",
      photo: "#929292",
      vault: "#828282",
    },
    core: "#ffffff",
    edge: "#ececec",
    labelBg: "#0b0b0b",
    labelInk: "#f5f5f5",
    labelMuted: "#a8a8a8",
  },
  paper: {
    kind: {
      note: "#1a1a1a",
      chat: "#333333",
      idea: "#4a4a4a",
      doc: "#616161",
      link: "#787878",
      voice: "#7a7a7a",
      photo: "#8c8c8c",
      vault: "#6a6a6a",
    },
    core: "#111111",
    edge: "#222222",
    labelBg: "#f4f4f4",
    labelInk: "#111111",
    labelMuted: "#666666",
  },
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function hexAlpha(hex: string, alpha: number) {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

type Props = {
  dimmed?: boolean;
  settings: GraphSettings;
  onOpenCluster?: (kind: GraphKind) => void;
};

export function MemoryGraph({ dimmed = false, settings, onOpenCluster }: Props) {
  const { theme } = usePreferences();
  const { memoryEpoch } = useCaptureModal();
  const [ready, setReady] = useState(false);
  const onOpenClusterRef = useRef(onOpenCluster);
  onOpenClusterRef.current = onOpenCluster;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nodesRef = useRef<MutableNode[]>([]);
  const linksRef = useRef<GraphLinkDto[]>([]);
  const byIdRef = useRef(new Map<number, MutableNode>());
  const worldRef = useRef(900);
  const neighborsRef = useRef(new Map<number, Set<number>>());
  const cameraRef = useRef<Camera>({ cx: 450, cy: 450, k: 0.55 });
  const focusedRef = useRef<number | null>(null);
  const hoveredRef = useRef<number | null>(null);
  const dimmedRef = useRef(dimmed);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const dragId = useRef<number | null>(null);
  const dragMoved = useRef(false);
  const panRef = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const paintRaf = useRef(0);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const paintRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    dimmedRef.current = dimmed;
    schedulePaint();
  }, [dimmed]);

  useEffect(() => {
    schedulePaint();
  }, [theme]);

  useEffect(() => {
    schedulePaint();
  });

  useEffect(() => {
    let alive = true;
    setReady(false);
    memoryGraph({
      mode: settings.mode,
      kinds: settings.kinds,
      limit: settings.limit,
      focusKind: settings.mode === "network" ? settings.focusKind : null,
      pool: GRAPH_POOL,
    })
      .then((graph) => {
        if (!alive) return;
        const nodes = graph.nodes.map((n) => ({ ...n }));
        nodesRef.current = nodes;
        linksRef.current = graph.links;
        worldRef.current = graph.world;
        const byId = new Map<number, MutableNode>();
        for (const node of nodes) byId.set(node.id, node);
        byIdRef.current = byId;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        if (nodes.length === 0) {
          minX = 0;
          minY = 0;
          maxX = graph.world;
          maxY = graph.world;
        } else {
          for (const node of nodes) {
            minX = Math.min(minX, node.x);
            minY = Math.min(minY, node.y);
            maxX = Math.max(maxX, node.x);
            maxY = Math.max(maxY, node.y);
          }
        }
        const span = Math.max(maxX - minX, maxY - minY, 1);
        cameraRef.current = {
          cx: (minX + maxX) * 0.5,
          cy: (minY + maxY) * 0.5,
          k: clamp((graph.world * 0.72) / span, 0.35, 1.35),
        };
        focusedRef.current = null;
        hoveredRef.current = null;

        const map = new Map<number, Set<number>>();
        for (const link of graph.links) {
          if (!map.has(link.source)) map.set(link.source, new Set());
          if (!map.has(link.target)) map.set(link.target, new Set());
          map.get(link.source)!.add(link.target);
          map.get(link.target)!.add(link.source);
        }
        neighborsRef.current = map;
        setReady(true);
        schedulePaint();
      })
      .catch(() => {
        if (!alive) return;
        setReady(false);
      });
    return () => {
      alive = false;
    };
  }, [settings.mode, settings.limit, settings.focusKind, settings.kinds.join("|"), memoryEpoch]);

  const paint = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx = ctxRef.current;
    if (!ctx) {
      ctx = canvas.getContext("2d", { alpha: true });
      ctxRef.current = ctx;
    }
    if (!ctx) return;

    const nodeCount = nodesRef.current.length;
    const dpr = Math.min(window.devicePixelRatio || 1, nodeCount > 8000 ? 1.25 : nodeCount > 3000 ? 1.5 : 2);
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      ctxRef.current = canvas.getContext("2d", { alpha: true });
      ctx = ctxRef.current;
      if (!ctx) return;
    }

    const world = worldRef.current;
    const cam = cameraRef.current;
    const base = Math.min(rect.width, rect.height) / world;
    const scale = base * cam.k * dpr;
    const toScreen = (wx: number, wy: number) => ({
      x: (wx - cam.cx) * scale + w * 0.5,
      y: (wy - cam.cy) * scale + h * 0.5,
    });

    const nodes = nodesRef.current;
    const links = linksRef.current;
    const byId = byIdRef.current;
    const focus = focusedRef.current;
    const hover = hoveredRef.current;
    const nmap = neighborsRef.current;
    let focusSet: Set<number> | null = null;
    if (focus !== null) {
      focusSet = new Set<number>([focus]);
      const near = nmap.get(focus);
      if (near) near.forEach((id) => focusSet!.add(id));
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const margin = 64 * dpr;
    const inView = (x: number, y: number, r = 0) =>
      x >= -margin - r && x <= w + margin + r && y >= -margin - r && y <= h + margin + r;

    ctx.lineCap = "round";
    const linkStride =
      nodeCount > 8000
        ? cam.k < 0.35
          ? 12
          : cam.k < 0.7
            ? 7
            : 4
        : nodeCount > 3000
          ? cam.k < 0.3
            ? 8
            : cam.k < 0.6
              ? 4
              : 2
          : cam.k < 0.25
            ? 5
            : cam.k < 0.45
              ? 3
              : cam.k < 0.8
                ? 2
                : 1;
    if (cam.k > 0.12 || focusSet) {
      for (let li = 0; li < links.length; li += 1) {
        const link = links[li];
        const a = byId.get(link.source);
        const b = byId.get(link.target);
        if (!a || !b) continue;
        const linked = focusSet ? focusSet.has(a.id) && focusSet.has(b.id) : false;
        if (!linked && linkStride > 1 && li % linkStride !== 0) continue;
        const pa = toScreen(a.x, a.y);
        const pb = toScreen(b.x, b.y);
        if (!inView(pa.x, pa.y) && !inView(pb.x, pb.y)) continue;
        const palette = PALETTES[themeRef.current];
        ctx.strokeStyle = linked
          ? hexAlpha(palette.core, dimmedRef.current ? 0.2 : 0.88)
          : hexAlpha(palette.edge, dimmedRef.current ? 0.03 : focusSet ? 0.03 : 0.09);
        ctx.lineWidth = linked ? Math.max(1.4, 1.45 * dpr) : Math.max(1, dpr * 0.85);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
    }

    const labelZoomNeed =
      nodeCount > 12_000 ? LABEL_SCALE * 1.45 : nodeCount > 4_000 ? LABEL_SCALE * 1.2 : LABEL_SCALE;
    const showLabels = !dimmedRef.current && scale / dpr >= labelZoomNeed;
    const labelItems: { node: MutableNode; x: number; y: number; r: number }[] = [];

    for (const node of nodes) {
      const p = toScreen(node.x, node.y);
      const r = Math.max(1.2 * dpr, node.r * scale);
      if (!inView(p.x, p.y, r)) continue;

      const inFocus = focusSet ? focusSet.has(node.id) : true;
      const active = node.id === hover || node.id === focus || node.id < 0;
      const faded = Boolean(focusSet && !inFocus);
      const palette = PALETTES[themeRef.current];
      const color =
        node.id < 0 || active ? palette.core : tagColor(palette, node.kind);

      ctx.globalAlpha = dimmedRef.current ? 0.18 : faded ? 0.14 : 1;
      ctx.fillStyle = color;
      if (r <= 2.2 * dpr) {
        const s = Math.max(1.2 * dpr, r * 1.6);
        ctx.fillRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      if ((active || (focusSet && inFocus)) && r > 2 * dpr) {
        ctx.strokeStyle = hexAlpha(palette.edge, 0.6);
        ctx.lineWidth = Math.max(1, 1.1 * dpr);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      if (showLabels || node.cluster || (focusSet && inFocus) || active) {
        labelItems.push({ node, x: p.x, y: p.y, r });
      }
    }

    if (labelItems.length > 0) {
      const fontPx = Math.max(10, Math.round(11.5 * dpr));
      ctx.font = `${fontPx}px "Segoe UI", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const tipCap = 20 * dpr;
      const charW = fontPx * 0.56;

      for (const item of labelItems) {
        const inFocus = focusSet ? focusSet.has(item.node.id) : true;
        const prefer =
          item.node.id === hover ||
          item.node.id === focus ||
          item.node.id < 0 ||
          Boolean(focusSet?.has(item.node.id));
        if (focusSet && !showLabels && !inFocus) continue;
        const text =
          item.node.cluster && item.node.count
            ? `${item.node.title} · ${item.node.count}`
            : item.node.title;
        const boxW = text.length * charW + 10 * dpr;
        const boxH = fontPx + 5 * dpr;
        const tip = Math.min(item.r, tipCap);
        const x = item.x;
        const y = item.y - tip - boxH * 0.5 - 3 * dpr;

        const labels = PALETTES[themeRef.current];
        ctx.globalAlpha = focusSet && showLabels && !inFocus ? 0.28 : 1;
        ctx.fillStyle = hexAlpha(labels.labelBg, prefer ? 0.9 : 0.76);
        const left = x - boxW / 2;
        const top = y - boxH / 2;
        const radius = 3.5 * dpr;
        ctx.beginPath();
        ctx.moveTo(left + radius, top);
        ctx.arcTo(left + boxW, top, left + boxW, top + boxH, radius);
        ctx.arcTo(left + boxW, top + boxH, left, top + boxH, radius);
        ctx.arcTo(left, top + boxH, left, top, radius);
        ctx.arcTo(left, top, left + boxW, top, radius);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = prefer ? labels.labelInk : labels.labelMuted;
        ctx.fillText(text, x, y);
        ctx.globalAlpha = 1;
      }
    }
  };

  const schedulePaint = () => {
    if (paintRaf.current) return;
    paintRaf.current = window.requestAnimationFrame(() => {
      paintRaf.current = 0;
      paintRef.current();
    });
  };

  const paintNow = () => {
    if (paintRaf.current) {
      window.cancelAnimationFrame(paintRaf.current);
      paintRaf.current = 0;
    }
    paintRef.current();
  };

  paintRef.current = paint;

  useEffect(() => {
    if (!ready) return;
    schedulePaint();
    const ro = new ResizeObserver(() => schedulePaint());
    if (canvasRef.current) ro.observe(canvasRef.current);
    return () => {
      if (paintRaf.current) window.cancelAnimationFrame(paintRaf.current);
      paintRaf.current = 0;
      ro.disconnect();
    };
  }, [ready]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || dimmed || !ready) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const rect = canvas!.getBoundingClientRect();
      const prev = cameraRef.current;
      const world = worldRef.current;
      const factor = event.deltaY > 0 ? 0.82 : 1.22;
      const nextK = clamp(prev.k * factor, MIN_ZOOM, MAX_ZOOM);
      const base = Math.min(rect.width, rect.height) / world;
      const worldX =
        prev.cx + (event.clientX - rect.left - rect.width * 0.5) / (base * prev.k);
      const worldY =
        prev.cy + (event.clientY - rect.top - rect.height * 0.5) / (base * prev.k);
      cameraRef.current = {
        k: nextK,
        cx: worldX - (worldX - prev.cx) * (prev.k / nextK),
        cy: worldY - (worldY - prev.cy) * (prev.k / nextK),
      };
      paintNow();
    }
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [dimmed, ready]);

  function clientToWorld(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const cam = cameraRef.current;
    const base = Math.min(rect.width, rect.height) / worldRef.current;
    return {
      x: cam.cx + (clientX - rect.left - rect.width * 0.5) / (base * cam.k),
      y: cam.cy + (clientY - rect.top - rect.height * 0.5) / (base * cam.k),
    };
  }

  function hitTest(clientX: number, clientY: number) {
    const world = clientToWorld(clientX, clientY);
    const cam = cameraRef.current;
    const thresh = Math.max(10 / cam.k, 6);
    let best: MutableNode | null = null;
    let bestDist = Infinity;
    for (const node of nodesRef.current) {
      const dx = node.x - world.x;
      const dy = node.y - world.y;
      const d2 = dx * dx + dy * dy;
      const t = Math.max(node.r + 2, thresh);
      if (d2 <= t * t && d2 < bestDist) {
        best = node;
        bestDist = d2;
      }
    }
    return best;
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (dimmed || !ready) return;
    const hit = hitTest(event.clientX, event.clientY);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragMoved.current = false;
    if (hit && hit.id >= 0) {
      dragId.current = hit.id;
      const world = clientToWorld(event.clientX, event.clientY);
      hit.x = world.x;
      hit.y = world.y;
    } else if (hit && hit.id < 0) {
      dragId.current = hit.id;
    } else {
      dragId.current = null;
      if (focusedRef.current !== null) {
        focusedRef.current = null;
        hoveredRef.current = null;
      }
      panRef.current = {
        x: event.clientX,
        y: event.clientY,
        cx: cameraRef.current.cx,
        cy: cameraRef.current.cy,
      };
      paintNow();
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (dimmed || !ready) return;
    if (dragId.current !== null) {
      dragMoved.current = true;
      if (dragId.current >= 0) {
        const node = byIdRef.current.get(dragId.current);
        if (node) {
          const world = clientToWorld(event.clientX, event.clientY);
          node.x = world.x;
          node.y = world.y;
          paintNow();
        }
      }
      return;
    }

    if (panRef.current) {
      const dx = event.clientX - panRef.current.x;
      const dy = event.clientY - panRef.current.y;
      if (dx * dx + dy * dy > 16) dragMoved.current = true;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const base = Math.min(rect.width, rect.height) / worldRef.current;
      const cam = cameraRef.current;
      cameraRef.current = {
        ...cam,
        cx: panRef.current.cx - dx / (base * cam.k),
        cy: panRef.current.cy - dy / (base * cam.k),
      };
      paintNow();
      return;
    }

    const hit = hitTest(event.clientX, event.clientY);
    const next = hit ? hit.id : null;
    if (next !== hoveredRef.current) {
      hoveredRef.current = next;
      paintNow();
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    const moved = dragMoved.current;
    const id = dragId.current;
    if (id !== null && !moved) {
      const node = byIdRef.current.get(id);
      if (node?.cluster) {
        onOpenClusterRef.current?.(node.kind);
      } else {
        focusedRef.current = focusedRef.current === id ? null : id;
        paintNow();
      }
    } else if (panRef.current && !moved) {
      focusedRef.current = null;
      paintNow();
    }
    dragId.current = null;
    panRef.current = null;
    dragMoved.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      undefined;
    }
  }

  return (
    <canvas
      ref={canvasRef}
      className={`memory-graph memory-graph-canvas${dimmed ? " is-dim" : ""}`}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    />
  );
}
