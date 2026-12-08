import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Streaming metadata wraps Next.MetadataOutlet in a Suspense boundary on the
  // client while the document HTML is the resolved outlet. That mismatch is
  // the hydration error on captured pages such as education-consulting.
  htmlLimitedBots: /.*/,
  // Page bodies are read from disk at runtime (src/data/pages.ts), so make
  // sure server output includes them.
  outputFileTracingIncludes: {
    "/*": ["./content/pages/**/*.html"],
  },
  // This is the MENA site: /products shows the captured sap.com/mena products
  // page (sub-nav, portfolio categories) rather than the global US capture.
  // Same redirects as sap.com for these short addresses.
  // Captured pages link 20-40 stylesheets each. Public files default to
  // `max-age=0`, so every page view re-asked the server about all of them
  // before the page could show. Files named by their content hash never
  // change in place, so the browser may keep them; other files keep the
  // default and still pick up edits immediately.
  async headers() {
    const immutable = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
    return [
      { source: "/captured/styles/:file([0-9a-f]{16}\\.css)", headers: immutable },
      { source: "/captured/styles/live/:file(.+\\.[0-9a-f]{16,}\\.css)", headers: immutable },
      { source: "/captured/styles/live/:file(doc-[0-9a-f]{8}\\.css)", headers: immutable },
      { source: "/captured/training/assets/learning/:file(_next_static_.+)", headers: immutable },
    ];
  },
  async redirects() {
    return [
      { source: "/contact", destination: "/registration/contact", permanent: false },
      // sap.com/support opens the Services and Support capture.
      { source: "/support", destination: "/services-support", permanent: false },
      // About menu uses the jobs.sap.com and news.sap.com/mena addresses.
      { source: "/jobs.sap.com", destination: "/careers", permanent: false },
      { source: "/jobs.sap.com/:path*", destination: "/careers", permanent: false },
      { source: "/news.sap.com/mena", destination: "/news", permanent: false },
      { source: "/news.sap.com/mena/:path*", destination: "/news", permanent: false },
      // Learning header and About pages also link the bare news center.
      { source: "/news.sap.com", destination: "/news", permanent: false },
      { source: "/news.sap.com/:path*", destination: "/news", permanent: false },
      // Other SAP sub-sites linked from captured pages, sent to their local
      // equivalents instead of a 404.
      { source: "/registration/request-demo.rdl", destination: "/registration/request-demo", permanent: false },
      { source: "/about/legal/cookie-statement", destination: "/about/legal/privacy/cookies", permanent: false },
      { source: "/events.sap.com/:path*", destination: "/events", permanent: false },
      { source: "/partneredge.sap.com/:path*", destination: "/partners", permanent: false },
      { source: "/partnercockpit.store.sap.com/:path*", destination: "/store", permanent: false },
      { source: "/solutionhub.store.sap.com/:path*", destination: "/store", permanent: false },      // Old addresses still linked from captured pages; sap.com renamed
      // S/4HANA Cloud Private Edition to SAP Cloud ERP Private.
      {
        source: "/products/erp/s4hana-private-edition/features/:slug(finance|procurement|product-lifecycle|supply-chain|manufacturing|sales|service|assets|managed-cloud-services|cross-functional-features)",
        destination: "/products/erp/cloud-erp-private/features/:slug",
        permanent: false,
      },
      { source: "/products/erp/s4hana-private-edition/pricing", destination: "/products/erp/cloud-erp-private/pricing", permanent: false },
      { source: "/en/index", destination: "/", permanent: false },
      { source: "/corporate/en/legal/terms-of-use", destination: "/about/legal/terms-of-use", permanent: false },
      { source: "/usa/privacy", destination: "/about/legal/privacy", permanent: false },
      // Short training addresses; their own captures are SAP's 404 page.
      { source: "/training", destination: "/training-certification", permanent: false },
      { source: "/certification", destination: "/certifications", permanent: false },
      { source: "/belgie/training-certification/:path*", destination: "/training-certification/:path*", permanent: false },
    ];
  },
  async rewrites() {
    const routes = {
      beforeFiles: [

        // TRAINING-CAPTURE REWRITES (auto-generated)
        // Empty until the training pages are captured again (scripts/capture-training-all.mjs).
        // END TRAINING-CAPTURE REWRITES

        { source: "/products", destination: "/mena/products" },
        // community.sap.com's stylesheets and captures reference media by
        // site-relative paths. Those would otherwise resolve to the clone and
        // 404, so serve them from the live community host like the original.
        { source: "/t5/image/:path*", destination: "https://community.sap.com/t5/image/:path*" },
        { source: "/skins/:path*", destination: "https://community.sap.com/skins/:path*" },
        { source: "/html/:path*", destination: "https://community.sap.com/html/:path*" },
        { source: "/plugins/:path*", destination: "https://community.sap.com/plugins/:path*" },
      ],
      // Media that captured pages reference by site-relative path (SAP's
      // image server and DAM) is served from sap.com, as on the live site.
      // These stay in afterFiles so a local public file still wins, and the
      // catch-all page does not turn a missing asset into an HTML 404.
      afterFiles: [
        { source: "/is/image/:path*", destination: "https://www.sap.com/is/image/:path*" },
        { source: "/dam/:path*", destination: "https://www.sap.com/dam/:path*" },
        { source: "/etc.clientlibs/:path*", destination: "https://www.sap.com/etc.clientlibs/:path*" },
        { source: "/content/dam/:path*", destination: "https://www.sap.com/content/dam/:path*" },
        // Documents (PDFs) the captured pages link to: about 2,000 of them, so
        // they are served through this server from SAP's document hosts rather
        // than copied into the repo. The address the visitor sees stays local.
        { source: "/docs/download/:path*", destination: "https://www.sap.com/docs/download/:path*" },
        { source: "/dmc/:path*", destination: "https://www.sap.com/dmc/:path*" },
        { source: "/index.html/content/dam/:path*", destination: "https://www.sap.com/content/dam/:path*" },
        { source: "/agreements/:path(.*\\.pdf)", destination: "https://assets.cdn.sap.com/agreements/:path" },
        { source: "/doc/:path(.*\\.pdf)", destination: "https://help.sap.com/doc/:path" },
        { source: "/a/:path(.*\\.pdf)", destination: "https://d.dam.sap.com/a/:path" },
        { source: "/help.sap.com/:path(.*\\.pdf)", destination: "https://help.sap.com/:path" },
        { source: "/d.dam.sap.com/:path(.*\\.pdf)", destination: "https://d.dam.sap.com/:path" },
        { source: "/support.sap.com/:path(.*\\.pdf)", destination: "https://support.sap.com/:path" },
        { source: "/assets.cdn.sap.com/:path(.*\\.pdf)", destination: "https://assets.cdn.sap.com/:path" },
        { source: "/learninghub.sap.com/:path(.*\\.pdf)", destination: "https://learninghub.sap.com/:path" },
        { source: "/developer.concur.com/:path(.*\\.pdf)", destination: "https://developer.concur.com/:path" },
        { source: "/caldocs.cfapps.eu01.hana.ondemand.com/:path(.*\\.pdf)", destination: "https://caldocs.cfapps.eu01.hana.ondemand.com/:path" },
        { source: "/caldocs.hana.ondemand.com/:path(.*\\.pdf)", destination: "https://caldocs.hana.ondemand.com/:path" },
      ],
      fallback: [],
    };

    // Training captures are full static documents and would bypass the React
    // root layout. Route them through a small HTML handler that adds the same
    // assistant iframe loader to every captured training page.
    const beforeFiles = routes.beforeFiles.map((rewrite) => {
      const destination = rewrite.destination;
      const match = destination.match(/^\/captured\/training\/pages\/(.+)\.html$/);
      if (!match) return rewrite;
      return {
        ...rewrite,
        destination: `/assistant-capture/${match[1]}`,
      };
    });

    return { ...routes, beforeFiles };
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;




