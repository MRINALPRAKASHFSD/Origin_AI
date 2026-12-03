import { Fragment, useId, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  ImageFailureBoundaryScenario,
  ImageSecurityControl,
} from "@/lib/image-verification-report";

interface ImageSecurityVerificationSectionProps {
  securityControls: ImageSecurityControl[];
  failureBoundaries: ImageFailureBoundaryScenario[];
}

function StatusIndicator({
  status,
}: {
  status: ImageSecurityControl["status"] | ImageFailureBoundaryScenario["status"];
}) {
  if (status === "FAIL") {
    return (
      <Badge
        variant="outline"
        className="border-destructive/45 bg-destructive/15 text-red-400 font-mono text-xs font-semibold whitespace-nowrap shrink-0 px-2.5 py-0.5"
      >
        FAIL
      </Badge>
    );
  }

  if (status === "NOT_MEASURED") {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/35 bg-amber-500/10 text-amber-300 font-mono text-xs font-medium whitespace-nowrap shrink-0 px-2.5 py-0.5"
      >
        NOT MEASURED
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="border-emerald-500/35 bg-emerald-500/10 text-emerald-400 font-mono text-xs font-semibold whitespace-nowrap shrink-0 px-2.5 py-0.5"
    >
      PASS
    </Badge>
  );
}

