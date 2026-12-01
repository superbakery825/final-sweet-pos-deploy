import React, { useRef, useEffect, useState, useCallback } from "react";
import { Input } from "@/components/ui/input";
import { transliterateText, containsLatin } from "@/lib/urdu-transliteration";

export interface UrduInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  value: string;
  onChangeValue?: (value: string) => void;
  enableAutoTransliterate?: boolean;
}

/**
 * UrduInput provides automatic English-to-Urdu phonetic transliteration as you type.
 * When typing English words (e.g. "Doodh", "Cheeni", "Aata", "Chawal", "Ghee", "Biscuits"),
 * it automatically converts them into their proper Urdu characters on word boundaries (space/enter),
 * on blur, after a typing pause, or when pasted.
 */
export const UrduInput = React.forwardRef<HTMLInputElement, UrduInputProps>(({
  value = "",
  onChange,
  onChangeValue,
  onKeyDown,
  onBlur,
  className = "",
  placeholder = "اردو میں لکھیں...",
  enableAutoTransliterate = true,
  ...props
}, ref) => {
  const innerRef = useRef<HTMLInputElement>(null);
  const inputRef = (ref || innerRef) as React.MutableRefObject<HTMLInputElement | null>;
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [activeTransliterate, setActiveTransliterate] = useState(enableAutoTransliterate);

  // Sync external prop changes
  useEffect(() => {
    setActiveTransliterate(enableAutoTransliterate);
  }, [enableAutoTransliterate]);

  // Helper to trigger standard React change events
  const emitChange = useCallback((newValue: string) => {
    if (onChangeValue) {
      onChangeValue(newValue);
    }
    if (onChange) {
      const syntheticEvent = {
        target: { value: newValue },
        currentTarget: { value: newValue }
      } as React.ChangeEvent<HTMLInputElement>;
      onChange(syntheticEvent);
    }
  }, [onChange, onChangeValue]);

  // Convert text while preserving cursor position
  const applyTransliteration = useCallback((currentVal: string, cursorIdx?: number) => {
    if (!activeTransliterate || !containsLatin(currentVal)) {
      return;
    }

    const converted = transliterateText(currentVal);
    if (converted !== currentVal) {
      emitChange(converted);
      
      // Attempt to place cursor at appropriate position
      if (cursorIdx !== undefined && inputRef.current) {
        setTimeout(() => {
          if (inputRef.current) {
            const newCursor = Math.min(cursorIdx, converted.length);
            inputRef.current.setSelectionRange(newCursor, newCursor);
          }
        }, 0);
      }
    }
  }, [activeTransliterate, emitChange, inputRef]);

  // Handle KeyDown: Transliterate when hitting Space, Enter, or punctuation
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (activeTransliterate && (e.key === " " || e.key === "Enter" || e.key === "," || e.key === "." || e.key === "Tab")) {
      const input = e.currentTarget;
      const text = input.value;
      const cursor = input.selectionStart || text.length;
      
      // Extract the word immediately before the cursor
      const textBeforeCursor = text.slice(0, cursor);
      const match = textBeforeCursor.match(/([a-zA-Z]+)$/);
      
      if (match) {
        // If typing space, prevent default momentarily, replace word, then add space
        e.preventDefault();
        const fullConverted = transliterateText(text);
        const addedChar = e.key === " " ? " " : e.key === "Enter" ? "\n" : e.key;
        const newText = fullConverted + (e.key === "Tab" ? "" : addedChar);
        emitChange(newText);
        
        setTimeout(() => {
          if (inputRef.current) {
            const pos = newText.length;
            inputRef.current.setSelectionRange(pos, pos);
          }
        }, 0);
      }
    }

    if (onKeyDown) {
      onKeyDown(e);
    }
  };

  // Handle Change: Emit input and schedule debounced transliteration for completed words
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value;
    const cursor = e.target.selectionStart || rawVal.length;

    // Check if the input ended with a space or delimiter
    if (activeTransliterate && (rawVal.endsWith(" ") || rawVal.endsWith(",") || rawVal.endsWith("."))) {
      const converted = transliterateText(rawVal);
      emitChange(converted);
      return;
    }

    emitChange(rawVal);

    // Debounced transliteration after a typing pause (800ms)
    if (activeTransliterate && containsLatin(rawVal)) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        applyTransliteration(rawVal, cursor);
      }, 800);
    }
  };

  // Handle Blur: Immediately transliterate any remaining English text when leaving the input
  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    if (activeTransliterate && containsLatin(e.target.value)) {
      const converted = transliterateText(e.target.value);
      emitChange(converted);
    }
    if (onBlur) {
      onBlur(e);
    }
  };

  // Handle Paste: Automatically transliterate pasted text containing English words
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (!activeTransliterate) return;
    const pasted = e.clipboardData.getData("text");
    if (containsLatin(pasted)) {
      e.preventDefault();
      const convertedPaste = transliterateText(pasted);
      const input = e.currentTarget;
      const start = input.selectionStart || 0;
      const end = input.selectionEnd || 0;
      const current = input.value;
      const updated = current.slice(0, start) + convertedPaste + current.slice(end);
      emitChange(updated);
      
      setTimeout(() => {
        if (inputRef.current) {
          const newPos = start + convertedPaste.length;
          inputRef.current.setSelectionRange(newPos, newPos);
        }
      }, 0);
    }
  };

  return (
    <div className="relative w-full">
      <Input
        {...props}
        ref={inputRef}
        value={value}
        dir="rtl"
        placeholder={placeholder}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onPaste={handlePaste}
        className={`font-urdu text-base pr-2 pl-12 text-right ${className}`}
      />
      <div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1 select-none pointer-events-none">
        <span
          className="text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20"
          title="Urdu Phonetic Typing Active: Type Roman English words (e.g. Doodh, Cheeni, Aata) to auto-convert into Urdu"
        >
          اردو
        </span>
      </div>
    </div>
  );
});

UrduInput.displayName = "UrduInput";
