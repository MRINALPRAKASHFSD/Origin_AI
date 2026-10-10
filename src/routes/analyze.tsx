import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { analyzeText } from "@/lib/analyze.functions";
import { MAX_CHARS, MIN_CHARS, validateText } from "@/lib/analysis";
import { getGuestToken } from "@/lib/guest";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

export const MODES = ["text", "image", "video", "document"] as const;
type Mode = (typeof MODES)[number];

export const Route = createFileRoute("/analyze")({
  validateSearch: (s: Record<string, unknown>): { mode: Mode } => ({
    mode: MODES.includes(s["mode"] as Mode) ? (s["mode"] as Mode) : "text",
  }),
  head: () => ({
    meta: [
      { title: `Analyze content — ${BRAND.name}` },
      {
        name: "description",
        content: "Analyze text for signs of AI generation — no account needed.",
      },
      { property: "og:title", content: `Analyze content — ${BRAND.name}` },
      {
        property: "og:description",
        content: "Forensic AI-origin analysis, free to try without signing in.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AnalyzePage,
});

const FILE_MODES: Record<
  Exclude<Mode, "text">,
  { label: string; accept: string; maxMb: number; note: string }
> = {
  image: {
    label: "Image",
    accept: "image/jpeg,image/png,image/webp",
    maxMb: 10,
    note: "JPG, PNG or WebP up to 10 MB",
  },
  video: {
    label: "Video",
    accept: "video/mp4,video/webm,video/quicktime",
    maxMb: 200,
    note: "MP4, WebM or MOV up to 200 MB",
  },
  document: {
    label: "Document",
    accept:
      "application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain",
    maxMb: 20,
    note: "PDF, DOCX or TXT up to 20 MB",
  },
};

function AnalyzePage() {
  const { mode } = Route.useSearch();
  return (
    <main className="mx-auto max-w-4xl px-6 py-14">
      <p className="label-mono">New investigation · {mode}</p>
      <h1 className="mt-3 font-display text-5xl">Analyze content</h1>
      <div
        role="tablist"
        className="mt-8 flex flex-wrap gap-1 rounded-lg border border-border bg-card p-1"
      >
        {MODES.map((m) => (
          <Link
            key={m}
            to="/analyze"
            search={{ mode: m }}
            role="tab"
            aria-selected={mode === m}
            className={cn(
              "flex-1 rounded-md px-4 py-2 text-center text-sm capitalize transition-colors",
              mode === m
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m}
          </Link>
        ))}
      </div>
      {mode === "text" ? <TextMode /> : <FileMode mode={mode} />}
    </main>
  );
}

function TextMode() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const run = useServerFn(analyzeText);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const len = text.trim().length;
  const invalid = validateText(text);

  async function submit() {
    if (busy) return;
    if (invalid) {
      toast.error(invalid);
      return;
    }
    setBusy(true);
    try {
      const { id } = await run({ data: { text, guestToken: getGuestToken() } });
      qc.invalidateQueries({ queryKey: ["scans"] });
      navigate({ to: "/scans/$id", params: { id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Analysis failed");
      setBusy(false);
    }
  }

  return (
    <>
      <div className="relative mt-6 overflow-hidden rounded-lg border border-border bg-card">
        {busy && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-transparent via-primary/15 to-transparent animate-scanline" />
        )}
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
          aria-label="Text to analyze"
          placeholder="Paste text here…"
          className="min-h-[360px] resize-y border-0 bg-transparent p-6 text-base leading-relaxed focus-visible:ring-0"
        />
        <div className="flex items-center justify-between border-t border-border px-6 py-3">
          <span className="font-mono text-xs text-muted-foreground">
            {len.toLocaleString()} / {MAX_CHARS.toLocaleString()} chars{" "}
            {len < MIN_CHARS && `· min ${MIN_CHARS}`}
          </span>
          <Button onClick={submit} disabled={busy || !!invalid}>
            {busy ? "Analyzing — this takes ~20s…" : "Run analysis"}
          </Button>
        </div>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        No account needed. Analysis is performed by a large language model examining linguistic
        signals. It is not a calibrated detector and should never be the sole basis for decisions
        about a person.
      </p>
    </>
  );
}

function FileMode({ mode }: { mode: Exclude<Mode, "text"> }) {
  const cfg = FILE_MODES[mode];
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);

  function pick(f: File | undefined) {
    setFile(null);
    setErr(null);
    if (!f) return;
    if (!cfg.accept.split(",").includes(f.type))
      return setErr(`Unsupported file type. Accepted: ${cfg.note}.`);
    if (f.size > cfg.maxMb * 1024 * 1024)
      return setErr(`File is too large. Limit: ${cfg.maxMb} MB.`);
    setFile(f);
  }

  return (
    <div className="mt-6 rounded-lg border border-border bg-card p-8">
      <div className="rounded-md border border-dashed border-border p-10 text-center">
        <p className="font-display text-3xl">{cfg.label} analysis</p>
        <p className="mt-2 text-sm text-muted-foreground">{cfg.note}</p>
        <input
          ref={ref}
          type="file"
          accept={cfg.accept}
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0])}
        />
        <Button variant="outline" className="mt-6" onClick={() => ref.current?.click()}>
          Choose file
        </Button>
        {err && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {err}
          </p>
        )}
        {file && (
          <p className="mt-4 font-mono text-xs text-muted-foreground">
            {file.name} · {(file.size / 1048576).toFixed(1)} MB
          </p>
        )}
      </div>
      <div className="mt-6 border-l-2 border-primary pl-4">
        <p className="label-mono">Not yet available</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {cfg.label} detection is not connected yet, so no file is uploaded and no result will be
          shown. We won't display simulated findings. Text analysis is fully working today.
        </p>
        <Button asChild size="sm" className="mt-4">
          <Link to="/analyze" search={{ mode: "text" }}>
            Analyze text instead
          </Link>
        </Button>
      </div>
    </div>
  );
}
