import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OriginLogo } from "@/components/OriginLogo";
import { BRAND } from "@/lib/brand";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...rest
  }: {
    to: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

describe("Origin AI brand assets and OriginLogo component", () => {
  it("keeps all referenced brand assets, favicons, and web manifest present on disk", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    const requiredFiles = [
      "favicon.ico",
      "site.webmanifest",
      "brand/origin-ai-logo.png",
      "brand/origin-ai-logo-dark.png",
      "brand/origin-ai-logo-light.png",
      "brand/origin-ai-icon.png",
      "brand/apple-touch-icon.png",
      "brand/android-chrome-192x192.png",
      "brand/android-chrome-512x512.png",
      "brand/favicon-16x16.png",
      "brand/favicon-32x32.png",
      "brand/og-image.png",
    ];
    for (const rel of requiredFiles) {
      const target = path.join(publicDir, rel);
      expect(fs.existsSync(target), `Missing brand asset ${rel}`).toBe(true);
      expect(fs.statSync(target).size).toBeGreaterThan(0);
    }

    const manifest = JSON.parse(
      fs.readFileSync(path.join(publicDir, "site.webmanifest"), "utf8"),
    ) as { name: string; icons: Array<{ src: string }> };
    expect(manifest.name).toBe("Origin AI");
    for (const icon of manifest.icons) {
      const iconRel = icon.src.replace(/^\//, "");
      expect(fs.existsSync(path.join(publicDir, iconRel))).toBe(true);
    }
  });

  it("renders dark lockup with homepage link and explicit intrinsic dimensions", () => {
    render(<OriginLogo variant="lockup" size="sm" eager />);
    const link = screen.getByRole("link", { name: `${BRAND.displayName} home` });
    expect(link).toHaveAttribute("href", "/");
    const img = screen.getByRole("img", { name: BRAND.displayName });
    expect(img).toHaveAttribute("src", BRAND.assets.logoDark);
    expect(img).toHaveAttribute("width", "119");
    expect(img).toHaveAttribute("height", "26");
  });

  it("supports light lockup and non-linked compact icon variants", () => {
    const { rerender } = render(<OriginLogo variant="lockup" size="lg" tone="light" to={false} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("img")).toHaveAttribute("src", BRAND.assets.logoLight);

    rerender(<OriginLogo variant="icon" size="xs" to={false} />);
    const iconImg = screen.getByRole("img");
    expect(iconImg).toHaveAttribute("src", BRAND.assets.icon);
    expect(iconImg).toHaveAttribute("width", "18");
    expect(iconImg).toHaveAttribute("height", "18");
  });
});
