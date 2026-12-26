import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { analyzeText } from "@/lib/analyze.functions";
import { analyzeImage } from "@/lib/image-analyze.functions";
import { MAX_CHARS, MIN_CHARS, validateText } from "@/lib/analysis";
import {
  validateImageClient,
  calculateAspectRatio,
  calculateMegapixels,
  MAX_IMAGE_BYTES,
  ALLOWED_IMAGE_MIME_TYPES,
} from "@/lib/image-analysis";
import { getGuestToken } from "@/lib/guest";
import { OriginLogo } from "@/components/OriginLogo";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import {
  UploadCloud,
  FileImage,
  AlertCircle,
  CheckCircle2,
  Lock,
  Sparkles,
  ArrowRight,
  RotateCcw,
} from "lucide-react";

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
        content: "Analyze text and images for signs of AI generation — no account needed.",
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
  Exclude<Mode, "text" | "image">,
  { label: string; accept: string; maxMb: number; note: string }
> = {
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
      <p className="label-mono flex items-center gap-2">
        <OriginLogo variant="icon" size="xs" to={false} eager />
        <span>New investigation · {mode}</span>
      </p>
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
                ? "bg-primary text-primary-foreground font-medium shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m}
          </Link>
        ))}
      </div>
      {mode === "text" ? <TextMode /> : mode === "image" ? <ImageMode /> : <FileMode mode={mode} />}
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

function formatImageAnalysisError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (/load failed|failed to fetch|networkerror/i.test(message)) {
    return "Network connection was interrupted while uploading or analyzing the image. Please try again.";
  }
  if (error instanceof Error && error.name === "AbortError") {
    return "Image analysis timed out or was cancelled. Please try again.";
  }
  return message || "Image analysis failed.";
}

