import { Link } from "@tanstack/react-router";
import { OriginLogo } from "@/components/OriginLogo";

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-4">
          <OriginLogo variant="lockup" size="xs" to="/" />
          <span className="label-mono">
            Evidence-first text &amp; image forensics · Video &amp; documents upcoming
          </span>
        </div>
        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-4 label-mono"
        >
          <Link to="/analyze" search={{ mode: "text" }} className="hover:text-foreground">
            Analyze
          </Link>
          <Link to="/history" className="hover:text-foreground">
            History
          </Link>
          <Link to="/evaluation" className="hover:text-foreground">
            Evaluation
          </Link>
        </nav>
      </div>
    </footer>
  );
}
