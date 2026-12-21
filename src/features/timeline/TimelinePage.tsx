import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { listMemory, listMemoryFiles, readStoredFile, syncMemory } from "../../shared/api/memory";
import type { MemoryItem } from "../../shared/api/types";
import { useT } from "../../shared/i18n/useT";
import { itemTags, tagMark } from "../../shared/memoryTags";
import { canvasPlainText } from "../memory/noteBlocks";
import { usePreferences } from "../../shared/preferences/PreferencesProvider";
import { useCaptureModal } from "../capture/CaptureModalContext";
import { DateField } from "./DateField";
import { relativeDay, timeOfDay } from "./format";

function boundTime(value: string, end: boolean) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (end) date.setHours(23, 59, 59, 999);
  return date.getTime();
}

function cleanBody(body: string) {
  return canvasPlainText(body)
    .split(/\n\n+/)
    .map((part) => part.trim())
    .filter((part) => part && !/^\[(photo|file|folder):\s*.+\]$/i.test(part))
    .join("\n\n");
}

export function TimelinePage() {
  const t = useT();
  const navigate = useNavigate();
  const { locale } = usePreferences();
  const { memoryEpoch } = useCaptureModal();
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const rangeActive = Boolean(from || to);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    syncMemory()
      .catch(() => undefined)
      .then(() => listMemory())
      .then((list) => {
        if (!alive) return;
        setItems(list);
        setError(null);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : String(err));
        setItems([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [memoryEpoch]);

  useEffect(() => {
    let alive = true;
    const urls: string[] = [];

    async function loadPreviews() {
      const next: Record<string, string> = {};
      const candidates = items.slice(0, 60);
      await Promise.all(
        candidates.map(async (item) => {
          try {
            const files = await listMemoryFiles(item.id);
            const image = files.find(
              (file) => file.kind === "image" || file.mime.startsWith("image/"),
            );
            if (!image) return;
            const content = await readStoredFile(image.id);
            const binary = atob(content.data);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const url = URL.createObjectURL(new Blob([bytes], { type: content.mime }));
            urls.push(url);
            next[item.id] = url;
          } catch {
            return;
          }
        }),
      );
      if (alive) setPreviews(next);
    }

    void loadPreviews();
    return () => {
      alive = false;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [items]);

  const visible = useMemo(() => {
    const start = boundTime(from, false);
    const end = boundTime(to, true);
    return items.filter((item) => {
      const time = new Date(item.createdAt).getTime();
      if (Number.isNaN(time)) return false;
      if (start !== null && time < start) return false;
      if (end !== null && time > end) return false;
      return true;
    });
  }, [items, from, to]);

  const groups = useMemo(() => {
    const map = new Map<string, MemoryItem[]>();
    for (const item of visible) {
      const key = relativeDay(item.createdAt, locale, t);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [visible, locale, t]);

  return (
    <section className="timeline-page">
      <header className="timeline-top">
        <div>
          <h1>{t("timeline.title")}</h1>
          <p>{t("timeline.subtitle")}</p>
        </div>
        <div className="timeline-range">
          <button
            type="button"
            className={`timeline-range-all${rangeActive ? "" : " is-active"}`}
            onClick={() => {
              setFrom("");
              setTo("");
            }}
          >
            {t("timeline.all")}
          </button>
          <label>
            <span>{t("timeline.from")}</span>
            <DateField value={from} max={to || undefined} onChange={setFrom} />
          </label>
          <label>
            <span>{t("timeline.to")}</span>
            <DateField value={to} min={from || undefined} onChange={setTo} />
          </label>
        </div>
      </header>

      {error && <p className="ask-error">{error}</p>}
      {loading && !error && <p className="empty">{t("timeline.loading")}</p>}

      <div className="timeline-feed">
        {groups.map(([day, dayItems]) => (
          <div className="day" key={day}>
            <div className="day-label">{day}</div>
            <div className="day-list">
              {dayItems.map((item) => {
                const text = cleanBody(item.body);
                const tags = itemTags(item);
                return (
                  <button
                    type="button"
                    className="tl-item is-button"
                    data-kind={tags[0] ?? "vault"}
                    key={item.id}
                    onClick={() => navigate(`/memory?id=${encodeURIComponent(item.id)}`)}
                  >
                    <div className="tl-item-top">
                      <strong>{item.title}</strong>
                      <time dateTime={item.createdAt}>{timeOfDay(item.createdAt, locale)}</time>
                    </div>
                    <div className="kind">
                      {tags.map((tag) => tagMark(tag, t)).join(", ")}
                    </div>
                    {previews[item.id] ? (
                      <img className="tl-photo" src={previews[item.id]} alt={item.title} />
                    ) : (
                      text && <p>{text}</p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {!loading && !error && groups.length === 0 && (
          <p className="empty">{rangeActive ? t("timeline.rangeEmpty") : t("timeline.empty")}</p>
        )}
      </div>
    </section>
  );
}
