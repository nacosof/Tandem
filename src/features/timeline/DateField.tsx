import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";

type Part = "day" | "month" | "year";

const ORDER: Part[] = ["day", "month", "year"];
const SPAN: Record<Part, [number, number]> = {
  day: [0, 2],
  month: [3, 5],
  year: [6, 10],
};
const LENGTH: Record<Part, number> = { day: 2, month: 2, year: 4 };

function splitIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return { day: "", month: "", year: "" };
  return { day: match[3], month: match[2], year: match[1] };
}

function showPart(value: string, size: number) {
  return value.padEnd(size, "_");
}

function displayOf(day: string, month: string, year: string) {
  if (!day && !month && !year) return "";
  return `${showPart(day, 2)}.${showPart(month, 2)}.${showPart(year, 4)}`;
}

function validDate(day: number, month: number, year: number) {
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function toIso(day: string, month: string, year: string) {
  if (day.length !== 2 || month.length !== 2 || year.length !== 4) return null;
  if (!validDate(Number(day), Number(month), Number(year))) return null;
  return `${year}-${month}-${day}`;
}

function allowed(iso: string, min?: string, max?: string) {
  if (min && iso < min) return false;
  if (max && iso > max) return false;
  return true;
}

function completePart(part: Part, digits: string) {
  if (part === "year") return digits.length === 4;
  if (digits.length === 2) return true;
  if (digits.length !== 1) return false;
  const first = Number(digits);
  if (part === "day") return first > 3;
  return first > 1;
}

function normalizePart(part: Part, digits: string) {
  if (part !== "year" && digits.length === 1) return digits.padStart(2, "0");
  return digits;
}

export function DateField({
  value,
  min,
  max,
  onChange,
}: {
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);
  const [focused, setFocused] = useState(false);
  const [part, setPart] = useState<Part>("day");
  const [buffer, setBuffer] = useState("");
  const [parts, setParts] = useState(() => splitIso(value));

  useEffect(() => {
    const current = toIso(parts.day, parts.month, parts.year) ?? "";
    if (focused && dirty.current && value !== "" && value === current) return;
    if (focused && dirty.current && value !== "") return;
    setParts(splitIso(value));
    setBuffer("");
    setPart("day");
    dirty.current = false;
    if (value === "" && inputRef.current && document.activeElement !== inputRef.current) {
      setFocused(false);
    }
  }, [value]);

  const committed = splitIso(value);
  const shown = displayOf(parts.day, parts.month, parts.year);
  const text = focused ? shown || "__.__.____" : displayOf(committed.day, committed.month, committed.year);

  useLayoutEffect(() => {
    if (!focused) return;
    const input = inputRef.current;
    if (!input) return;
    const [start, end] = SPAN[part];
    input.setSelectionRange(start, end);
  }, [focused, part, parts, buffer, text]);

  function commit(next: { day: string; month: string; year: string }) {
    const iso = toIso(next.day, next.month, next.year);
    if (iso && allowed(iso, min, max)) onChange(iso);
  }

  function startFromDay() {
    setFocused(true);
    setPart("day");
    setBuffer("");
    if (!dirty.current) setParts(splitIso(value));
  }

  function onMouseDown(event: MouseEvent<HTMLInputElement>) {
    event.preventDefault();
    event.currentTarget.focus();
    startFromDay();
  }

  function applyDigits(raw: string) {
    let nextPart = part;
    let nextBuffer = buffer;
    let next = { ...parts };

    for (const digit of raw) {
      if (digit < "0" || digit > "9") continue;
      const candidate = `${nextBuffer}${digit}`;
      if (!completePart(nextPart, candidate) && candidate.length < LENGTH[nextPart]) {
        nextBuffer = candidate;
        next = { ...next, [nextPart]: candidate };
        continue;
      }
      if (!completePart(nextPart, candidate) && candidate.length >= LENGTH[nextPart]) {
        nextBuffer = digit;
        next = { ...next, [nextPart]: digit };
        continue;
      }
      const normalized = normalizePart(nextPart, candidate.length > LENGTH[nextPart] ? digit : candidate);
      next = { ...next, [nextPart]: normalized };
      nextBuffer = "";
      const index = ORDER.indexOf(nextPart);
      nextPart = index === ORDER.length - 1 ? "year" : ORDER[index + 1];
    }

    dirty.current = true;
    setParts(next);
    setPart(nextPart);
    setBuffer(nextBuffer);
    commit(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key >= "0" && event.key <= "9") {
      event.preventDefault();
      applyDigits(event.key);
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      dirty.current = true;
      setParts({ ...parts, [part]: "" });
      setBuffer("");
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const index = ORDER.indexOf(part);
      const shift = event.key === "ArrowLeft" ? -1 : 1;
      setPart(ORDER[Math.max(0, Math.min(ORDER.length - 1, index + shift))]);
      setBuffer("");
    }
  }

  function onBlur() {
    setFocused(false);
    setBuffer("");
    setPart("day");
    if (!dirty.current) {
      setParts(splitIso(value));
      return;
    }
    const iso = toIso(parts.day, parts.month, parts.year);
    dirty.current = false;
    if (iso && allowed(iso, min, max)) {
      onChange(iso);
      setParts(splitIso(iso));
      return;
    }
    if (!parts.day && !parts.month && !parts.year) {
      onChange("");
      setParts(splitIso(""));
      return;
    }
    setParts(splitIso(value));
  }

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      value={text}
      onMouseDown={onMouseDown}
      onFocus={startFromDay}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      onChange={() => undefined}
    />
  );
}
