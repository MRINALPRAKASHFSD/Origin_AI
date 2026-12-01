import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ImageSecurityVerificationSection } from "@/components/ImageSecurityVerificationSection";
import {
  VERIFIED_IMAGE_FAILURE_BOUNDARIES,
  VERIFIED_IMAGE_SECURITY_CONTROLS,
  type ImageFailureBoundaryScenario,
  type ImageSecurityControl,
} from "@/lib/image-verification-report";

describe("ImageSecurityVerificationSection", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders Security Verification heading, dynamic summary metrics, all 40 controls, and all 14 failure boundaries", () => {
    render(
      <ImageSecurityVerificationSection
        securityControls={VERIFIED_IMAGE_SECURITY_CONTROLS}
        failureBoundaries={VERIFIED_IMAGE_FAILURE_BOUNDARIES}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Security Verification" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/VERIFIED PASS · 54\/54 CHECKS/i)).toBeInTheDocument();

    // Dynamic metrics derived from actual data (40 controls, 7 categories, 14 boundaries)
    const summaryRegion = screen.getByRole("region", {
      name: "Security verification summary metrics",
    });
    expect(within(summaryRegion).getByText("40/40")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("7")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("14")).toBeInTheDocument();
    expect(screen.getByText("Showing 40 of 40 controls")).toBeInTheDocument();

    // Verify first and last control IDs are preserved
    expect(screen.getAllByText("SEC-IMG-01").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("INT-IMG-06").length).toBeGreaterThanOrEqual(1);

    // Verify Negative Testing section heading and all 14 scenario titles
    expect(
      screen.getByRole("heading", { level: 3, name: "Negative Testing & Failure Boundaries" }),
    ).toBeInTheDocument();
    expect(screen.getByText("14/14 SCENARIOS PASS")).toBeInTheDocument();
    for (const fb of VERIFIED_IMAGE_FAILURE_BOUNDARIES) {
      expect(screen.getByText(fb.scenario)).toBeInTheDocument();
    }
  });

  it("derives counts and failure states dynamically instead of hardcoding PASS metrics", () => {
    const sampleControls: ImageSecurityControl[] = [
      { ...VERIFIED_IMAGE_SECURITY_CONTROLS[0]! },
      { ...VERIFIED_IMAGE_SECURITY_CONTROLS[1]!, status: "FAIL" },
      { ...VERIFIED_IMAGE_SECURITY_CONTROLS[5]!, status: "NOT_MEASURED" },
    ];
    const sampleBoundaries: ImageFailureBoundaryScenario[] = [
      { ...VERIFIED_IMAGE_FAILURE_BOUNDARIES[0]! },
      { ...VERIFIED_IMAGE_FAILURE_BOUNDARIES[1]!, status: "FAIL" },
    ];

    render(
      <ImageSecurityVerificationSection
        securityControls={sampleControls}
        failureBoundaries={sampleBoundaries}
      />,
    );

    const summaryRegion = screen.getByRole("region", {
      name: "Security verification summary metrics",
    });
    expect(screen.getByText("VERIFICATION FAILED · 2/5 FAILED")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("1/3")).toBeInTheDocument();
    expect(within(summaryRegion).getAllByText("2")).toHaveLength(2);
    expect(screen.getByText("1/2 SCENARIOS PASS")).toBeInTheDocument();
    expect(screen.getAllByText("FAIL").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("NOT MEASURED").length).toBeGreaterThanOrEqual(1);
  });

  it("filters controls by category with accurate category counts and aria-pressed states", () => {
    render(
      <ImageSecurityVerificationSection
        securityControls={VERIFIED_IMAGE_SECURITY_CONTROLS}
        failureBoundaries={VERIFIED_IMAGE_FAILURE_BOUNDARIES}
      />,
    );

    const allBtn = screen.getByRole("button", { name: /^All\s*40$/i });
    const authBtn = screen.getByRole("button", { name: /^Authorization\s*6$/i });
    const uploadBtn = screen.getByRole("button", { name: /^Upload Security\s*6$/i });

    expect(allBtn).toHaveAttribute("aria-pressed", "true");
    expect(authBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(authBtn);
    expect(authBtn).toHaveAttribute("aria-pressed", "true");
    expect(allBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Showing 6 of 40 controls")).toBeInTheDocument();
    expect(screen.getAllByText("AUT-IMG-01").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("SEC-IMG-01")).not.toBeInTheDocument();

    fireEvent.click(uploadBtn);
    expect(screen.getByText("Showing 6 of 40 controls")).toBeInTheDocument();
    expect(screen.getAllByText("UPL-IMG-01").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(allBtn);
    expect(screen.getByText("Showing 40 of 40 controls")).toBeInTheDocument();
  });

  it("searches across control IDs, requirements, tests, and evidence references with clean recovery", () => {
    render(
      <ImageSecurityVerificationSection
        securityControls={VERIFIED_IMAGE_SECURITY_CONTROLS}
        failureBoundaries={VERIFIED_IMAGE_FAILURE_BOUNDARIES}
      />,
    );

    const searchBox = screen.getByRole("searchbox");

    // Search by ID
    fireEvent.change(searchBox, { target: { value: "STO-IMG-04" } });
    expect(screen.getByText("Showing 1 of 40 controls")).toBeInTheDocument();
    expect(screen.getAllByText("STO-IMG-04").length).toBeGreaterThanOrEqual(1);

    // Search by testPerformed content
    fireEvent.change(searchBox, { target: { value: "401/403/429" } });
    expect(screen.getByText("Showing 1 of 40 controls")).toBeInTheDocument();
    expect(screen.getAllByText("SEC-IMG-05").length).toBeGreaterThanOrEqual(1);

    // Clear via clear button
    fireEvent.click(screen.getByRole("button", { name: "Clear search query" }));
    expect(screen.getByText("Showing 40 of 40 controls")).toBeInTheDocument();

    // Empty state + reset filters
    fireEvent.change(searchBox, { target: { value: "nonexistent-control-xyz" } });
    expect(screen.getByText("Showing 0 of 40 controls")).toBeInTheDocument();
    expect(
      screen.getByText("No security controls match your current filters."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Reset filters" })[0]!);
    expect(screen.getByText("Showing 40 of 40 controls")).toBeInTheDocument();
  });

  it("expands and collapses control verification details and failure boundary runtime traces", () => {
    render(
      <ImageSecurityVerificationSection
        securityControls={VERIFIED_IMAGE_SECURITY_CONTROLS}
        failureBoundaries={VERIFIED_IMAGE_FAILURE_BOUNDARIES}
      />,
    );

    const sec01Toggle = screen.getByRole("button", {
      name: "Expand verification details for SEC-IMG-01",
    });
    expect(sec01Toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText("Inference credentials accessed only within server functions"),
    ).toBeNull();

    fireEvent.click(sec01Toggle);
    expect(
      screen.getByRole("button", { name: "Collapse verification details for SEC-IMG-01" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getAllByText("Inference credentials accessed only within server functions").length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("src/lib/image-gateway.ts").length).toBeGreaterThanOrEqual(1);

    // Expand all / Collapse all controls
    fireEvent.click(screen.getByRole("button", { name: "Expand all details" }));
    expect(screen.getByRole("button", { name: "Collapse all details" })).toBeInTheDocument();

    // Negative boundary trace expansion
    const traceButtons = screen.getAllByRole("button", { name: "Runtime trace" });
    expect(traceButtons.length).toBe(VERIFIED_IMAGE_FAILURE_BOUNDARIES.length);
    fireEvent.click(traceButtons[0]!);
    expect(
      screen.getByText(VERIFIED_IMAGE_FAILURE_BOUNDARIES[0]!.actualBehavior),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show all traces" }));
    expect(screen.getByRole("button", { name: "Hide all traces" })).toBeInTheDocument();
  });
});
