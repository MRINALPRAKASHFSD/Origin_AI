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

