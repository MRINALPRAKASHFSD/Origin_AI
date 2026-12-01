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

