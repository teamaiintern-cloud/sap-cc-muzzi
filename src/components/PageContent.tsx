import type { SitePage } from "@/data/pages";
import { capturedHtml } from "@/lib/captured-html";
import DeferredCapturedPage from "@/components/DeferredCapturedPage";

// `slug` adds a per-page class (e.g. "page-mena-products") so CSS that
// reproduces SAP's per-page runtime layout can be scoped to that page.
export default function PageContent({ page, slug }: { page: SitePage; slug?: string }) {
  const body = capturedHtml(page.body);
  const pageClass = slug ? ` page-${slug.replace(/\//g, "-")}` : "";
  const communityClass =
    slug === "community" || slug?.startsWith("community/") || slug?.startsWith("t5/")
      ? " page-community"
      : "";
  const className = `captured-page${communityClass}${pageClass}`;

  if (page.deferred && slug) {
    return <DeferredCapturedPage slug={slug} className={className} />;
  }

  return (
    <div
      className={className}
      // CapturedRuntimeEnhancer swaps sap.com's responsive classes on this
      // markup (e.g. Flyout__square on narrow viewports), and it can run before
      // React hydrates a streamed page segment. That is expected, so the
      // outer container must not report an innerHTML mismatch for it.
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: body }}
    />
  );
}
