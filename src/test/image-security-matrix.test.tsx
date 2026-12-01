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
