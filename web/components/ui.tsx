"use client";
import { Check, Copy } from "lucide-react";
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

export function Button({ tone = "plain", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "main" | "plain" | "quiet" }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        tone === "main" && "bg-aqua text-deep hover:bg-[#86ebde]",
        tone === "plain" && "bg-raised hover:bg-line",
        tone === "quiet" && "px-2 text-mute hover:text-text",
        className,
      )}
    />
  );
}

const field = "h-10 w-full min-w-0 rounded-lg border border-line bg-deep px-3 text-sm placeholder:text-mute/70";
export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input {...rest} className={cx(field, className)} />;
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...rest} className={cx(field, className)} />;

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block text-sm">
    <span className="mb-1.5 block text-mute">{label}</span>
    {children}
    {hint ? <span className="mt-1.5 block text-xs text-mute">{hint}</span> : null}
  </label>
);

export function Slider({ label, value, min, max, step, unit = "", onChange, digits = 0 }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string; digits?: number; onChange: (v: number) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between text-mute"><span>{label}</span><span className="text-text">{value.toFixed(digits).replace(".", ",")}{unit}</span></span>
      <input type="range" className="mt-1.5 h-6 w-full" {...{ min, max, step, value }} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex min-h-9 items-center gap-2.5 text-sm">
    <input type="checkbox" className="size-4.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);

export const Notice = ({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) => (
  <div role={tone === "error" ? "alert" : undefined} className={cx("rounded-lg border-l-4 bg-panel px-4 py-3 text-sm leading-relaxed", tone === "error" ? "border-coral" : "border-aqua")}>{children}</div>
);

export const Bar = ({ value, label }: { value: number; label: string }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-raised">
    <div className="h-full bg-aqua transition-[width] duration-500" style={{ width: `${Math.max(2, value * 100)}%` }} />
  </div>
);

export function CopyText({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState("done"); } catch { setState("failed"); }
    setTimeout(() => setState("idle"), 1800);
  };
  return (
    <div className="flex items-start gap-2 rounded-lg bg-deep py-2 pr-2 pl-3">
      <p className="min-w-0 flex-1 py-1.5 text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{text}</p>
      <button type="button" onClick={copy} aria-label={`${label} kopieren`} className="flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-mute hover:bg-raised hover:text-text">
        {state === "done" ? <Check size={15} /> : <Copy size={15} />}
        {state === "done" ? "Kopiert" : state === "failed" ? "Nicht möglich" : "Kopieren"}
      </button>
    </div>
  );
}
