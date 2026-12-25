import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  rootRouteId,
  type RouteComponent,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteHeader } from "@/components/SiteHeader";
import { Route as HomeRoute } from "@/routes/index";
import { routeTree } from "@/routeTree.gen";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));

// Render one component inside a minimal router, so links get real hrefs.
function renderWithRouter(component: RouteComponent) {
  const router = createRouter({
    routeTree: createRootRoute({ component }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
});

describe("Homepage modes", () => {
  it.each([
    ["Text", "Available", "text"],
    ["Image", "Available", "image"],
    ["Video", "Coming soon", "video"],
    ["Document", "Coming soon", "document"],
  ])("shows %s as %s and links to its mode", async (label, status, mode) => {
    renderWithRouter(HomeRoute.options.component as RouteComponent);

    const link = await screen.findByRole("link", { name: new RegExp(`^${label}\\s*${status}$`) });

    expect(link.getAttribute("href")).toBe(`/analyze?mode=${mode}`);
  });
});

describe("Site header", () => {
  it("links to the experimental research page", async () => {
    renderWithRouter(SiteHeader);

    const link = await screen.findByRole("link", { name: /research\s*experimental/i });

    expect(link.getAttribute("href")).toBe("/evaluation");
  });
});
