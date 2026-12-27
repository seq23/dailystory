// Build-time prerender entry (see vite-plugins/prerenderPlugin.ts). Bundled as an
// SSR module and run under jsdom by scripts/prerender-run.mjs: each public page is
// mounted with the real component, its own SEO effects run (title, description,
// JSON-LD), and the resulting HTML is written to dist/<path>/index.html.
// Logged-in and app routes are deliberately absent.
import "@/i18n/config";
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HomeIntro } from "@/components/HomeIntro";
import { WelcomeHero } from "@/components/WelcomeHero";
import { ReadingCollectionsLinks } from "@/components/ReadingCollectionsLinks";
import { landingPages } from "@/data/landingPages";
import LandingPage from "@/pages/LandingPage";
import Pricing from "@/pages/Pricing";
import Privacy from "@/pages/Privacy";
import Terms from "@/pages/Terms";
import CCPA from "@/pages/CCPA";
import Accessibility from "@/pages/Accessibility";
import GDPR from "@/pages/GDPR";
import FERPA from "@/pages/FERPA";
import DataTransfers from "@/pages/DataTransfers";
import Subprocessors from "@/pages/Subprocessors";
import About from "@/pages/About";
import GroupRead from "@/pages/GroupRead";
import SampleClass from "@/pages/SampleClass";
import { BookCompanion, BookCompanionIndex, COMPANION_BOOKS } from "@/pages/BookCompanion";
import { SiteFooterNav } from "@/components/SiteFooterNav";
export { pageGraph, ORGANIZATION, WEBSITE, OG_IMAGE_URL } from "@/seo/schema";

const HOME_TITLE = "Time-2-Read - Interactive Reading Adventures for Kids";

export const prerenderRoutes: { path: string; element: ReactElement }[] = [
  // The homepage app (AuthWrapper) needs a live session; its static twin is the
  // welcome screen a signed-out visitor gets, then what Index renders beneath it.
  // The welcome screen is here so its largest photo paints with the page, not after
  // the app script (Lighthouse LCP). HomeIntro keeps the page's one h1.
  { path: "/", element: (
    <div className="homepage prerender-home">
      <div className="min-h-[100dvh]">
        <div className="min-h-[100dvh]">
          <WelcomeHero pageHeading={false} onGetStarted={() => {}} onSignIn={() => {}} />
        </div>
      </div>
      <HomeIntro /><ReadingCollectionsLinks /><SiteFooterNav />
    </div>
  ) },
  { path: "/pricing", element: <Pricing /> },
  { path: "/privacy", element: <Privacy /> },
  { path: "/terms", element: <Terms /> },
  { path: "/ccpa", element: <CCPA /> },
  { path: "/accessibility", element: <Accessibility /> },
  { path: "/gdpr", element: <GDPR /> },
  { path: "/ferpa", element: <FERPA /> },
  { path: "/data-transfers", element: <DataTransfers /> },
  { path: "/subprocessors", element: <Subprocessors /> },
  { path: "/about", element: <About /> },
  { path: "/schools/read", element: <GroupRead /> },
  { path: "/schools/sample", element: <SampleClass /> },
  { path: "/amazon", element: <BookCompanionIndex /> },
  ...COMPANION_BOOKS.map((b) => ({ path: `/amazon/${b.slug}`, element: <BookCompanion slug={b.slug} /> })),
  ...landingPages.map((p) => ({ path: `/${p.slug}`, element: <LandingPage slug={p.slug} /> })),
];

/** Mount one route into document #root (jsdom), let effects run, return the markup. */
export interface RenderedRoute {
  html: string;
  title: string;
  description: string;
  /** JSON-LD the page's own effects added to <head> (shell JSON-LD excluded). */
  jsonLd: string[];
}

export async function renderRoute(path: string): Promise<RenderedRoute> {
  const route = prerenderRoutes.find((r) => r.path === path);
  if (!route) throw new Error(`PRERENDER_UNKNOWN_ROUTE ${path}`);
  if (path === "/") document.title = HOME_TITLE;
  const container = document.getElementById("root");
  if (!container) throw new Error("PRERENDER_NO_ROOT");
  const root = createRoot(container);
  flushSync(() => {
    root.render(
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>{route.element}</MemoryRouter>
      </TooltipProvider>,
    );
  });
  await new Promise((r) => setTimeout(r, 30));
  const html = container.innerHTML;
  const title = document.title;
  const description = document.head.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
  const jsonLd = [...document.head.querySelectorAll('script[type="application/ld+json"][id]')].map((s) => s.textContent ?? "");
  root.unmount(); // effect cleanups restore the shell head for the next route
  return { html, title, description, jsonLd };
}
