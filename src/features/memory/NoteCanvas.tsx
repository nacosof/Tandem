import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { readStoredFile, type StoredFileDto } from "../../shared/api/memory";
import { useT } from "../../shared/i18n/useT";
import { IconDelete } from "../../shared/ui/IconDelete";
import {
  IconFile,
  IconPause,
  IconPlay,
  IconTrash,
  IconVolume,
  IconVolumeMute,
} from "../../shared/ui/icons";
import { ensureMedia, peekMedia } from "./mediaCache";
import {
  PHOTO_SIZE,
  TEXT_WIDTH,
  addTextNode,
  loadCanvas,
  serializeCanvas,
  syncCanvasFiles,
  type CanvasNode,
  type DropPoint,
} from "./noteBlocks";

export { NOTE_TEXT_SEP, normalizeNoteBody } from "./noteBlocks";
export type { DropPoint } from "./noteBlocks";

export type NoteFolderOption = {
  id: string;
  title: string;
};

type FileMenuState = {
  kind: "file";
  fileId: string;
  x: number;
  y: number;
  view: "root" | "folders";
};

type TextMenuState = {
  kind: "text";
  textId: string;
  x: number;
  y: number;
};

type EmptyMenuState = {
  kind: "empty";
  x: number;
  y: number;
  point: DropPoint;
};

type MenuState = FileMenuState | TextMenuState | EmptyMenuState;

type DragState = {
  id: string;
  ox: number;
  oy: number;
  startX: number;
  startY: number;
  startScrollLeft: number;
  startScrollTop: number;
  lastClientX: number;
  lastClientY: number;
  moved: boolean;
  currX: number;
  currY: number;
};

