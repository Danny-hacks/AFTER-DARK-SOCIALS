// How a guest wants to be credited on the wall: anonymous, a name, or Instagram.
import { useState } from "react";

const MODES = [
  { id: "guest", label: "Guest" },
  { id: "name", label: "Name / nickname" },
  { id: "instagram", label: "Instagram" },
] as const;

type Mode = (typeof MODES)[number]["id"];

const field =
  "w-full bg-white/10 rounded-xl py-3 text-base placeholder:text-white/45 focus:outline-none focus:ring-1 focus:ring-[#e6bf5c]";

/** `value` is what gets posted: "" for a guest, "@handle" for Instagram, otherwise the name. */
export function PosterName({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [mode, setMode] = useState<Mode>(() => (!value ? "guest" : value.startsWith("@") ? "instagram" : "name"));
  // Kept apart so switching between choices doesn't lose what was typed
  const [nickname, setNickname] = useState(mode === "name" ? value : "");
  const [handle, setHandle] = useState(mode === "instagram" ? value.slice(1) : "");

  const asHandle = (h: string) => (h ? `@${h}` : "");

  function choose(next: Mode) {
    setMode(next);
    onChange(next === "name" ? nickname : next === "instagram" ? asHandle(handle) : "");
  }

  return (
    <fieldset className="mb-3">
      <legend className="text-xs text-white mb-1.5">Post as</legend>
      <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-1.5">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => choose(m.id)}
            aria-pressed={mode === m.id}
            className={`rounded-full py-2 text-xs font-bold ${mode === m.id ? "bg-white text-black" : "bg-white/10 text-white"}`}
          >
            {m.label}
          </button>
        ))}
      </div>
      {mode === "name" && (
        <input
          value={nickname}
          onChange={(e) => {
            setNickname(e.target.value);
            onChange(e.target.value);
          }}
          maxLength={30}
          autoFocus={!nickname}
          autoComplete="nickname"
          placeholder="Your name or nickname"
          aria-label="Your name or nickname"
          className={`${field} px-4 mt-2`}
        />
      )}
      {mode === "instagram" && (
        <div className="relative mt-2">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-white/70" aria-hidden="true">@</span>
          <input
            value={handle}
            onChange={(e) => {
              const next = e.target.value.replace(/[@\s]/g, "");
              setHandle(next);
              onChange(asHandle(next));
            }}
            maxLength={29}
            autoFocus={!handle}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="yourhandle"
            aria-label="Your Instagram handle"
            className={`${field} pl-9 pr-4`}
          />
        </div>
      )}
    </fieldset>
  );
}
