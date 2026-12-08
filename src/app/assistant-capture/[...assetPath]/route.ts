import { readFile } from "node:fs/promises";
import path from "node:path";

const TRAINING_PAGES_DIR = path.resolve(
  process.cwd(),
  "public",
  "captured",
  "training",
  "pages"
);
const ASSISTANT_LOADER = '<script defer src="/assistant-capture-loader.js"></script>';

type RouteContext = {
  params: Promise<{ assetPath: string[] }>;
};

export async function GET(_request: Request, { params }: RouteContext) {
  const { assetPath } = await params;
  if (
    !assetPath.length ||
    assetPath.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment.includes("/") ||
        segment.includes("\\") ||
        /[\u0000-\u001f\u007f]/.test(segment)
    )
  ) {
    return new Response("Not found", { status: 404 });
  }

  const filePath = path.resolve(TRAINING_PAGES_DIR, ...assetPath) + ".html";
  if (!filePath.startsWith(`${TRAINING_PAGES_DIR}${path.sep}`)) {
    return new Response("Not found", { status: 404 });
  }

  let html: string;
  try {
    html = await readFile(filePath, "utf8");
  } catch {
    return new Response("Not found", { status: 404 });
  }

  const instrumented = /<\/body\s*>/i.test(html)
    ? html.replace(/<\/body\s*>/i, `${ASSISTANT_LOADER}</body>`)
    : `${html}${ASSISTANT_LOADER}`;

  return new Response(instrumented, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
