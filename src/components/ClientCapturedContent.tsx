"use client";

import { useLayoutEffect, useRef } from "react";
import { capturedHtml } from "@/lib/captured-html";

// The capture is in the first render so the page is not blank for a second
// while an effect copies it in. suppressHydrationWarning covers the browser
// expanding declarative shadow roots before React hydrates. On a client
// navigation, innerHTML does not create those roots; fill an empty node so
// ShadowRootHydrator can attach them. useLayoutEffect keeps the fallback fill
// before paint to avoid a FOUC flash.
export default function ClientCapturedContent({
  html,
  className,
}: {
  html: string;
  className: string;
}) {
  const clean = capturedHtml(html);
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = ref.current;
    if (node && node.childElementCount === 0) node.innerHTML = clean;
  }, [clean]);

  return (
    <div
      ref={ref}
      className={className}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}
