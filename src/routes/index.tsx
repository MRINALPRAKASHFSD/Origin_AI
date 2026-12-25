import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: `${BRAND.name} — Forensic AI content analysis` },
      {
        name: "description",
        content:
          "Examine text and images for signs of AI generation, with the observed signals and their limitations explained.",
      },
      { property: "og:title", content: `${BRAND.name} — Forensic AI content analysis` },
      {
        property: "og:description",
        content: "Evidence on possible AI origin in text and images, with uncertainty stated.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const modes = [
  ["text", "Text", "Available"],
  ["image", "Image", "Available"],
  ["video", "Video", "Coming soon"],
  ["document", "Document", "Coming soon"],
] as const;

const steps = [
  [
    "01",
    "Submit",
    "Paste 200 to 20,000 characters of text, or upload a JPG, PNG or WebP image up to 10 MB.",
  ],
  [
    "02",
    "Examine",
    "AI analysis looks for signals such as templated phrasing in text, or inconsistent lighting and generation artifacts in images.",
  ],
  ["03", "Review", "Read the observed signals and their limitations before drawing a conclusion."],
];

function Index() {
  return (
    <main>
      <section className="relative overflow-hidden border-b border-border bg-forensic-grid">
        <div className="mx-auto max-w-6xl px-6 pb-24 pt-24 md:pt-32">
          <p className="label-mono">Case file · Text & image forensics</p>
          <h1 className="mt-6 max-w-4xl font-display text-6xl leading-[0.95] md:text-8xl">
            Where did this <em className="text-primary">text or image</em> come from?
          </h1>
          <p className="mt-8 max-w-xl text-lg text-muted-foreground">
            {BRAND.name} examines writing and images for signs of AI generation and shows you the
            evidence, instead of a single magic number.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to="/analyze" search={{ mode: "text" }}>
                Analyze Content
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href="#how">Explore How It Works</a>
            </Button>
          </div>
          <p className="mt-4 label-mono">No account required</p>
          <div className="mt-12 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
            {modes.map(([m, label, status]) => (
              <Link
                key={m}
                to="/analyze"
                search={{ mode: m }}
                className="group bg-card p-6 transition-colors hover:bg-accent"
              >
                <p className="font-display text-3xl group-hover:text-primary">{label}</p>
                <p className="mt-2 label-mono">{status}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section
        id="how"
        className="mx-auto grid max-w-6xl gap-px border-x border-border bg-border md:grid-cols-3"
      >
        {steps.map(([n, t, d]) => (
          <div key={n} className="bg-background p-8">
            <span className="font-mono text-xs text-primary">{n}</span>
            <h3 className="mt-4 font-display text-3xl">{t}</h3>
            <p className="mt-3 text-sm text-muted-foreground">{d}</p>
          </div>
        ))}
      </section>

      <section className="border-t border-border">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <p className="label-mono">Our principles</p>
          <div className="mt-6 grid gap-10 md:grid-cols-2">
            <h2 className="font-display text-4xl leading-tight md:text-5xl">
              Detection is evidence, not a verdict.
            </h2>
            <ul className="space-y-4 text-muted-foreground">
              <li>— We never fabricate results or accuracy figures.</li>
              <li>— Scores are model estimates, not measured probabilities.</li>
              <li>— No AI signals is not proof of human origin.</li>
              <li>— Short, technical or translated text is often inconclusive — and we say so.</li>
              <li>— Compression, resizing or editing can make image signals harder to read.</li>
            </ul>
          </div>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-6 py-8 label-mono">
          <span>{BRAND.name}</span>
          <span>Video & document analysis coming soon</span>
          <Link to="/evaluation" className="hover:text-foreground">
            Research (experimental)
          </Link>
        </div>
      </footer>
    </main>
  );
}
