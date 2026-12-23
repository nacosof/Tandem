import {
  DragEvent,
  FormEvent,
  ClipboardEvent as ReactClipboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useNavigate } from "react-router-dom";
import { createChat, deleteChat, getChatMessages, listChats } from "../../shared/api/chats";
import { askMemory, chatMemory, listMemory, prepareChatAttachments, syncMemory } from "../../shared/api/memory";
import {
  clearProvider,
  listProviders,
  setActiveProvider,
  type ProviderStatus,
} from "../../shared/api/providers";
import { GRAPH_ALL_LIMIT } from "../../shared/api/graph";
import type { AskResult, ChatMessage, ChatSession, MemoryItem } from "../../shared/api/types";
import { useT } from "../../shared/i18n/useT";
import { collectTags, recentTags, tagLabel, tagMark, tagMatches, tagsText } from "../../shared/memoryTags";
import { IconDelete } from "../../shared/ui/IconDelete";
import { IconArrowUp, IconChevron, IconPaperclip, IconPlus } from "../../shared/ui/icons";
import { useCaptureModal } from "../capture/CaptureModalContext";
import { useSettingsModal } from "../settings/SettingsModalContext";
import {
  collectFromClipboard,
  collectFromDataTransfer,
  collectFromFileList,
  displayContent,
  pendingFromChat,
  PendingAttachment,
  revokeAll,
  revokeAttachment,
  toChatAttachments,
} from "./attachments";
import { AskMarkdown } from "./AskMarkdown";
import { AskUserMessage } from "./AskUserMessage";
import {
  ALL_KINDS,
  loadGraphSettings,
  saveGraphSettings,
  showsAllTags,
  type GraphSettings,
} from "./graphSettings";
import { MemoryGraph } from "./MemoryGraph";

type Mode = "search" | "chat";
type MenuId = "model" | "mode" | "chats" | "graph" | "graphKinds" | null;

const ACTIVE_CHAT_KEY = "mmc.activeChatId";
const SEARCH_RESULT_KEY = "mmc.askSearchResult";

