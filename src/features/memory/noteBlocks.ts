export const NOTE_TEXT_SEP = "\n\n\u241F\n\n";
export const FILE_MARK_RE = /\u241Efile:([^\u241E\n]+)\u241E/g;
export const PHOTO_SIZE = 450;
export const TEXT_WIDTH = 320;

export type CanvasNode =
  | { type: "text"; id: string; x: number; y: number; w: number; value: string }
  | { type: "file"; id: string; x: number; y: number; w: number; h: number };

export type CanvasDoc = {
  v: 1;
  nodes: CanvasNode[];
};

export type NoteCaret = {
  textIndex: number;
  offset: number;
};

export type DropPoint = {
  x: number;
  y: number;
};

function newTextId() {
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyCanvas(): CanvasDoc {
  return { v: 1, nodes: [] };
}

export function parseCanvas(body: string): CanvasDoc | null {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const data = JSON.parse(trimmed) as CanvasDoc;
    if (data?.v !== 1 || !Array.isArray(data.nodes)) return null;
    return data;
  } catch {
    return null;
  }
}

export function serializeCanvas(doc: CanvasDoc) {
  return JSON.stringify(doc);
}

export function canvasPlainText(body: string) {
  const canvas = parseCanvas(body);
  if (!canvas) return body;
  return canvas.nodes
    .filter((node): node is Extract<CanvasNode, { type: "text" }> => node.type === "text")
    .map((node) => node.value.trim())
    .filter(Boolean)
    .join("\n\n");
}

function legacyFileIds(body: string) {
  const ids: string[] = [];
  const re = new RegExp(FILE_MARK_RE.source, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(body))) ids.push(match[1]);
  return ids;
}

function legacyTexts(body: string) {
  const hasMarks = new RegExp(FILE_MARK_RE.source).test(body);
  if (hasMarks) {
    const before: string[] = [];
    const after: string[] = [];
    let seenFile = false;
    const re = new RegExp(FILE_MARK_RE.source, "g");
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(body))) {
      const chunk = body.slice(last, match.index).replace(/^\n+|\n+$/g, "").trim();
      if (chunk) {
        if (!seenFile) before.push(chunk);
        else after.push(chunk);
      }
      seenFile = true;
      last = match.index + match[0].length;
    }
    const tail = body.slice(last).replace(/^\n+|\n+$/g, "").trim();
    if (tail) after.push(tail);
    return { above: before.join("\n\n"), below: after.join("\n\n") };
  }
  const sep = body.indexOf(NOTE_TEXT_SEP);
  if (sep >= 0) {
    return {
      above: body.slice(0, sep).trim(),
      below: body.slice(sep + NOTE_TEXT_SEP.length).trim(),
    };
  }
  return { above: body.trim(), below: "" };
}

export function loadCanvas(body: string): CanvasDoc {
  const existing = parseCanvas(body);
  if (existing) {
    return {
      v: 1,
      nodes: existing.nodes.map((node) => ({ ...node })),
    };
  }
  return migrateToCanvas(body, legacyFileIds(body));
}

export function migrateToCanvas(body: string, fileIds: string[]): CanvasDoc {
  const existing = parseCanvas(body);
  if (existing) return syncCanvasFiles(existing, fileIds);

  const nodes: CanvasNode[] = [];
  const texts = legacyTexts(body);
  let y = 16;
  if (texts.above) {
    nodes.push({ type: "text", id: newTextId(), x: 16, y, w: TEXT_WIDTH, value: texts.above });
    y += 72;
  }
  const ids = fileIds.length > 0 ? [...new Set(fileIds)] : legacyFileIds(body);
  for (const id of ids) {
    nodes.push({
      type: "file",
      id,
      x: 16,
      y,
      w: PHOTO_SIZE,
      h: PHOTO_SIZE,
    });
    y += PHOTO_SIZE + 14;
  }
  if (texts.below) {
    nodes.push({
      type: "text",
      id: newTextId(),
      x: 16,
      y: nodes.length === 0 ? 16 : y,
      w: TEXT_WIDTH,
      value: texts.below,
    });
  }
  if (nodes.length === 0) return emptyCanvas();
  return { v: 1, nodes };
}

