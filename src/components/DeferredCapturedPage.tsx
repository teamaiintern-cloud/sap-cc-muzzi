"use client";

import { useEffect, useState } from "react";

export default function DeferredCapturedPage({ slug, className }: { slug: string; className: string }) {
  const [html, setHtml] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/captured-body?slug=${encodeURIComponent(slug)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.text();
      })
      .then(setHtml)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setFailed(true);
      });
    return () => controller.abort();
  }, [slug]);

  if (failed) {
    return <p className={className}>This page could not be loaded.</p>;
  }
  if (!html) {
    return <p className={className}>Loading page…</p>;
  }
  return <div className={className} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
