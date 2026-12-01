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