export function ImageSecurityVerificationSection({
  securityControls,
  failureBoundaries,
}: ImageSecurityVerificationSectionProps) {
  const [activeCategory, setActiveCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [expandedControlIds, setExpandedControlIds] = useState<Record<string, boolean>>({});
  const [expandedBoundaryIndices, setExpandedBoundaryIndices] = useState<Record<number, boolean>>(
    {},
  );

  const searchInputId = useId();
  const baseId = useId();

  // Dynamic audit metrics derived from actual data
  const totalControls = securityControls.length;
  const passedControls = securityControls.filter((c) => c.status === "PASS").length;
  const failedControls = securityControls.filter((c) => c.status === "FAIL").length;
  const notMeasuredControls = securityControls.filter((c) => c.status === "NOT_MEASURED").length;

  const totalBoundaries = failureBoundaries.length;
  const passedBoundaries = failureBoundaries.filter((b) => b.status === "PASS").length;
  const failedBoundaries = failureBoundaries.filter((b) => b.status === "FAIL").length;

  const categoryEntries = useMemo(() => {
    const counts = new Map<string, { total: number; failed: number }>();
    for (const control of securityControls) {
      const current = counts.get(control.category) ?? { total: 0, failed: 0 };
      current.total += 1;
      if (control.status === "FAIL") current.failed += 1;
      counts.set(control.category, current);
    }
    return Array.from(counts.entries()).map(([name, meta]) => ({
      name,
      count: meta.total,
      failed: meta.failed,
    }));
  }, [securityControls]);

  const categoriesPassingCount = categoryEntries.filter((c) => c.failed === 0).length;

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredControls = useMemo(() => {
    return securityControls.filter((control) => {
      if (activeCategory !== "All" && control.category !== activeCategory) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        control.id.toLowerCase().includes(normalizedQuery) ||
        control.category.toLowerCase().includes(normalizedQuery) ||
        control.requirement.toLowerCase().includes(normalizedQuery) ||
        control.testPerformed.toLowerCase().includes(normalizedQuery) ||
        control.expectedResult.toLowerCase().includes(normalizedQuery) ||
        control.actualResult.toLowerCase().includes(normalizedQuery) ||
        control.evidenceRef.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [securityControls, activeCategory, normalizedQuery]);

  const isFiltered = activeCategory !== "All" || normalizedQuery.length > 0;
  const totalAllChecks = totalControls + totalBoundaries;
  const totalPassedChecks = passedControls + passedBoundaries;
  const totalFailedChecks = failedControls + failedBoundaries;
  const controlPassPercent =
    totalControls > 0 ? Math.round((passedControls / totalControls) * 100) : 0;

  const allFilteredControlsExpanded =
    filteredControls.length > 0 && filteredControls.every((c) => Boolean(expandedControlIds[c.id]));

  const allBoundariesExpanded =
    failureBoundaries.length > 0 &&
    failureBoundaries.every((_, idx) => Boolean(expandedBoundaryIndices[idx]));

  function toggleControl(id: string) {
    setExpandedControlIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleAllFilteredControls() {
    if (allFilteredControlsExpanded) {
      setExpandedControlIds((prev) => {
        const next = { ...prev };
        for (const c of filteredControls) {
          delete next[c.id];
        }
        return next;
      });
    } else {
      setExpandedControlIds((prev) => {
        const next = { ...prev };
        for (const c of filteredControls) {
          next[c.id] = true;
        }
        return next;
      });
    }
  }

  function toggleBoundary(index: number) {
    setExpandedBoundaryIndices((prev) => ({ ...prev, [index]: !prev[index] }));
  }

  function toggleAllBoundaries() {
    if (allBoundariesExpanded) {
      setExpandedBoundaryIndices({});
    } else {
      const next: Record<number, boolean> = {};
      for (let i = 0; i < failureBoundaries.length; i += 1) {
        next[i] = true;
      }
      setExpandedBoundaryIndices(next);
    }
  }

  function resetFilters() {
    setActiveCategory("All");
    setSearchQuery("");
  }

  return (
    <div className="space-y-10">
      {/* A. PAGE HEADING & OVERALL VERIFICATION STATUS */}
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <h2 className="font-display text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
            Security Verification
          </h2>
          <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
            Audit verification matrix covering secret isolation, file ingestion guards, private
            storage enforcement, authorization, and fail-closed boundary tests.
          </p>
        </div>

        <div className="shrink-0">
          {totalFailedChecks > 0 ? (
            <div className="inline-flex items-center gap-2.5 rounded-md border border-destructive/45 bg-destructive/15 px-3.5 py-2 text-xs font-mono font-semibold text-red-400 tabular-nums">
              <span className="h-2 w-2 rounded-full bg-red-400" aria-hidden="true" />
              <span>
                VERIFICATION FAILED · {totalFailedChecks}/{totalAllChecks} FAILED
              </span>
            </div>
          ) : notMeasuredControls > 0 ? (
            <div className="inline-flex items-center gap-2.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-mono font-medium text-amber-300 tabular-nums">
              <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
              <span>
                PARTIAL VERIFICATION · {totalPassedChecks}/{totalAllChecks} PASS
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-2.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-mono font-semibold text-emerald-400 tabular-nums">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              <span>
                VERIFIED PASS · {totalPassedChecks}/{totalAllChecks} CHECKS
              </span>
            </div>
          )}
        </div>
      </header>

      {/* B. DYNAMIC SUMMARY METRICS */}
      <section aria-label="Security verification summary metrics">
        <dl className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border rounded-lg border border-border bg-card">
          <div className="p-5 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Verified Controls</dt>
            <dd className="flex items-baseline gap-2.5">
              <span className="font-display text-3xl sm:text-4xl text-foreground tabular-nums">
                {passedControls}/{totalControls}
              </span>
              <span
                className={cn(
                  "font-mono text-xs tabular-nums",
                  failedControls > 0 ? "text-red-400" : "text-emerald-400",
                )}
              >
                {controlPassPercent}% PASS
              </span>
            </dd>
            <p className="text-xs text-muted-foreground">
              {failedControls > 0
                ? `${failedControls} control failure${failedControls === 1 ? "" : "s"} flagged`
                : notMeasuredControls > 0
                  ? `${notMeasuredControls} control not measured`
                  : "All enforcement requirements verified"}
            </p>
          </div>

          <div className="p-5 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">Security Categories</dt>
            <dd className="flex items-baseline gap-2.5">
              <span className="font-display text-3xl sm:text-4xl text-foreground tabular-nums">
                {categoryEntries.length}
              </span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {categoriesPassingCount}/{categoryEntries.length} PASSING
              </span>
            </dd>
            <p className="text-xs text-muted-foreground">
              Covers secrets, uploads, storage, auth, quotas, boundaries, integrity
            </p>
          </div>

          <div className="p-5 space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">
              Negative Testing Scenarios
            </dt>
            <dd className="flex items-baseline gap-2.5">
              <span className="font-display text-3xl sm:text-4xl text-foreground tabular-nums">
                {totalBoundaries}
              </span>
              <span
                className={cn(
                  "font-mono text-xs tabular-nums",
                  failedBoundaries > 0 ? "text-red-400" : "text-emerald-400",
                )}
              >
                {passedBoundaries}/{totalBoundaries} PASS
              </span>
            </dd>
            <p className="text-xs text-muted-foreground">
              Adversarial inputs, service timeouts, and cross-tenant isolation tests
            </p>
          </div>
        </dl>
      </section>

      {/* C & D. CATEGORY NAVIGATION, SEARCH & VERIFIED SECURITY CONTROLS */}
      <section aria-labelledby={`${baseId}-controls-heading`} className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h3
              id={`${baseId}-controls-heading`}
              className="text-xl font-semibold tracking-tight text-foreground"
            >
              Verified Security Controls
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Inspect control requirements, executed test methods, expected criteria, and verified
              implementation references.
            </p>
          </div>

          <div className="relative w-full md:w-80 lg:w-96 shrink-0">
            <label htmlFor={searchInputId} className="sr-only">
              Search security controls by ID, category, requirement, test, or reference
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id={searchInputId}
              type="text"
              role="searchbox"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by ID, category, requirement, test…"
              className="h-10 pl-9 pr-9 bg-card border-border text-sm text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search query"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Navigation */}
        <div className="space-y-3">
          <div
            role="group"
            aria-label="Filter security controls by category"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={activeCategory === "All"}
              onClick={() => setActiveCategory("All")}
              className={cn(
                "inline-flex items-center gap-2 min-h-9 px-3 py-1.5 rounded-md border text-xs sm:text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeCategory === "All"
                  ? "bg-primary text-primary-foreground border-primary font-medium"
                  : "bg-card text-foreground/85 border-border hover:bg-secondary hover:text-foreground",
              )}
            >
              <span>All</span>
              <span
                className={cn(
                  "font-mono text-xs tabular-nums",
                  activeCategory === "All" ? "text-primary-foreground/85" : "text-muted-foreground",
                )}
              >
                {totalControls}
              </span>
            </button>

            {categoryEntries.map((cat) => {
              const isActive = activeCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveCategory(cat.name)}
                  className={cn(
                    "inline-flex items-center gap-2 min-h-9 px-3 py-1.5 rounded-md border text-xs sm:text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "bg-primary text-primary-foreground border-primary font-medium"
                      : "bg-card text-foreground/85 border-border hover:bg-secondary hover:text-foreground",
                  )}
                >
                  <span>{cat.name}</span>
                  <span
                    className={cn(
                      "font-mono text-xs tabular-nums",
                      isActive ? "text-primary-foreground/85" : "text-muted-foreground",
                    )}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active filter & expand utility row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2" aria-live="polite">
              <span className="font-mono tabular-nums">
                Showing {filteredControls.length} of {totalControls} controls
              </span>
              {activeCategory !== "All" && (
                <span>
                  · Category:{" "}
                  <strong className="font-medium text-foreground">{activeCategory}</strong>
                </span>
              )}
              {normalizedQuery.length > 0 && (
                <span>
                  · Query:{" "}
                  <strong className="font-mono text-foreground">
                    &ldquo;{searchQuery.trim()}&rdquo;
                  </strong>
                </span>
              )}
              {isFiltered && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="ml-1 font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1 py-0.5"
                >
                  Reset filters
                </button>
              )}
            </div>

            {filteredControls.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={toggleAllFilteredControls}
                className="h-9 px-3 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {allFilteredControlsExpanded ? "Collapse all details" : "Expand all details"}
              </Button>
            )}
          </div>
        </div>

        {/* Empty State */}
        {filteredControls.length === 0 ? (
          <div className="rounded-lg border border-border bg-card px-6 py-12 text-center space-y-3">
            <p className="text-sm font-medium text-foreground">
              No security controls match your current filters.
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Try clearing your search query or switching back to all security categories.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={resetFilters}
              className="mt-2 h-9 cursor-pointer"
            >
              Reset filters
            </Button>
          </div>
        ) : (
          <>
            {/* DESKTOP & TABLET DATA TABLE */}
            <div className="hidden md:block rounded-lg border border-border bg-card overflow-hidden">
              <div className="max-h-[680px] overflow-auto">
                <table className="w-full border-separate border-spacing-0 text-left">
                  <caption className="sr-only">
                    Verified image security controls audit matrix with expandable evidence details
                  </caption>
                  <thead className="sticky top-0 z-10">
                    <tr className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                      <th
                        scope="col"
                        className="bg-secondary border-b border-border py-3.5 px-4 font-medium w-[132px] whitespace-nowrap"
                      >
                        ID
                      </th>
                      <th
                        scope="col"
                        className="bg-secondary border-b border-border py-3.5 px-4 font-medium hidden lg:table-cell w-[164px] whitespace-nowrap"
                      >
                        Category
                      </th>
                      <th
                        scope="col"
                        className="bg-secondary border-b border-border py-3.5 px-4 font-medium min-w-[230px]"
                      >
                        Security Requirement
                      </th>
                      <th
                        scope="col"
                        className="bg-secondary border-b border-border py-3.5 px-4 font-medium min-w-[220px]"
                      >
                        Test Performed
                      </th>
                      <th
                        scope="col"
                        className="bg-secondary border-b border-border py-3.5 px-4 font-medium hidden xl:table-cell min-w-[205px]"
                      >
                        Expected Result
                      </th>
                      <th
                        scope="col"
                        className="bg-secondary border-b border-border py-3.5 px-4 font-medium w-[120px] text-right whitespace-nowrap"
                      >
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredControls.map((sc) => {
                      const isExpanded = Boolean(expandedControlIds[sc.id]);
                      const detailRowId = `${baseId}-control-detail-${sc.id}`;
                      return (
                        <Fragment key={sc.id}>
                          <tr
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest("button, a, code")) return;
                              if (
                                typeof window !== "undefined" &&
                                window.getSelection()?.toString()
                              )
                                return;
                              toggleControl(sc.id);
                            }}
                            className={cn(
                              "transition-colors hover:bg-accent/35 cursor-pointer [&>td]:border-b [&>td]:border-border/70",
                              isExpanded && "bg-accent/25",
                            )}
                          >
                            <td className="py-4 px-4 align-top whitespace-nowrap">
                              <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
                                {sc.id}
                              </span>
                            </td>
                            <td className="py-4 px-4 align-top hidden lg:table-cell text-sm font-medium text-foreground/90">
                              {sc.category}
                            </td>
                            <td className="py-4 px-4 align-top text-sm text-foreground leading-relaxed">
                              <div className="space-y-1">
                                <span className="block font-medium">{sc.requirement}</span>
                                <span className="block lg:hidden text-xs text-muted-foreground">
                                  {sc.category}
                                </span>
                              </div>
                            </td>
                            <td className="py-4 px-4 align-top text-sm text-muted-foreground leading-relaxed">
                              {sc.testPerformed}
                            </td>
                            <td className="py-4 px-4 align-top hidden xl:table-cell text-sm text-muted-foreground leading-relaxed">
                              {sc.expectedResult}
                            </td>
                            <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-2">
                                <StatusIndicator status={sc.status} />
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  aria-controls={detailRowId}
                                  aria-label={
                                    isExpanded
                                      ? `Collapse verification details for ${sc.id}`
                                      : `Expand verification details for ${sc.id}`
                                  }
                                  onClick={() => toggleControl(sc.id)}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border/70 bg-background/60 text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr id={detailRowId} className="bg-background/60">
                              <td colSpan={6} className="px-4 py-4 border-b border-border/70">
                                <dl className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-sm">
                                  <div className="xl:hidden space-y-1">
                                    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                                      Expected Result
                                    </dt>
                                    <dd className="text-foreground/90 leading-relaxed">
                                      {sc.expectedResult}
                                    </dd>
                                  </div>
                                  <div className="space-y-1 lg:col-span-2 xl:col-span-2">
                                    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                                      Actual Verified Result
                                    </dt>
                                    <dd className="text-foreground leading-relaxed">
                                      {sc.actualResult}
                                    </dd>
                                  </div>
                                  <div className="space-y-1">
                                    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                                      Evidence Reference
                                    </dt>
                                    <dd>
                                      <code className="inline-block rounded border border-border bg-card px-2 py-1 font-mono text-xs text-primary break-all">
                                        {sc.evidenceRef}
                                      </code>
                                    </dd>
                                  </div>
                                </dl>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* MOBILE EXPANDABLE CONTROL CARDS */}
            <div className="md:hidden space-y-3" aria-label="Security controls list">
              {filteredControls.map((sc) => {
                const isExpanded = Boolean(expandedControlIds[sc.id]);
                const mobileDetailId = `${baseId}-mobile-control-${sc.id}`;
                return (
                  <article
                    key={sc.id}
                    className="rounded-lg border border-border bg-card overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={mobileDetailId}
                      onClick={() => toggleControl(sc.id)}
                      className="w-full text-left p-4 space-y-2.5 transition-colors hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap shrink-0">
                            {sc.id}
                          </span>
                          <span className="text-xs text-muted-foreground truncate">
                            {sc.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusIndicator status={sc.status} />
                          <ChevronDown
                            className={cn(
                              "h-4 w-4 text-muted-foreground transition-transform",
                              isExpanded && "rotate-180 text-foreground",
                            )}
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                      <p className="text-sm font-medium text-foreground leading-relaxed">
                        {sc.requirement}
                      </p>
                    </button>

                    {isExpanded && (
                      <dl
                        id={mobileDetailId}
                        className="border-t border-border/70 bg-background/55 p-4 space-y-3 text-sm"
                      >
                        <div className="space-y-1">
                          <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Test Performed
                          </dt>
                          <dd className="text-muted-foreground leading-relaxed">
                            {sc.testPerformed}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Expected Result
                          </dt>
                          <dd className="text-foreground/90 leading-relaxed">
                            {sc.expectedResult}
                          </dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Actual Verified Result
                          </dt>
                          <dd className="text-foreground leading-relaxed">{sc.actualResult}</dd>
                        </div>
                        <div className="space-y-1">
                          <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Evidence Reference
                          </dt>
                          <dd>
                            <code className="inline-block rounded border border-border bg-card px-2 py-1 font-mono text-xs text-primary break-all">
                              {sc.evidenceRef}
                            </code>
                          </dd>
                        </div>
                      </dl>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* E. NEGATIVE TESTING & FAILURE BOUNDARIES (VISUALLY SEPARATE AUDIT LEDGER) */}
      <section
        aria-labelledby={`${baseId}-boundaries-heading`}
        className="pt-8 border-t border-border space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h3
              id={`${baseId}-boundaries-heading`}
              className="font-display text-2xl sm:text-3xl font-normal tracking-tight text-foreground"
            >
              Negative Testing & Failure Boundaries
            </h3>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Verified fault-injection, malformed input, and session isolation checks that fail
              safely without leaking quotas or internal details.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Badge
              variant="outline"
              className={cn(
                "font-mono text-xs tabular-nums px-2.5 py-1",
                failedBoundaries > 0
                  ? "border-destructive/45 bg-destructive/15 text-red-400"
                  : "border-emerald-500/35 bg-emerald-500/10 text-emerald-400",
              )}
            >
              {passedBoundaries}/{totalBoundaries} SCENARIOS PASS
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleAllBoundaries}
              className="h-9 px-3 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {allBoundariesExpanded ? "Hide all traces" : "Show all traces"}
            </Button>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card divide-y divide-border overflow-hidden">
          {failureBoundaries.map((fb, idx) => {
            const isExpanded = Boolean(expandedBoundaryIndices[idx]);
            const traceId = `${baseId}-boundary-trace-${idx}`;
            return (
              <article key={fb.scenario} className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <h4 className="text-sm sm:text-base font-semibold text-foreground leading-snug">
                    {fb.scenario}
                  </h4>

                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                    <StatusIndicator status={fb.status} />
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={traceId}
                      onClick={() => toggleBoundary(idx)}
                      className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-md border border-border bg-background/60 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>{isExpanded ? "Hide runtime trace" : "Runtime trace"}</span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 transition-transform",
                          isExpanded && "rotate-180",
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>

                <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Expected Safe Behavior
                    </dt>
                    <dd className="text-sm text-foreground/90 leading-relaxed">
                      {fb.expectedBehavior}
                    </dd>
                  </div>

                  <div className="space-y-1">
                    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      User-Facing Display
                    </dt>
                    <dd className="rounded-md border border-border bg-background/70 px-3 py-2 text-sm text-foreground leading-relaxed">
                      {fb.userFacingBehavior}
                    </dd>
                  </div>

                  <div className="space-y-1 md:col-span-2 lg:col-span-1">
                    <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Security Impact
                    </dt>
                    <dd className="text-sm text-muted-foreground leading-relaxed">
                      {fb.securityImpact}
                    </dd>
                  </div>
                </dl>

                {isExpanded && (
                  <div
                    id={traceId}
                    className="rounded-md border border-border/70 bg-background/50 px-3.5 py-2.5 space-y-1"
                  >
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Observed Runtime Enforcement
                    </p>
                    <p className="text-sm text-foreground leading-relaxed">{fb.actualBehavior}</p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