export function syncCanvasFiles(doc: CanvasDoc, fileIds: string[]): CanvasDoc {
  const wanted = new Set(fileIds);
  const nodes = doc.nodes.filter(
    (node) => node.type === "text" || wanted.has(node.id),
  );
  const present = new Set(
    nodes.filter((node) => node.type === "file").map((node) => node.id),
  );
  let y = 16;
  for (const node of nodes) {
    if (node.type === "file") y = Math.max(y, node.y + node.h + 14);
    if (node.type === "text") y = Math.max(y, node.y + 64);
  }
  for (const id of fileIds) {
    if (present.has(id)) continue;
    nodes.push({
      type: "file",
      id,
      x: 16,
      y,
      w: PHOTO_SIZE,
      h: PHOTO_SIZE,
    });
    y += PHOTO_SIZE + 14;
  }
  return { v: 1, nodes };
}

export function normalizeNoteBody(body: string, fileIds: string[]) {
  const doc = migrateToCanvas(body, fileIds);
  doc.nodes = doc.nodes.filter((node) => node.type !== "text" || node.value.trim());
  return serializeCanvas(doc);
}

export function insertFilesIntoBody(
  body: string,
  fileIds: string[],
  point: DropPoint | null,
) {
  if (fileIds.length === 0) return body;
  const doc = loadCanvas(body);
  const existing = new Set(
    doc.nodes.filter((node) => node.type === "file").map((node) => node.id),
  );
  let x = point?.x ?? 16;
  let y = point?.y ?? 16;
  for (const node of doc.nodes) {
    if (node.type !== "file") continue;
    y = Math.max(y, node.y + node.h + 14);
  }
  if (point) {
    x = Math.max(0, point.x);
    y = Math.max(0, point.y);
  }
  for (const id of fileIds) {
    if (existing.has(id)) continue;
    doc.nodes.push({
      type: "file",
      id,
      x,
      y,
      w: PHOTO_SIZE,
      h: PHOTO_SIZE,
    });
    x += 24;
    y += 24;
  }
  return serializeCanvas(doc);
}

export function removeFileFromBody(body: string, fileId: string) {
  const doc = loadCanvas(body);
  doc.nodes = doc.nodes.filter((node) => !(node.type === "file" && node.id === fileId));
  if (doc.nodes.length === 0) return serializeCanvas(emptyCanvas());
  return serializeCanvas(doc);
}

export function removeNodesFromBody(body: string, nodeIds: string[]) {
  if (nodeIds.length === 0) return body;
  const drop = new Set(nodeIds);
  const doc = loadCanvas(body);
  doc.nodes = doc.nodes.filter((node) => !drop.has(node.id));
  if (doc.nodes.length === 0) return serializeCanvas(emptyCanvas());
  return serializeCanvas(doc);
}

export function addTextNode(body: string, point: DropPoint) {
  const doc = loadCanvas(body);
  doc.nodes.push({
    type: "text",
    id: newTextId(),
    x: Math.max(0, point.x),
    y: Math.max(0, point.y),
    w: TEXT_WIDTH,
    value: "",
  });
  return serializeCanvas(doc);
}

export function updateCanvasNodes(_body: string, nodes: CanvasNode[]) {
  return serializeCanvas({ v: 1, nodes });
}

export function sanitizeNoteBody(body: string) {
  if (parseCanvas(body)) return body.trim();
  return body
    .split(NOTE_TEXT_SEP)
    .map((chunk) =>
      chunk
        .split(/\n\n+/)
        .map((part) => part.trim())
        .filter(
          (part) =>
            part &&
            !/^\[(photo|image|video|audio|file|folder):\s*.+\]$/i.test(part),
        )
        .join("\n\n"),
    )
    .join(NOTE_TEXT_SEP);
}
