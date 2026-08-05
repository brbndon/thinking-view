import { shortModel } from "@/lib/format";

export function ModelBadge({
  model,
  provider,
}: {
  model: string;
  provider?: string;
}) {
  return (
    <span
      title={provider ? `${provider} · ${model}` : model}
      className="inline-flex items-center whitespace-nowrap rounded border border-ember-line/40 bg-ember/[0.05] px-1.5 py-px font-mono text-[11px] leading-4 text-ember-dim"
    >
      {shortModel(model)}
    </span>
  );
}

export function LiveDot({
  live,
  className = "",
}: {
  live: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
        live ? "animate-pulse-dot bg-ember" : "bg-faint"
      } ${className}`}
    />
  );
}

export function Wordmark({ live = false }: { live?: boolean }) {
  return (
    <span className="font-serif text-[17px] italic tracking-tight text-inktext">
      Thinking&nbsp;View
      <span
        className={`ml-2 inline-block h-1.5 w-1.5 rounded-full align-middle ${
          live ? "animate-pulse-dot bg-ember" : "bg-ember/60"
        }`}
      />
    </span>
  );
}

export function Segmented({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="view mode"
      className="inline-flex rounded-lg border border-hairline bg-panel p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          onKeyDown={(ev) => {
            if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
            ev.preventDefault();
            const idx = options.findIndex((x) => x.value === value);
            const next =
              ev.key === "ArrowRight"
                ? (idx + 1) % options.length
                : (idx - 1 + options.length) % options.length;
            onChange(options[next].value);
          }}
          className={`rounded-md px-3 py-1 font-mono text-[11px] transition-colors ${
            value === o.value
              ? "bg-raise text-inktext"
              : "text-faint hover:text-mute"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({
  label,
  value,
  ember = false,
  hint,
}: {
  label: string;
  value: string;
  ember?: boolean;
  /** plain-language explanation shown on hover/focus */
  hint?: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-[11px] text-faint">
      <span className="mr-1 uppercase tracking-[0.1em]">{label}</span>
      <span className={ember ? "text-ember-dim" : "text-mute"}>{value}</span>
      {hint && <Hint text={hint} />}
    </span>
  );
}

/**
 * Tiny "?" affordance with a plain-language explanation on hover/focus.
 * `focusable={false}` for use inside buttons (nested interactive elements
 * are invalid — hover only is fine there).
 */
export function Hint({
  text,
  focusable = true,
  align = "left",
  className = "",
}: {
  text: string;
  focusable?: boolean;
  /** which edge of the "?" the tooltip hangs from (right side avoids overflow near the viewport edge) */
  align?: "left" | "right";
  className?: string;
}) {
  const tipPos =
    align === "right"
      ? "left-auto right-0 translate-x-0"
      : "left-1/2 -translate-x-1/2";
  const tab = focusable ? { tabIndex: 0 } : {};
  return (
    <span
      {...tab}
      aria-label={text}
      className={`group relative inline-flex items-center ${className}`}
    >
      <span
        aria-hidden
        className="flex h-3.5 w-3.5 cursor-help items-center justify-center rounded-full border border-faint/40 font-mono text-[9px] leading-none text-faint transition-colors group-hover:border-ember-line/70 group-hover:text-ember-dim"
      >
        ?
      </span>
      <span
        role="tooltip"
        className={`pointer-events-none absolute top-full z-30 mt-1.5 w-56 rounded-md border border-hairline bg-raise px-2.5 py-1.5 font-sans text-[11px] font-normal leading-snug normal-case tracking-normal text-mute opacity-0 shadow-xl transition-opacity duration-100 group-focus-within:opacity-100 group-hover:opacity-100 ${tipPos}`}
      >
        {text}
      </span>
    </span>
  );
}
