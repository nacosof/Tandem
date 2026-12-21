export type MemoryItem = {
  id: string;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  related: string;
  tags: string;
};

export type AskResult = {
  query: string;
  answer: string;
  items: MemoryItem[];
};

export type ChatMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

export type ChatAttachment = {
  kind: "image" | "video" | "audio" | "file" | "folder";
  name: string;
  mime: string;
  data: string;
  encoding?: "base64" | "utf8";
};

export type ChatResult = {
  answer: string;
  items: MemoryItem[];
};

export type ChatSession = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type StoredChatMessage = {
  id: string;
  chatId: string;
  role: string;
  content: string;
  createdAt: string;
};

export type AppSettings = {
  model: string;
  locale: string | null;
  theme: string | null;
  localeChosen: boolean;
};