function readSavedSearch(): AskResult | null {
  try {
    const raw = sessionStorage.getItem(SEARCH_RESULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AskResult;
    if (!parsed || typeof parsed.answer !== "string" || !Array.isArray(parsed.items)) return null;
    const items = parsed.items.filter(
      (item) =>
        item &&
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        typeof item.tags === "string" &&
        typeof item.body === "string" &&
        typeof item.kind === "string" &&
        typeof item.createdAt === "string" &&
        typeof item.related === "string",
    );
    return { query: typeof parsed.query === "string" ? parsed.query : "", answer: parsed.answer, items };
  } catch {
    return null;
  }
}

export function AskPage() {
  const t = useT();
  const navigate = useNavigate();
  const { open: settingsOpen, openSettings } = useSettingsModal();
  const { open: captureOpen, memoryEpoch } = useCaptureModal();
  const [mode, setMode] = useState<Mode>("search");
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [pendingChatIds, setPendingChatIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AskResult | null>(() => readSavedSearch());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [tagQuery, setTagQuery] = useState("");
  const [leavingChatId, setLeavingChatId] = useState<string | null>(null);
  const [graphSettings, setGraphSettings] = useState<GraphSettings>(() => loadGraphSettings());
  const [graphItems, setGraphItems] = useState<MemoryItem[]>([]);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tagSearchRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const attachmentsRef = useRef(attachments);
  const modeRef = useRef(mode);
  const activeChatIdRef = useRef(activeChatId);
  const captureOpenRef = useRef(captureOpen);
  attachmentsRef.current = attachments;
  modeRef.current = mode;
  activeChatIdRef.current = activeChatId;
  captureOpenRef.current = captureOpen;

  const configured = useMemo(
    () => providers.filter((item) => item.configured),
    [providers],
  );
  const active = useMemo(
    () => providers.find((item) => item.isActive && item.configured) ?? configured[0] ?? null,
    [providers, configured],
  );
  const activeChat = useMemo(
    () => chats.find((item) => item.id === activeChatId) ?? null,
    [chats, activeChatId],
  );
  const modelLabel = active
    ? `${active.meta.name} · ${active.config.model || active.meta.defaultModel}`
    : "API";
  const chatLabel = activeChat?.title ?? t("ask.chats");
  const modeLabel = mode === "search" ? t("ask.search") : t("ask.chat");
  const graphTags = useMemo(() => {
    const tags = collectTags(graphItems);
    return tags.length > 0 ? tags : ALL_KINDS;
  }, [graphItems]);
  const graphShowsAll = showsAllTags(graphSettings.kinds);
  const selectedGraphTags = graphShowsAll ? [] : graphSettings.kinds.filter((tag) => graphTags.includes(tag));
  const recentGraphTags = recentTags(graphItems, 5);
  const defaultGraphTags = recentGraphTags.length > 0 ? recentGraphTags : graphTags.slice(0, 5);
  const visibleGraphTags = tagQuery.trim()
    ? graphTags.filter((tag) => tagMatches(tag, tagQuery, t)).slice(0, 50)
    : [...defaultGraphTags, ...selectedGraphTags.filter((tag) => !defaultGraphTags.includes(tag))];
  const graphLabel =
    graphSettings.mode === "overview"
      ? t("ask.graphOverview")
      : graphSettings.focusKind
        ? tagLabel(graphSettings.focusKind, t)
        : t("ask.graphAll");
  const chatBusy = Boolean(activeChatId && pendingChatIds.includes(activeChatId));

  function updateGraphSettings(next: GraphSettings) {
    setGraphSettings(next);
    saveGraphSettings(next);
  }
  const canSend =
    mode === "search"
      ? !searchLoading && Boolean(query.trim())
      : !chatBusy && (Boolean(query.trim()) || attachments.length > 0);

  async function reloadProviders() {
    const list = await listProviders();
    setProviders(list);
  }

  async function ensureChats(preferId?: string | null) {
    let list = await listChats();
    if (list.length === 0) {
      const created = await createChat();
      list = [created];
    }
    setChats(list);

    const saved = preferId ?? localStorage.getItem(ACTIVE_CHAT_KEY);
    const nextId =
      (saved && list.some((item) => item.id === saved) ? saved : null) ?? list[0]?.id ?? null;
    setActiveChatId(nextId);
    if (nextId) localStorage.setItem(ACTIVE_CHAT_KEY, nextId);
    return nextId;
  }

  async function loadMessages(chatId: string) {
    const rows = await getChatMessages(chatId);
    setMessages(
      rows
        .filter((item) => item.role === "user" || item.role === "assistant")
        .map((item) => ({
          role: item.role as "user" | "assistant",
          content: item.content,
        })),
    );
  }

  function clearAttachments() {
    setAttachments((prev) => {
      revokeAll(prev);
      return [];
    });
  }

  function mapAttachError(err: unknown) {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw === "TOO_MANY") return t("ask.attachTooMany");
    if (raw.startsWith("IMAGE_TOO_LARGE:")) return t("ask.attachImageTooLarge");
    if (raw.startsWith("FILE_TOO_LARGE:")) return t("ask.attachFileTooLarge");
    return raw;
  }

  async function addPending(items: PendingAttachment[]) {
    if (items.length === 0) return;
    setAttachments((prev) => [...prev, ...items]);
  }

  useEffect(() => {
    reloadProviders().catch(() => setProviders([]));
  }, [settingsOpen]);

  useEffect(() => {
    if (openMenu !== "graphKinds") {
      setTagQuery("");
      return;
    }
    tagSearchRef.current?.focus();
  }, [openMenu]);

  useEffect(() => {
    if (result) sessionStorage.setItem(SEARCH_RESULT_KEY, JSON.stringify(result));
    else sessionStorage.removeItem(SEARCH_RESULT_KEY);
  }, [result]);

  useEffect(() => {
    return () => revokeAll(attachmentsRef.current);
  }, []);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!toolbarRef.current?.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  useEffect(() => {
    let alive = true;
    syncMemory()
      .catch(() => undefined)
      .then(() => listMemory())
      .then((list) => {
        if (alive) setGraphItems(list);
      })
      .catch(() => {
        if (alive) setGraphItems([]);
      });
    return () => {
      alive = false;
    };
  }, [memoryEpoch]);

  useEffect(() => {
    if (mode !== "chat") return;
    ensureChats()
      .then((id) => {
        if (id) return loadMessages(id);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [mode]);

  useEffect(() => {
    if (mode !== "chat") {
      setDragOver(false);
      return;
    }

    let alive = true;
    let unlisten: (() => void) | undefined;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!alive || captureOpenRef.current) return;
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDragOver(true);
          return;
        }
        if (payload.type === "leave") {
          setDragOver(false);
          return;
        }
        if (payload.type !== "drop") return;

        setDragOver(false);
        setError(null);
        const room = 12 - attachmentsRef.current.length;
        void prepareChatAttachments(payload.paths, room)
          .then((prepared) => {
            if (!alive) return;
            const items = pendingFromChat(prepared);
            if (items.length === 0) return;
            setAttachments((prev) => [...prev, ...items].slice(0, 12));
          })
          .catch((err) => {
            if (!alive) return;
            setError(mapAttachError(err));
          });
      })
      .then((fn) => {
        if (!alive) {
          fn();
          return;
        }
        unlisten = fn;
      })
      .catch(() => undefined);

    return () => {
      alive = false;
      setDragOver(false);
      unlisten?.();
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== "chat" || !activeChatId) return;
    loadMessages(activeChatId).catch((err) =>
      setError(err instanceof Error ? err.message : String(err)),
    );
  }, [activeChatId]);

  useEffect(() => {
    if (mode !== "chat") return;
    const id = window.requestAnimationFrame(() => {
      const el = chatRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(id);
  }, [mode, activeChatId, messages, chatBusy]);

  function toggleGraphTag(kind: string) {
    const selected = graphShowsAll || graphSettings.kinds.includes(kind);
    const current = graphShowsAll ? graphTags : graphSettings.kinds;
    const nextKinds = selected ? current.filter((item) => item !== kind) : [...current, kind];
    const kinds =
      nextKinds.length === 0 ||
      (nextKinds.length === graphTags.length && graphTags.every((tag) => nextKinds.includes(tag)))
        ? []
        : nextKinds;
    const focusKind =
      graphSettings.focusKind && (kinds.length === 0 || kinds.includes(graphSettings.focusKind))
        ? graphSettings.focusKind
        : null;
    updateGraphSettings({
      ...graphSettings,
      kinds,
      focusKind,
    });
  }

  function switchMode(next: Mode) {
    setOpenMenu(null);
    if (next === mode) return;
    setMode(next);
    setQuery("");
    setError(null);
    setResult(null);
    setDragOver(false);
    dragDepth.current = 0;
    clearAttachments();
    if (next !== "chat") setMessages([]);
  }

  async function onPickProvider(providerId: string) {
    setOpenMenu(null);
    setError(null);
    try {
      await setActiveProvider(providerId);
      await reloadProviders();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onPickChat(chatId: string) {
    setOpenMenu(null);
    setActiveChatId(chatId);
    localStorage.setItem(ACTIVE_CHAT_KEY, chatId);
    setError(null);
    clearAttachments();
  }

  async function onCreateChat() {
    setOpenMenu(null);
    setError(null);
    try {
      const created = await createChat();
      const list = await listChats();
      setChats(list);
      setActiveChatId(created.id);
      localStorage.setItem(ACTIVE_CHAT_KEY, created.id);
      setMessages([]);
      clearAttachments();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDeleteChat(chatId: string) {
    if (leavingChatId) return;
    setError(null);
    setLeavingChatId(chatId);
    await new Promise((resolve) => window.setTimeout(resolve, 220));
    try {
      await deleteChat(chatId);
      const nextId = await ensureChats(activeChatId === chatId ? null : activeChatId);
      if (nextId) await loadMessages(nextId);
      else setMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLeavingChatId(null);
    }
  }

  async function onDeleteProvider(providerId: string) {
    setError(null);
    try {
      await clearProvider(providerId);
      await reloadProviders();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => {
      const next = prev.filter((item) => item.id !== id);
      const removed = prev.find((item) => item.id === id);
      if (removed) revokeAttachment(removed);
      return next;
    });
  }

  async function onPickFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setError(null);
    try {
      const items = await collectFromFileList(list, attachments.length);
      await addPending(items);
    } catch (err) {
      setError(mapAttachError(err));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function onPaste(event: ReactClipboardEvent<HTMLInputElement>) {
    if (mode !== "chat") return;
    try {
      const items = await collectFromClipboard(event.nativeEvent, attachments.length);
      if (items.length === 0) return;
      event.preventDefault();
      setError(null);
      await addPending(items);
    } catch (err) {
      event.preventDefault();
      setError(mapAttachError(err));
    }
  }

  function onDragEnter(event: DragEvent<HTMLFormElement>) {
    if (mode !== "chat") return;
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  }

  function onDragOver(event: DragEvent<HTMLFormElement>) {
    if (mode !== "chat") return;
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function onDragLeave(event: DragEvent<HTMLFormElement>) {
    if (mode !== "chat") return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  }

  async function onDrop(event: DragEvent<HTMLFormElement>) {
    if (mode !== "chat") return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    if ((event.dataTransfer.files?.length ?? 0) === 0) return;
    setError(null);
    try {
      const items = await collectFromDataTransfer(event.dataTransfer, attachments.length);
      await addPending(items);
    } catch (err) {
      setError(mapAttachError(err));
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    const pending = attachments;
    if (mode === "search") {
      if (searchLoading || !text) return;
    } else {
      if (chatBusy || (!text && pending.length === 0)) return;
    }

    setError(null);
    setOpenMenu(null);

    if (mode === "search") {
      setSearchLoading(true);
      try {
        setResult(await askMemory(text));
        setQuery("");
      } catch (err) {
        setResult(null);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSearchLoading(false);
      }
      return;
    }

    let chatId = activeChatId;
    if (!chatId) {
      chatId = await ensureChats();
    }
    if (!chatId) {
      setError(t("ask.createChatFailed"));
      return;
    }
    if (pendingChatIds.includes(chatId)) return;

    const payload = toChatAttachments(pending);
    const shown = displayContent(text, pending);
    const requestChatId = chatId;

    setMessages((prev) => [...prev, { role: "user", content: shown }]);
    setQuery("");
    clearAttachments();
    setPendingChatIds((prev) => (prev.includes(requestChatId) ? prev : [...prev, requestChatId]));

    try {
      await chatMemory(requestChatId, text, payload);
      const list = await listChats();
      setChats(list);
      if (modeRef.current === "chat" && activeChatIdRef.current === requestChatId) {
        await loadMessages(requestChatId);
      }
    } catch (err) {
      if (modeRef.current === "chat" && activeChatIdRef.current === requestChatId) {
        await loadMessages(requestChatId).catch(() => undefined);
        setQuery(text);
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setPendingChatIds((prev) => prev.filter((id) => id !== requestChatId));
    }
  }

  return (
    <section className="ask-page">
      <div className="ask-canvas">
        <MemoryGraph
          dimmed={mode === "chat"}
          settings={graphSettings}
          onOpenCluster={(kind) => {
            updateGraphSettings({
              ...graphSettings,
              mode: "network",
              focusKind: kind,
              limit: GRAPH_ALL_LIMIT,
            });
            setOpenMenu(null);
          }}
        />

        <div
          className={`ask-layer ask-layer-search${
            mode === "search" && (searchLoading || result) ? " is-on" : ""
          }`}
          aria-hidden={mode !== "search"}
        >
          {searchLoading && (
            <div className="ask-thinking is-search" aria-live="polite" aria-label={t("ask.searching")}>
              <span />
              <span />
              <span />
            </div>
          )}
          {!searchLoading && result && (
            <div className="ask-result" aria-live="polite">
              <div className="ask-result-body">
                <AskMarkdown content={result.answer} />
                {result.items.length > 0 && (
                  <ul>
                    {result.items.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="ask-result-open"
                          onClick={() => navigate(`/memory?id=${encodeURIComponent(item.id)}`)}
                        >
                          <strong>{item.title}</strong>
                          <span>{tagsText(item)}</span>
                          <em>{t("ask.openFolder")}</em>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <IconDelete
                className="ask-result-close"
                aria-label={t("title.close")}
                title={t("title.close")}
                onClick={() => setResult(null)}
              />
            </div>
          )}
        </div>

        <div
          className={`ask-layer ask-layer-chat${
            mode === "chat" && (messages.length > 0 || chatBusy) ? " is-on" : ""
          }`}
          aria-hidden={mode !== "chat"}
        >
          {(messages.length > 0 || chatBusy) && (
            <div className="ask-chat" ref={chatRef} aria-live="polite">
              <div className="ask-chat-inner">
                {messages.map((item, index) => (
                  <div key={`${item.role}-${index}`} className={`ask-bubble is-${item.role}`}>
                    {item.role === "assistant" ? (
                      <AskMarkdown content={item.content} />
                    ) : (
                      <AskUserMessage content={item.content} />
                    )}
                  </div>
                ))}
                {chatBusy && (
                  <div className="ask-thinking" aria-label={t("ask.thinking")}>
                    <span />
                    <span />
                    <span />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {error && <p className="ask-error">{error}</p>}
      </div>

      <div className="ask-dock">
        <form
          className={`ask-form${mode === "chat" ? " is-chat" : ""}${
            attachments.length > 0 ? " has-attach" : ""
          }${dragOver ? " is-dragover" : ""}`}
          onSubmit={onSubmit}
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          {mode === "chat" && attachments.length > 0 && (
            <ul className="ask-attach-list" aria-label={t("ask.attach")}>
              {attachments.map((item) => (
                <li key={item.id} className="ask-attach-chip">
                  {item.kind === "image" && item.previewUrl ? (
                    <img src={item.previewUrl} alt="" className="ask-attach-thumb" />
                  ) : null}
                  <span className="ask-attach-name">{item.name}</span>
                  <IconDelete
                    aria-label={t("ask.removeAttach")}
                    title={t("ask.removeAttach")}
                    onClick={() => removeAttachment(item.id)}
                  />
                </li>
              ))}
            </ul>
          )}

          <div className="ask-form-main">
            <label className="sr-only" htmlFor="ask-q">
              {t("ask.submit")}
            </label>
            <input
              id="ask-q"
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onPaste={onPaste}
              placeholder={dragOver && mode === "chat" ? t("ask.dropHint") : t("ask.placeholder")}
              autoComplete="off"
            />
            <div className="ask-form-actions">
              <input
                ref={fileInputRef}
                type="file"
                className="sr-only"
                multiple
                onChange={(event) => onPickFiles(event.target.files)}
              />
              <button
                type="button"
                className={`ask-attach-btn ask-attach-swap${mode === "chat" ? " is-on" : ""}`}
                aria-label={t("ask.attach")}
                title={t("ask.attach")}
                aria-hidden={mode !== "chat"}
                tabIndex={mode === "chat" ? 0 : -1}
                disabled={mode !== "chat" || chatBusy}
                onClick={() => fileInputRef.current?.click()}
              >
                <IconPaperclip />
              </button>
              <button
                type="submit"
                className={
                  (mode === "search" ? searchLoading : chatBusy) ? "is-busy" : undefined
                }
                disabled={!canSend}
                aria-label={t("ask.submit")}
              >
                <IconArrowUp />
              </button>
            </div>
          </div>
        </form>

        <div className="ask-toolbar" ref={toolbarRef}>
          <div className={`ask-pill${openMenu === "model" ? " is-open" : ""}`}>
            <button
              type="button"
              className="ask-pill-btn"
              aria-haspopup="listbox"
              aria-expanded={openMenu === "model"}
              onClick={() => setOpenMenu((cur) => (cur === "model" ? null : "model"))}
            >
              <span className="ask-pill-label">{modelLabel}</span>
              <IconChevron className="ask-pill-chevron" />
            </button>
            {openMenu === "model" && (
              <div className="ask-menu" role="listbox" aria-label={t("ask.model")}>
                <button
                  type="button"
                  className="ask-menu-item ask-menu-add"
                  onClick={() => {
                    setOpenMenu(null);
                    openSettings("api");
                  }}
                >
                  {t("ask.addApi")}
                  <IconPlus className="ask-menu-add-icon" />
                </button>
                {configured.map((item) => {
                  const label = `${item.meta.name} · ${item.config.model || item.meta.defaultModel}`;
                  const selected = active?.meta.id === item.meta.id;
                  return (
                    <div
                      key={item.meta.id}
                      className={`ask-provider-row${selected ? " is-selected" : ""}`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className="ask-menu-item"
                        onClick={() => onPickProvider(item.meta.id)}
                      >
                        {label}
                      </button>
                      <IconDelete
                        aria-label={`${t("api.delete")} ${item.meta.name}`}
                        title={t("api.delete")}
                        onClick={() => onDeleteProvider(item.meta.id)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className={`ask-pill${openMenu === "mode" ? " is-open" : ""}`}>
            <button
              type="button"
              className="ask-pill-btn"
              aria-haspopup="listbox"
              aria-expanded={openMenu === "mode"}
              onClick={() => setOpenMenu((cur) => (cur === "mode" ? null : "mode"))}
            >
              <span className="ask-pill-label">{modeLabel}</span>
              <IconChevron className="ask-pill-chevron" />
            </button>
            {openMenu === "mode" && (
              <div className="ask-menu" role="listbox" aria-label={t("ask.mode")}>
                <button
                  type="button"
                  role="option"
                  aria-selected={mode === "search"}
                  className={`ask-menu-item${mode === "search" ? " is-selected" : ""}`}
                  onClick={() => switchMode("search")}
                >
                  {t("ask.search")}
                </button>
                <button
                  type="button"
                  role="option"
                  aria-selected={mode === "chat"}
                  className={`ask-menu-item${mode === "chat" ? " is-selected" : ""}`}
                  onClick={() => switchMode("chat")}
                >
                  {t("ask.chat")}
                </button>
              </div>
            )}
          </div>

          <div className={`ask-toolbar-swap is-${mode}`}>
            <div className="ask-toolbar-flip">
              <div className="ask-toolbar-set is-front" aria-hidden={mode !== "chat"}>
                <div className={`ask-pill${openMenu === "chats" ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="ask-pill-btn"
                    aria-haspopup="listbox"
                    aria-expanded={openMenu === "chats"}
                    tabIndex={mode === "chat" ? 0 : -1}
                    onClick={() => setOpenMenu((cur) => (cur === "chats" ? null : "chats"))}
                  >
                    <span className="ask-pill-label">{chatLabel}</span>
                    <IconChevron className="ask-pill-chevron" />
                  </button>
                  {mode === "chat" && openMenu === "chats" && (
                    <div className="ask-menu ask-menu-chats" role="listbox" aria-label={t("ask.chats")}>
                      <button
                        type="button"
                        className="ask-menu-item ask-menu-add"
                        onClick={onCreateChat}
                      >
                        {t("ask.addChat")}
                        <IconPlus className="ask-menu-add-icon" />
                      </button>
                      {chats.map((item) => (
                        <div
                          key={item.id}
                          className={`ask-chat-row${item.id === activeChatId ? " is-selected" : ""}${
                            item.id === leavingChatId ? " is-leaving" : ""
                          }`}
                        >
                          <button
                            type="button"
                            role="option"
                            aria-selected={item.id === activeChatId}
                            className="ask-menu-item"
                            onClick={() => onPickChat(item.id)}
                          >
                            {item.title}
                          </button>
                          <IconDelete
                            aria-label={`${t("ask.deleteChat")} ${item.title}`}
                            title={t("ask.deleteChat")}
                            disabled={leavingChatId === item.id}
                            onClick={() => onDeleteChat(item.id)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="ask-toolbar-set is-back" aria-hidden={mode !== "search"}>
                <div className={`ask-pill${openMenu === "graph" ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="ask-pill-btn"
                    aria-haspopup="listbox"
                    aria-expanded={openMenu === "graph"}
                    tabIndex={mode === "search" ? 0 : -1}
                    onClick={() => setOpenMenu((cur) => (cur === "graph" ? null : "graph"))}
                  >
                    <span className="ask-pill-label">
                      {t("ask.graph")} · {graphLabel}
                    </span>
                    <IconChevron className="ask-pill-chevron" />
                  </button>
                  {mode === "search" && openMenu === "graph" && (
                    <div className="ask-menu" role="listbox" aria-label={t("ask.graph")}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={graphSettings.mode === "overview"}
                        className={`ask-menu-item${
                          graphSettings.mode === "overview" ? " is-selected" : ""
                        }`}
                        onClick={() => {
                          updateGraphSettings({
                            ...graphSettings,
                            mode: "overview",
                            focusKind: null,
                          });
                          setOpenMenu(null);
                        }}
                      >
                        {t("ask.graphOverview")}
                      </button>
                      <button
                        type="button"
                        role="option"
                        aria-selected={
                          graphSettings.mode === "network" && graphSettings.focusKind === null
                        }
                        className={`ask-menu-item${
                          graphSettings.mode === "network" && graphSettings.focusKind === null
                            ? " is-selected"
                            : ""
                        }`}
                        onClick={() => {
                          updateGraphSettings({
                            ...graphSettings,
                            mode: "network",
                            focusKind: null,
                            limit: GRAPH_ALL_LIMIT,
                          });
                          setOpenMenu(null);
                        }}
                      >
                        {t("ask.graphAll")}
                      </button>
                    </div>
                  )}
                </div>

                <div className={`ask-pill${openMenu === "graphKinds" ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="ask-pill-btn"
                    aria-haspopup="listbox"
                    aria-expanded={openMenu === "graphKinds"}
                    tabIndex={mode === "search" ? 0 : -1}
                    onClick={() =>
                      setOpenMenu((cur) => (cur === "graphKinds" ? null : "graphKinds"))
                    }
                  >
                    <span className="ask-pill-label">{t("ask.graphTypes")}</span>
                    <IconChevron className="ask-pill-chevron" />
                  </button>
                  {mode === "search" && openMenu === "graphKinds" && (
                    <div className="ask-menu ask-menu-tags" aria-label={t("ask.graphTypes")}>
                      <input
                        ref={tagSearchRef}
                        className="ask-tag-search"
                        value={tagQuery}
                        onChange={(event) => setTagQuery(event.target.value)}
                        placeholder={t("ask.tagSearch")}
                        aria-label={t("ask.tagSearch")}
                        autoComplete="off"
                      />
                      <div className="ask-tag-list" role="listbox" aria-label={t("ask.graphTypes")}>
                        {visibleGraphTags.map((kind) => {
                          const selected = graphShowsAll || graphSettings.kinds.includes(kind);
                          return (
                            <button
                              key={kind}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={`ask-menu-item${selected ? " is-selected" : ""}`}
                              onClick={() => toggleGraphTag(kind)}
                            >
                              {tagMark(kind, t)}
                            </button>
                          );
                        })}
                        {visibleGraphTags.length === 0 && (
                          <p className="ask-tag-empty">{t("ask.tagEmpty")}</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