function fileKind(file: StoredFileDto) {
  if (file.kind === "image" || file.mime.startsWith("image/")) return "image";
  if (file.kind === "video" || file.mime.startsWith("video/")) return "video";
  if (file.kind === "audio" || file.mime.startsWith("audio/")) return "audio";
  return "file";
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileIdsKey(files: StoredFileDto[]) {
  return files.map((file) => file.id).join("\0");
}

function menuPos(clientX: number, clientY: number) {
  const pad = 8;
  const width = 220;
  const height = 120;
  const x = Math.min(clientX, window.innerWidth - width - pad);
  const y = Math.min(clientY, window.innerHeight - height - pad);
  return { x: Math.max(pad, x), y: Math.max(pad, y) };
}

function MediaThumb({
  file,
  onOpen,
  suppressClick,
}: {
  file: StoredFileDto;
  onOpen: () => void;
  suppressClick: boolean;
}) {
  const kind = fileKind(file);
  const [src, setSrc] = useState<string | null>(() => peekMedia(file.id)?.src ?? null);

  useEffect(() => {
    let alive = true;
    const cached = peekMedia(file.id);
    if (cached) {
      setSrc(cached.src);
      return;
    }
    void ensureMedia(file.id)
      .then((loaded) => {
        if (alive) setSrc(loaded.src);
      })
      .catch(() => {
        if (alive) setSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [file.id]);

  return (
    <button
      type="button"
      className="memory-note-media"
      onClick={(event) => {
        if (suppressClick || event.ctrlKey || event.metaKey) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        onOpen();
      }}
    >
      {kind === "video" ? (
        src ? <video src={src} muted preload="metadata" /> : <div className="memory-file-skel" />
      ) : src ? (
        <img src={src} alt="" />
      ) : (
        <div className="memory-file-skel" />
      )}
    </button>
  );
}

type Props = {
  entryId: string;
  text: string;
  files: StoredFileDto[];
  filesReady: boolean;
  folders: NoteFolderOption[];
  disabled?: boolean;
  onTextChange: (value: string) => void;
  onTextCommit: () => void;
  onLayoutCommit: () => void;
  onOpenFile: (fileId: string) => void;
  onRemoveFile: (fileId: string) => void;
  onRemoveFiles: (fileIds: string[]) => void;
  onMoveFile: (fileId: string, memoryId: string) => void;
  onAttachAt: (point: DropPoint) => void;
};

export function NoteCanvas({
  entryId,
  text,
  files,
  filesReady,
  folders,
  disabled,
  onTextChange,
  onTextCommit,
  onLayoutCommit,
  onOpenFile,
  onRemoveFile,
  onRemoveFiles,
  onMoveFile,
  onAttachAt,
}: Props) {
  const t = useT();
  const boardRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const textRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const nodeEls = useRef<Record<string, HTMLDivElement | null>>({});
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectedRef = useRef(selected);
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const activeTextIdRef = useRef<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragMovedRef = useRef(false);
  selectedRef.current = selected;
  const nodesRef = useRef<CanvasNode[]>([]);
  const textPropRef = useRef(text);
  const [nodes, setNodes] = useState<CanvasNode[]>(() =>
    loadCanvas(text).nodes.filter((node) => node.type !== "text" || node.value.trim()),
  );
  const idsKey = fileIdsKey(files);
  nodesRef.current = nodes;
  textPropRef.current = text;
  activeTextIdRef.current = activeTextId;

  const fileMap = new Map(files.map((file) => [file.id, file]));
  const moveTargets = folders.filter((folder) => folder.id !== entryId);

  const onTextCommitRef = useRef(onTextCommit);
  onTextCommitRef.current = onTextCommit;
  const onTextChangeRef = useRef(onTextChange);
  onTextChangeRef.current = onTextChange;
  const onLayoutCommitRef = useRef(onLayoutCommit);
  onLayoutCommitRef.current = onLayoutCommit;
  const onOpenFileRef = useRef(onOpenFile);
  onOpenFileRef.current = onOpenFile;

  useEffect(() => {
    if (!filesReady) return;
    const ids = files.map((file) => file.id);
    setNodes((prev) => {
      const present = new Set(
        prev.filter((node) => node.type === "file").map((node) => node.id),
      );
      const bodyNodes = loadCanvas(textPropRef.current).nodes;
      const bodyIds = new Set(bodyNodes.map((node) => node.id));
      const incoming = bodyNodes.filter(
        (node) => node.type === "file" && ids.includes(node.id) && !present.has(node.id),
      );
      const synced = syncCanvasFiles({ v: 1, nodes: [...prev, ...incoming] }, ids).nodes;
      const next = synced.filter(
        (node) =>
          node.type === "file" ||
          bodyIds.has(node.id) ||
          node.id === activeTextIdRef.current,
      );
      nodesRef.current = next;
      return next;
    });
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const alive = new Set(files.map((file) => file.id));
      const bodyIds = new Set(loadCanvas(textPropRef.current).nodes.map((node) => node.id));
      const next = new Set([...prev].filter((id) => alive.has(id) || bodyIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [filesReady, idsKey]);

  useEffect(() => {
    for (const node of nodes) {
      if (node.type !== "text") continue;
      const el = textRefs.current[node.id];
      if (!el) continue;
      if (document.activeElement === el) continue;
      if ((el.innerText ?? "") !== node.value) el.innerText = node.value;
    }
  }, [nodes]);

  useEffect(() => {
    if (!activeTextId) return;
    const el = textRefs.current[activeTextId];
    if (!el) return;
    el.focus();
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }, [activeTextId]);

  useEffect(() => {
    if (!menu) return;
    function onPointerDown(event: MouseEvent) {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenu(null);
    }
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (selectedRef.current.size === 0) return;
      setSelected(new Set());
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function commitNodes(next: CanvasNode[]) {
    const active = activeTextIdRef.current;
    const cleaned = next.filter(
      (node) => node.type !== "text" || node.value.trim() || node.id === active,
    );
    nodesRef.current = cleaned;
    setNodes(cleaned);
    onTextChange(serializeCanvas({ v: 1, nodes: cleaned }));
  }

  function updateNode(id: string, patch: Partial<CanvasNode>) {
    commitNodes(
      nodesRef.current.map((node) =>
        node.id === id ? ({ ...node, ...patch } as CanvasNode) : node,
      ),
    );
  }

  function removeTextNode(id: string) {
    const next = nodesRef.current.filter((node) => node.id !== id);
    if (activeTextId === id) setActiveTextId(null);
    setSelected((prev) => {
      if (!prev.has(id)) return prev;
      const nextSelected = new Set(prev);
      nextSelected.delete(id);
      return nextSelected;
    });
    commitNodes(next);
    onTextCommit();
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
  }

  function deleteSelected() {
    const ids = [...selectedRef.current];
    if (ids.length === 0) return;
    setMenu(null);
    onRemoveFiles(ids);
  }

  function boardPoint(event: { clientX: number; clientY: number }): DropPoint {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: 16, y: 16 };
    const x = event.clientX - rect.left + (boardRef.current?.scrollLeft ?? 0);
    const y = event.clientY - rect.top + (boardRef.current?.scrollTop ?? 0);
    return { x: Math.max(0, x), y: Math.max(0, y) };
  }

  function onBoardContextMenu(event: ReactMouseEvent) {
    if (disabled) return;
    const target = event.target as HTMLElement;
    if (target.closest(".memory-free-node")) return;
    event.preventDefault();
    const point = boardPoint(event);
    const pos = menuPos(event.clientX, event.clientY);
    setMenu({ kind: "empty", ...pos, point });
  }

  function onFileContextMenu(fileId: string, event: ReactMouseEvent) {
    if (disabled) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey) {
      toggleSelected(fileId);
      return;
    }
    const pos = menuPos(event.clientX, event.clientY);
    setMenu({ kind: "file", fileId, ...pos, view: "root" });
  }

  function onTextContextMenu(textId: string, event: ReactMouseEvent) {
    if (disabled) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey) {
      toggleSelected(textId);
      return;
    }
    const pos = menuPos(event.clientX, event.clientY);
    setMenu({ kind: "text", textId, ...pos });
  }

  const dragListenersRef = useRef<{
    move: (event: PointerEvent) => void;
    up: () => void;
    scroll: () => void;
    scroller: HTMLElement | null;
  } | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);

  function scrollParent() {
    return (boardRef.current?.closest(".memory-main-body") as HTMLElement | null) ?? null;
  }

  function stopAutoScroll() {
    if (autoScrollRafRef.current == null) return;
    window.cancelAnimationFrame(autoScrollRafRef.current);
    autoScrollRafRef.current = null;
  }

  function stopDragListeners() {
    const listeners = dragListenersRef.current;
    if (!listeners) return;
    window.removeEventListener("pointermove", listeners.move);
    window.removeEventListener("pointerup", listeners.up);
    window.removeEventListener("pointercancel", listeners.up);
    listeners.scroller?.removeEventListener("scroll", listeners.scroll);
    dragListenersRef.current = null;
  }

  function applyDragVisual(state: DragState) {
    const scroller = scrollParent();
    const scrollDx = (scroller?.scrollLeft ?? 0) - state.startScrollLeft;
    const scrollDy = (scroller?.scrollTop ?? 0) - state.startScrollTop;
    const x = Math.max(0, state.startX + (state.lastClientX - state.ox) + scrollDx);
    const y = Math.max(0, state.startY + (state.lastClientY - state.oy) + scrollDy);
    state.currX = x;
    state.currY = y;
    const el = nodeEls.current[state.id];
    if (el) {
      el.style.transform = `translate3d(${x - state.startX}px, ${y - state.startY}px, 0)`;
    }
    const board = boardRef.current;
    if (board) {
      const need = Math.ceil(y + 520);
      const current = board.offsetHeight;
      if (need > current) board.style.minHeight = `${need}px`;
    }
  }

  function autoScrollFrame() {
    const state = dragRef.current;
    if (!state?.moved) {
      autoScrollRafRef.current = null;
      return;
    }
    const scroller = scrollParent();
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      const edge = 64;
      const maxSpeed = 22;
      let dx = 0;
      let dy = 0;
      const { lastClientX: cx, lastClientY: cy } = state;
      if (cy > rect.bottom - edge) {
        dy = Math.ceil(((cy - (rect.bottom - edge)) / edge) * maxSpeed);
      } else if (cy < rect.top + edge) {
        dy = -Math.ceil(((rect.top + edge - cy) / edge) * maxSpeed);
      }
      if (cx > rect.right - edge) {
        dx = Math.ceil(((cx - (rect.right - edge)) / edge) * maxSpeed);
      } else if (cx < rect.left + edge) {
        dx = -Math.ceil(((rect.left + edge - cx) / edge) * maxSpeed);
      }
      if (dx || dy) {
        scroller.scrollLeft += dx;
        scroller.scrollTop += dy;
        applyDragVisual(state);
      }
    }
    autoScrollRafRef.current = window.requestAnimationFrame(autoScrollFrame);
  }

  function ensureAutoScroll() {
    if (autoScrollRafRef.current != null) return;
    autoScrollRafRef.current = window.requestAnimationFrame(autoScrollFrame);
  }

  function finishDrag() {
    const state = dragRef.current;
    dragRef.current = null;
    stopAutoScroll();
    stopDragListeners();
    if (!state) return;
    const el = nodeEls.current[state.id];
    el?.classList.remove("is-dragging");
    if (el) {
      el.style.transform = "";
      el.style.willChange = "";
    }
    if (!state.moved) {
      const node = nodesRef.current.find((item) => item.id === state.id);
      if (node?.type === "file") onOpenFileRef.current(state.id);
      return;
    }
    if (el) {
      el.style.left = `${state.currX}px`;
      el.style.top = `${state.currY}px`;
    }
    const next = nodesRef.current.map((node) =>
      node.id === state.id ? { ...node, x: state.currX, y: state.currY } : node,
    );
    nodesRef.current = next;
    setNodes(next);
    onTextChangeRef.current(serializeCanvas({ v: 1, nodes: next }));
    onLayoutCommitRef.current();
    window.setTimeout(() => {
      dragMovedRef.current = false;
    }, 0);
  }

  useEffect(() => () => {
    stopAutoScroll();
    stopDragListeners();
  }, []);

  function startDrag(node: CanvasNode, event: ReactPointerEvent) {
    if (disabled || event.button !== 0) return;
    if (dragRef.current) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      toggleSelected(node.id);
      return;
    }
    if (selectedRef.current.size > 0 && !selectedRef.current.has(node.id)) {
      clearSelection();
    }
    const target = event.target as HTMLElement;
    if (node.type === "text") {
      const onHandle = Boolean(target.closest(".memory-free-drag"));
      if (!onHandle && activeTextId !== node.id) {
        setActiveTextId(node.id);
        return;
      }
      if (!onHandle && target.closest('[contenteditable="true"]')) return;
      event.preventDefault();
    }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const scroller = scrollParent();
    dragMovedRef.current = false;
    dragRef.current = {
      id: node.id,
      ox: event.clientX,
      oy: event.clientY,
      startX: node.x,
      startY: node.y,
      startScrollLeft: scroller?.scrollLeft ?? 0,
      startScrollTop: scroller?.scrollTop ?? 0,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      moved: false,
      currX: node.x,
      currY: node.y,
    };
    const move = (moveEvent: PointerEvent) => {
      const state = dragRef.current;
      if (!state) return;
      state.lastClientX = moveEvent.clientX;
      state.lastClientY = moveEvent.clientY;
      const dx = moveEvent.clientX - state.ox;
      const dy = moveEvent.clientY - state.oy;
      if (!state.moved && Math.hypot(dx, dy) < 4) return;
      if (!state.moved) {
        state.moved = true;
        dragMovedRef.current = true;
        const nodeEl = nodeEls.current[state.id];
        nodeEl?.classList.add("is-dragging");
        if (nodeEl) nodeEl.style.willChange = "transform";
        ensureAutoScroll();
      }
      applyDragVisual(state);
    };
    const onScroll = () => {
      const state = dragRef.current;
      if (state?.moved) applyDragVisual(state);
    };
    const up = () => finishDrag();
    dragListenersRef.current = { move, up, scroll: onScroll, scroller };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    scroller?.addEventListener("scroll", onScroll, { passive: true });
  }

  const boardHeight = Math.max(
    640,
    ...nodes.map((node) =>
      node.type === "file" ? node.y + node.h + 48 : node.y + 120,
    ),
  );

  const selectedCount = selected.size;

  return (
    <div className="memory-canvas-shell">
      {selectedCount > 0 ? (
        <div className="memory-selection-bar">
          <span>
            {t("memory.selectedCount").replace("{count}", String(selectedCount))}
          </span>
          <div className="memory-selection-actions">
            <button
              type="button"
              className="memory-trash-btn"
              aria-label={t("memory.deleteSelected")}
              title={t("memory.deleteSelected")}
              disabled={disabled}
              onClick={() => deleteSelected()}
            >
              <IconTrash />
            </button>
            <IconDelete
              className="is-neutral"
              aria-label={t("memory.clearSelection")}
              title={t("memory.clearSelection")}
              onClick={clearSelection}
            />
          </div>
        </div>
      ) : null}
    <div
      ref={boardRef}
      className="memory-free-canvas"
      style={{ minHeight: boardHeight }}
      onContextMenu={onBoardContextMenu}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          setActiveTextId(null);
          if (selectedRef.current.size > 0 && !event.ctrlKey && !event.metaKey) {
            clearSelection();
          }
        }
      }}
    >
      {nodes.map((node) => {
        if (node.type === "text") {
          const isActive = activeTextId === node.id;
          const isEmpty = !node.value.trim();
          const isSelected = selected.has(node.id);
          if (isEmpty && !isActive) return null;
          return (
            <div
              key={node.id}
              ref={(el) => {
                nodeEls.current[node.id] = el;
              }}
              className={`memory-free-node is-text${isActive ? " is-active" : " is-plain"}${isSelected ? " is-selected" : ""}`}
              style={{ left: node.x, top: node.y, width: node.w || TEXT_WIDTH }}
              onPointerDown={(event) => startDrag(node, event)}
              onContextMenu={(event) => onTextContextMenu(node.id, event)}
            >
              <div className="memory-free-drag" aria-hidden="true" />
              <div
                ref={(el) => {
                  textRefs.current[node.id] = el;
                }}
                className="memory-note-editor memory-free-editor"
                contentEditable={!disabled}
                role="textbox"
                aria-multiline="true"
                aria-label={t("memory.note")}
                suppressContentEditableWarning
                onFocus={() => setActiveTextId(node.id)}
                onInput={(event) => {
                  const value = (event.currentTarget.innerText ?? "").replace(/\n$/, "");
                  updateNode(node.id, { value } as Partial<CanvasNode>);
                }}
                onBlur={() => {
                  const el = textRefs.current[node.id];
                  const value = (el?.innerText ?? "").replace(/\n$/, "").trim();
                  if (!value) {
                    removeTextNode(node.id);
                    return;
                  }
                  const current = nodesRef.current.find((item) => item.id === node.id);
                  if (current?.type === "text" && current.value !== value) {
                    updateNode(node.id, { value } as Partial<CanvasNode>);
                  }
                  setActiveTextId((cur) => (cur === node.id ? null : cur));
                  onTextCommit();
                }}
              />
            </div>
          );
        }

        const file = fileMap.get(node.id);
        if (!file) return null;
        const kind = fileKind(file);
        if (kind !== "image" && kind !== "video") {
          const isAudioNode = kind === "audio";
          const isSelected = selected.has(node.id);
          return (
            <div
              key={node.id}
              ref={(el) => {
                nodeEls.current[node.id] = el;
              }}
              className={`memory-free-node is-file${isAudioNode ? " is-audio" : ""}${isSelected ? " is-selected" : ""}`}
              style={{
                left: node.x,
                top: node.y,
                width: isAudioNode ? Math.max(node.w, 280) : Math.max(node.w, 240),
              }}
              onPointerDown={(event) => startDrag(node, event)}
              onContextMenu={(event) => onFileContextMenu(node.id, event)}
            >
              <OtherFile file={file} onOpen={() => onOpenFile(file.id)} />
            </div>
          );
        }

        const isSelected = selected.has(node.id);
        return (
          <div
            key={node.id}
            ref={(el) => {
              nodeEls.current[node.id] = el;
            }}
            className={`memory-free-node is-media${isSelected ? " is-selected" : ""}`}
            style={{
              left: node.x,
              top: node.y,
              width: node.w || PHOTO_SIZE,
              height: node.h || PHOTO_SIZE,
            }}
            onPointerDown={(event) => startDrag(node, event)}
            onContextMenu={(event) => onFileContextMenu(node.id, event)}
          >
            <div className="memory-note-media-wrap" style={{ width: "100%", height: "100%" }}>
              <MediaThumb
                file={file}
                suppressClick={false}
                onOpen={() => {
                  if (dragMovedRef.current) return;
                  onOpenFile(file.id);
                }}
              />
            </div>
          </div>
        );
      })}

      {menu?.kind === "empty" && (
        <div
          ref={menuRef}
          className="memory-file-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
        >
          <button
            type="button"
            className="memory-file-menu-item"
            role="menuitem"
            onClick={() => {
              const point = menu.point;
              setMenu(null);
              const nextBody = addTextNode(
                serializeCanvas({ v: 1, nodes: nodesRef.current }),
                point,
              );
              const next = loadCanvas(nextBody).nodes;
              const created = [...next].reverse().find((node) => node.type === "text");
              if (created) {
                activeTextIdRef.current = created.id;
                setActiveTextId(created.id);
              }
              commitNodes(next);
            }}
          >
            {t("memory.addText")}
          </button>
          <button
            type="button"
            className="memory-file-menu-item"
            role="menuitem"
            onClick={() => {
              const point = menu.point;
              setMenu(null);
              onAttachAt(point);
            }}
          >
            {t("memory.attachHere")}
          </button>
        </div>
      )}

      {menu?.kind === "text" && (
        <div
          ref={menuRef}
          className="memory-file-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
        >
          <button
            type="button"
            className="memory-file-menu-item"
            role="menuitem"
            onClick={() => {
              const id = menu.textId;
              setMenu(null);
              toggleSelected(id);
            }}
          >
            {selected.has(menu.textId) ? t("memory.deselect") : t("memory.select")}
          </button>
          {selectedCount > 0 ? (
            <button
              type="button"
              className="memory-file-menu-item is-danger"
              role="menuitem"
              onClick={() => deleteSelected()}
            >
              {t("memory.deleteSelected")}
            </button>
          ) : (
            <button
              type="button"
              className="memory-file-menu-item is-danger"
              role="menuitem"
              onClick={() => {
                const id = menu.textId;
                setMenu(null);
                removeTextNode(id);
              }}
            >
              {t("memory.removeFile")}
            </button>
          )}
        </div>
      )}

      {menu?.kind === "file" && (
        <div
          ref={menuRef}
          className="memory-file-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
        >
          {menu.view === "root" ? (
            <>
              <button
                type="button"
                className="memory-file-menu-item"
                role="menuitem"
                onClick={() => {
                  const id = menu.fileId;
                  setMenu(null);
                  toggleSelected(id);
                }}
              >
                {selected.has(menu.fileId) ? t("memory.deselect") : t("memory.select")}
              </button>
              <button
                type="button"
                className="memory-file-menu-item"
                role="menuitem"
                onClick={() => setMenu({ ...menu, view: "folders" })}
              >
                {t("memory.forwardFile")}
              </button>
              {selectedCount > 0 ? (
                <button
                  type="button"
                  className="memory-file-menu-item is-danger"
                  role="menuitem"
                  onClick={() => deleteSelected()}
                >
                  {t("memory.deleteSelected")}
                </button>
              ) : (
                <button
                  type="button"
                  className="memory-file-menu-item is-danger"
                  role="menuitem"
                  onClick={() => {
                    const id = menu.fileId;
                    setMenu(null);
                    onRemoveFile(id);
                  }}
                >
                  {t("memory.removeFile")}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="memory-file-menu-item is-muted"
                role="menuitem"
                onClick={() => setMenu({ ...menu, view: "root" })}
              >
                {t("memory.forwardBack")}
              </button>
              <div className="memory-file-menu-label">{t("memory.forwardPick")}</div>
              {moveTargets.length === 0 ? (
                <div className="memory-file-menu-empty">{t("memory.forwardEmpty")}</div>
              ) : (
                <div className="memory-file-menu-list">
                  {moveTargets.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      className="memory-file-menu-item"
                      role="menuitem"
                      onClick={() => {
                        const id = menu.fileId;
                        setMenu(null);
                        onMoveFile(id, folder.id);
                      }}
                    >
                      {folder.title}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
    </div>
  );
}

function formatAudioTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function AudioCard({ file }: { file: StoredFileDto }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const volumeWrapRef = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const lastVolumeRef = useRef(1);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    readStoredFile(file.id)
      .then((content) => {
        if (!alive) return;
        const binary = atob(content.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: content.mime }));
        setSrc(objectUrl);
      })
      .catch(() => {
        if (alive) setSrc(null);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = muted;
  }, [volume, muted, src]);

  useEffect(() => {
    if (!volumeOpen) return;
    function onDown(event: MouseEvent) {
      if (volumeWrapRef.current?.contains(event.target as Node)) return;
      setVolumeOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setVolumeOpen(false);
    }
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [volumeOpen]);

  async function togglePlay(event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !src) return;
    if (audio.paused) {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
      return;
    }
    audio.pause();
    setPlaying(false);
  }

  function onSeek(event: ChangeEvent<HTMLInputElement>) {
    const audio = audioRef.current;
    const next = Number(event.target.value);
    setCurrent(next);
    if (audio) audio.currentTime = next;
  }

  function applyVolume(next: number) {
    const clamped = Math.min(1, Math.max(0, next));
    setVolume(clamped);
    if (clamped > 0) {
      lastVolumeRef.current = clamped;
      setMuted(false);
    } else {
      setMuted(true);
    }
  }

  function volumeFromPointer(clientY: number, track: HTMLElement) {
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return;
    applyVolume(1 - (clientY - rect.top) / rect.height);
  }

  function onVolumePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!src) return;
    const track = event.currentTarget;
    track.setPointerCapture(event.pointerId);
    volumeFromPointer(event.clientY, track);
  }

  function onVolumePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    volumeFromPointer(event.clientY, event.currentTarget);
  }

  function toggleVolumeOpen(event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    setVolumeOpen((open) => !open);
  }

  function stopNodeDrag(event: { stopPropagation: () => void }) {
    event.stopPropagation();
  }

  const shownVolume = muted ? 0 : volume;

  return (
    <div className="memory-audio-card">
      {src ? <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
      /> : null}
      <button
        type="button"
        className="memory-audio-play"
        aria-label={playing ? "Pause" : "Play"}
        disabled={!src}
        onPointerDown={stopNodeDrag}
        onClick={togglePlay}
      >
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <strong className="memory-audio-name" title={file.name}>
        {file.name}
      </strong>
      <input
        type="range"
        className="memory-audio-range"
        min={0}
        max={duration || 0}
        step={0.1}
        value={Math.min(current, duration || 0)}
        disabled={!src || duration <= 0}
        onPointerDown={stopNodeDrag}
        onChange={onSeek}
      />
      <span className="memory-audio-time">
        {formatAudioTime(current)} / {formatAudioTime(duration)}
      </span>
      <div
        ref={volumeWrapRef}
        className={`memory-audio-volume${volumeOpen ? " is-open" : ""}`}
        onPointerDown={stopNodeDrag}
      >
        {volumeOpen ? (
          <div className="memory-audio-volume-pop">
            <div
              className="memory-audio-volume-track"
              role="slider"
              aria-orientation="vertical"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(shownVolume * 100)}
              tabIndex={0}
              onPointerDown={onVolumePointerDown}
              onPointerMove={onVolumePointerMove}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  applyVolume(shownVolume + 0.05);
                }
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  applyVolume(shownVolume - 0.05);
                }
              }}
            >
              <div
                className="memory-audio-volume-fill"
                style={{ height: `${shownVolume * 100}%` }}
              />
              <div
                className="memory-audio-volume-thumb"
                style={{ bottom: `${shownVolume * 100}%` }}
              />
            </div>
          </div>
        ) : null}
        <button
          type="button"
          className="memory-audio-mute"
          aria-label="Volume"
          aria-expanded={volumeOpen}
          disabled={!src}
          onClick={toggleVolumeOpen}
        >
          {muted || volume === 0 ? <IconVolumeMute /> : <IconVolume />}
        </button>
      </div>
    </div>
  );
}

function OtherFile({
  file,
  onOpen,
}: {
  file: StoredFileDto;
  onOpen: () => void;
}) {
  const t = useT();
  const kind = fileKind(file);

  if (kind === "audio") return <AudioCard file={file} />;

  return (
    <div className="memory-note-extra">
      <div className="memory-file-card is-row">
        <button
          type="button"
          className="memory-file-card-main"
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            onOpen();
          }}
        >
          <IconFile />
          <span className="memory-file-meta-text">
            <strong>{file.name}</strong>
            <em>
              {formatSize(file.sizeBytes)} · {t("memory.openFile")}
            </em>
          </span>
        </button>
      </div>
    </div>
  );
}
