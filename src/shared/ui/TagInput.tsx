import { ChangeEvent, InputHTMLAttributes, useLayoutEffect, useRef } from "react";
import { formatTagsInput, tagsInputCursor } from "../memoryTags";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
};

export function TagInput({ value, onChange, ...props }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const cursorRef = useRef<number | null>(null);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    const cursor = event.target.selectionStart ?? raw.length;
    const formatted = formatTagsInput(raw);
    cursorRef.current = tagsInputCursor(raw, formatted, cursor);
    onChange(formatted);
  }

  useLayoutEffect(() => {
    if (cursorRef.current == null || !ref.current) return;
    const pos = Math.min(cursorRef.current, ref.current.value.length);
    ref.current.setSelectionRange(pos, pos);
    cursorRef.current = null;
  }, [value]);

  return <input {...props} ref={ref} value={value} onChange={handleChange} />;
}
