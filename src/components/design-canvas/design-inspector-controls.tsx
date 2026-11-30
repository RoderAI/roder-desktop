import { useState } from "react";
import { cn } from "@/lib/utils";

export function InspectorInput({
  label,
  onCommit,
  value,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => Promise<void>;
}): React.JSX.Element {
  const [draft, setDraft] = useState(value);
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
      {label}
      <input
        value={draft}
        aria-label={label}
        className="h-8 rounded-md border border-input bg-background px-2 text-base font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => void onCommit(draft)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

export function InspectorTextarea({
  label,
  onCommit,
  value,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => Promise<void>;
}): React.JSX.Element {
  const [draft, setDraft] = useState(value);
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
      {label}
      <textarea
        value={draft}
        aria-label={label}
        rows={4}
        className="min-h-24 resize-y rounded-md border border-input bg-background px-2 py-1 text-base font-normal text-foreground outline-none focus:ring-2 focus:ring-ring/20"
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          if (draft !== value) {
            void onCommit(draft);
          }
        }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

export function ImageUploadInput({ onCommit }: { onCommit: (src: string) => Promise<void> }): React.JSX.Element {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
      Upload image
      <input
        type="file"
        aria-label="Upload image"
        accept="image/*"
        className="block w-full rounded-md border border-input bg-background px-2 py-1 text-sm text-foreground file:mr-2 file:rounded-md file:border-0 file:bg-muted file:px-2 file:py-1 file:text-sm file:text-foreground"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (!file) {
            return;
          }
          const reader = new FileReader();
          reader.addEventListener("load", () => {
            if (typeof reader.result === "string") {
              void onCommit(reader.result);
            }
          });
          reader.readAsDataURL(file);
        }}
      />
    </label>
  );
}

export function InspectorNumber({
  label,
  onCommit,
  value,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => Promise<void>;
}): React.JSX.Element {
  return <InspectorInput label={label} value={String(value)} onCommit={(next) => onCommit(Number(next) || 0)} />;
}

export function InspectorColor({
  label,
  onCommit,
  value,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => Promise<void>;
}): React.JSX.Element {
  const [draft, setDraft] = useState(value);
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
      {label}
      <div className="flex h-8 overflow-hidden rounded-md border border-input bg-background">
        <input
          type="color"
          value={draft}
          aria-label={`${label} color`}
          className="h-full w-9 shrink-0 cursor-pointer border-0 bg-transparent p-1"
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={() => void onCommit(draft)}
        />
        <input
          value={draft}
          aria-label={label}
          className="min-w-0 flex-1 bg-transparent px-2 text-base font-medium text-foreground outline-none"
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={() => void onCommit(draft)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        />
      </div>
    </label>
  );
}

export function InspectorToggle({
  active,
  label,
  onCommit,
}: {
  active: boolean;
  label: string;
  onCommit: (active: boolean) => Promise<void>;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={cn(
        "flex h-8 items-center justify-center rounded-md border px-2 text-sm font-medium",
        active
          ? "border-ring bg-accent text-accent-foreground"
          : "border-input bg-background text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
      aria-pressed={active}
      onClick={() => void onCommit(!active)}
    >
      {label}
    </button>
  );
}

export function InspectorSegmented<T extends string>({
  label,
  onCommit,
  options,
  value,
}: {
  label: string;
  value: T;
  options: Array<{ label: string; value: T }>;
  onCommit: (value: T) => Promise<void>;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
      {label}
      <div className="flex items-center overflow-hidden rounded-md border border-input bg-background">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            className={cn(
              "h-8 min-w-0 flex-auto whitespace-nowrap border-border px-1.5 text-center text-xs text-muted-foreground transition hover:bg-accent/70 hover:text-foreground [&:not(:last-child)]:border-r",
              option.value === value && "bg-accent text-accent-foreground",
            )}
            onClick={() => void onCommit(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