function ImageMode() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageMeta, setImageMeta] = useState<{ width: number; height: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progressStatus, setProgressStatus] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const runImage = useServerFn(analyzeImage);
  const navigate = useNavigate();
  const qc = useQueryClient();

  function handleFileSelection(selectedFile: File | undefined) {
    setErr(null);
    if (!selectedFile) return;

    const validationErr = validateImageClient(selectedFile);
    if (validationErr) {
      setErr(validationErr);
      return;
    }

    setFile(selectedFile);
    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);

    // Read image dimensions in browser for immediate UX feedback
    const img = new Image();
    img.onload = () => {
      setImageMeta({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.src = objectUrl;
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files?.[0];
    handleFileSelection(droppedFile);
  }

  function clearFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setImageMeta(null);
    setErr(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function submit() {
    if (busy || !file) return;
    setBusy(true);
    setErr(null);
    setProgressStatus("Validating image binary signatures…");

    try {
      setProgressStatus("Securing image in private encrypted storage…");
      const formData = new FormData();
      formData.append("file", file);
      const guestToken = getGuestToken();
      if (guestToken) {
        formData.append("guestToken", guestToken);
      }

      setProgressStatus("Conducting forensic analysis with AI Analysis Service…");
      const { id } = await runImage({
        data: formData,
      });

      setProgressStatus("Persisting verified forensic record…");
      qc.invalidateQueries({ queryKey: ["scans"] });
      toast.success("Image forensic analysis completed.");
      navigate({ to: "/scans/$id", params: { id } });
    } catch (e) {
      console.error("Image analysis submission failed:", e);
      const msg = formatImageAnalysisError(e);
      setErr(msg);
      toast.error(msg);
      setBusy(false);
      setProgressStatus("");
    }
  }

  return (
    <div className="mt-6 space-y-6">
      {/* Upload & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "relative overflow-hidden rounded-lg border-2 border-dashed p-8 text-center transition-all",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-border bg-card hover:border-muted-foreground/40",
          file ? "border-solid border-border" : "",
        )}
      >
        <input
          id="image-file-input"
          ref={fileInputRef}
          type="file"
          accept={ALLOWED_IMAGE_MIME_TYPES.join(",")}
          className="hidden"
          onChange={(e) => handleFileSelection(e.target.files?.[0])}
          disabled={busy}
        />

        {!file ? (
          <div className="py-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-secondary text-primary">
              <UploadCloud className="h-7 w-7" />
            </div>
            <p className="mt-4 font-display text-2xl">Upload image for forensic analysis</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Drag and drop your image here, or browse from your device
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Badge variant="outline" className="text-xs">
                JPG / JPEG
              </Badge>
              <Badge variant="outline" className="text-xs">
                PNG
              </Badge>
              <Badge variant="outline" className="text-xs">
                WebP
              </Badge>
              <Badge variant="secondary" className="text-xs">
                Max 10 MB
              </Badge>
            </div>
            <Button
              variant="outline"
              className="mt-6"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              <FileImage className="mr-2 h-4 w-4" />
              Choose image
            </Button>
          </div>
        ) : (
          <div className="space-y-6 text-left">
            <div className="flex flex-col md:flex-row gap-6 items-start">
              {/* Image Preview */}
              {previewUrl && (
                <div className="relative aspect-video md:w-72 w-full rounded-md overflow-hidden border border-border bg-black/40 flex items-center justify-center">
                  <img
                    src={previewUrl}
                    alt="Upload preview"
                    className="max-h-full max-w-full object-contain"
                  />
                  <div className="absolute top-2 right-2">
                    <Badge
                      variant="secondary"
                      className="bg-background/80 backdrop-blur-sm text-[10px]"
                    >
                      Private Secure
                    </Badge>
                  </div>
                </div>
              )}

              {/* File Info */}
              <div className="flex-1 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-semibold text-lg text-foreground truncate max-w-md">
                      {file.name}
                    </h3>
                    <p className="text-xs text-muted-foreground font-mono">
                      {(file.size / 1024).toFixed(1)} KB · {file.type}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearFile}
                    disabled={busy}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <RotateCcw className="mr-1 h-3.5 w-3.5" />
                    Change
                  </Button>
                </div>

                {imageMeta && (
                  <div className="grid grid-cols-3 gap-2 rounded-md bg-secondary/50 p-3 text-xs">
                    <div>
                      <span className="text-muted-foreground block">Dimensions</span>
                      <span className="font-mono font-medium">
                        {imageMeta.width} × {imageMeta.height}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Aspect Ratio</span>
                      <span className="font-mono font-medium">
                        {calculateAspectRatio(imageMeta.width, imageMeta.height)}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Resolution</span>
                      <span className="font-mono font-medium">
                        {calculateMegapixels(imageMeta.width, imageMeta.height)} MP
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
                  <Lock className="h-3.5 w-3.5 text-primary" />
                  <span>Stored in private bucket with zero public URL exposure</span>
                </div>
              </div>
            </div>

            {/* Action Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border pt-4">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {busy && <OriginLogo variant="icon" size="xs" to={false} />}
                <span>{busy ? progressStatus : "Ready for forensic examination"}</span>
              </span>
              <Button onClick={submit} disabled={busy} className="w-full sm:w-auto">
                {busy ? (
                  <>
                    <Sparkles className="mr-2 h-4 w-4 animate-spin text-primary-foreground" />
                    <span>Analyzing image…</span>
                  </>
                ) : (
                  <>
                    <span>Run forensic analysis</span>
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Error Alert */}
      {err && (
        <div className="flex items-center gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-destructive">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-sm font-medium">{err}</p>
        </div>
      )}

      {/* Security & Forensics Footnote */}
      <div className="rounded-lg border border-border bg-card/60 p-4 text-xs text-muted-foreground space-y-2">
        <div className="flex items-center gap-2 text-foreground font-medium">
          <CheckCircle2 className="h-4 w-4 text-primary" />
          <span>Forensic Examination Scope</span>
        </div>
        <p>
          Image analysis operates via the <strong>AI Analysis Service</strong> evaluating generative
          diffusion artifacts, anatomical inconsistencies, lighting contradictions, high-frequency
          noise distributions, and edge transitions. No account required.
        </p>
      </div>
    </div>
  );
}

function FileMode({ mode }: { mode: Exclude<Mode, "text" | "image"> }) {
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
          shown. We won't display simulated findings. Text and Image analyses are fully working
          today.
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
