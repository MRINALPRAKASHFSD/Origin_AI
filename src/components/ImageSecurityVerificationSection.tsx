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
