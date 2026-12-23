import type { MemoryItem } from "./api/types";
import type { MessageKey } from "./i18n/messages";

const KNOWN_TAGS: Record<string, MessageKey> = {
  idea: "kind.idea",
  chat: "kind.chat",
  doc: "kind.doc",
  link: "kind.link",
  note: "kind.note",
  voice: "kind.voice",
  photo: "kind.photo",
  vault: "kind.vault",
};

const KNOWN_ORDER = ["note", "chat", "idea", "doc", "link", "voice", "photo", "vault"];

export function normalizeTags(raw: string): string[] {
  const tags: string[] = [];
  for (const part of raw.split(/[,;#\s]+/)) {
    const tag = part.trim().toLowerCase().slice(0, 32);
    if (!tag || tags.includes(tag)) continue;
    tags.push(tag);
    if (tags.length === 8) break;
  }
  return tags;
}

export function formatTagsInput(raw: string): string {
  if (!raw) return "";
  const words: string[] = [];
  for (const part of raw.split(/[,;#\s]+/)) {
    const word = part.slice(0, 32);
    if (!word) continue;
    words.push(word);
    if (words.length === 8) break;
  }
  if (words.length === 0) return raw.includes("#") ? "#" : "";
  let next = words.map((word) => `#${word}`).join(" ");
  if (words.length < 8 && /#$/.test(raw)) next += " #";
  else if (words.length < 8 && /[\s,;]$/.test(raw)) next += " ";
  return next;
}

export function tagsInputCursor(raw: string, formatted: string, cursor: number): number {
  if (raw === formatted) return cursor;
  let index = 0;
  while (index < raw.length && index < formatted.length && raw[index] === formatted[index]) {
    index += 1;
  }
  if (formatted.length > raw.length && index <= cursor) {
    return cursor + (formatted.length - raw.length);
  }
  if (formatted.length < raw.length && index < cursor) {
    return Math.max(0, cursor - (raw.length - formatted.length));
  }
  return Math.min(cursor, formatted.length);
}

export function itemTags(item: Pick<MemoryItem, "kind" | "tags">): string[] {
  const source = item.tags?.trim() ? item.tags : item.kind;
  const tags = normalizeTags(source || "vault");
  return tags.length > 0 ? tags : ["vault"];
}

export function itemHasTag(item: Pick<MemoryItem, "kind" | "tags">, tag: string) {
  const needle = tag.trim().toLowerCase();
  return needle.length > 0 && itemTags(item).includes(needle);
}

export function recentTags(
  items: Array<Pick<MemoryItem, "kind" | "tags" | "createdAt">>,
  limit = 5,
): string[] {
  const ordered = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of ordered) {
    for (const tag of itemTags(item)) {
      if (seen.has(tag)) continue;
      seen.add(tag);
      tags.push(tag);
      if (tags.length === limit) return tags;
    }
  }
  return tags;
}

export function tagMatches(tag: string, query: string, t: (key: MessageKey) => string) {
  const needle = query.trim().toLowerCase().replace(/^#+/, "");
  if (!needle) return true;
  return tag.includes(needle) || tagLabel(tag, t).toLowerCase().includes(needle);
}

export function collectTags(items: Array<Pick<MemoryItem, "kind" | "tags">>): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of items) {
    for (const tag of itemTags(item)) {
      if (seen.has(tag)) continue;
      seen.add(tag);
      tags.push(tag);
    }
  }
  return tags.sort((a, b) => {
    const left = KNOWN_ORDER.indexOf(a);
    const right = KNOWN_ORDER.indexOf(b);
    if (left !== -1 || right !== -1) {
      return (left === -1 ? 99 : left) - (right === -1 ? 99 : right);
    }
    return a.localeCompare(b);
  });
}

export function tagLabel(tag: string, t: (key: MessageKey) => string) {
  const key = KNOWN_TAGS[tag];
  return key ? t(key) : tag;
}

export function tagMark(tag: string, t: (key: MessageKey) => string) {
  return `#${tagLabel(tag, t)}`;
}

export function tagsText(item: Pick<MemoryItem, "kind" | "tags">) {
  return itemTags(item)
    .map((tag) => `#${tag}`)
    .join(", ");
}
