import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const pagesDir = path.join(root, "public/captured/training/pages");
const shell = fs.readFileSync(path.join(pagesDir, "learning/browse.html"), "utf8");
const mainStart = shell.indexOf("<main");
const mainEnd = shell.indexOf("</main>") + "</main>".length;
if (mainStart < 0 || mainEnd < 7) throw new Error("learning shell <main> not found");
const head = shell.slice(0, mainStart);
const foot = shell.slice(mainEnd);

const catalog = JSON.parse(
  fs.readFileSync(path.join(root, "public/captured/training/assets/learning/catalog-download.json"), "utf8")
);

function english(row) {
  const text = `${row.Title || ""} ${row.Description || ""}`;
  if (!/[A-Za-z]{4}/.test(row.Title || "")) return false;
  if (/\b(Sie|Ihnen|Kurs|lernen Sie|Nach Abschluss|für die|und die)\b/.test(text)) return false;
  if (/[äöüÄÖÜß]/.test(text)) return false;
  return /\b(the|you|this|with|and|for|your)\b/i.test(text);
}

function slugOf(row) {
  const link = row.Direct_link && (row.Direct_link.hyperlink || row.Direct_link.text || "");
  const match = String(link).match(/learning\.sap\.com\/courses\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : "";
}

const levelName = { BEGINNER: "Beginner", INTERMEDIATE: "Intermediate", ADVANCED: "Advanced" };
const seen = new Set();
const courses = [];
for (const row of catalog) {
  if (row.Learning_type !== "Standalone course" && row.Learning_type !== "Learning Journey") continue;
  const slug = slugOf(row);
  if (!slug || seen.has(slug) || !english(row)) continue;
  seen.add(slug);
  const hours = Number(row.Duration_in_hours);
  courses.push({
    slug,
    title: row.Title,
    description: row.Description || "",
    objectives: row.Learning_objectives || "",
    level: levelName[String(row.Level || "").toUpperCase()] || "Beginner",
    code: row.Learning_object_ID || "",
    hours: Number.isFinite(hours) && hours > 0 ? String(hours).replace(/\.0$/, "") : "",
    product: row.LSC_product || "",
    category: row.LSC_product_category || "",
    type: row.Learning_type === "Learning Journey" ? "Learning Journey" : "Course",
  });
}
courses.sort((a, b) => a.title.localeCompare(b.title));
const outJson = path.join(root, "public/captured/training/assets/learning/hub-courses.json");
fs.writeFileSync(outJson, JSON.stringify(courses));
console.log("courses", courses.length);

const tag = '<script src="/captured/training/assets/learning/hub.js?v=10" defer></script>';
const coursePage = `${head.replace(/<title>[^<]*<\/title>/, "<title>Course | SAP Learning</title>")}
<main id="hub-course" class="hub-course"><p style="padding:48px;font-family:72,Arial,sans-serif">Loading course…</p></main>
${foot.includes("</body>") ? foot.replace("</body>", `${tag}</body>`) : foot + tag}
`;
fs.writeFileSync(path.join(pagesDir, "learning/course-view.html"), coursePage);
console.log("built course-view.html");

function inject(file) {
  let html = fs.readFileSync(file, "utf8");
  if (html.includes("/captured/training/assets/learning/hub.js")) return false;
  if (html.includes("</body>")) html = html.replace("</body>", `${tag}</body>`);
  else html += tag;
  fs.writeFileSync(file, html);
  return true;
}

let injected = 0;
const targets = [
  path.join(pagesDir, "learning/courses.html"),
  path.join(pagesDir, "learning/learninghub-subscriptions.html"),
  path.join(pagesDir, "learning/videos.html"),
  path.join(pagesDir, "learning/my-learning.html"),
];
const certDir = path.join(pagesDir, "learning/certifications");
for (const name of fs.readdirSync(certDir)) {
  if (name.endsWith(".html")) targets.push(path.join(certDir, name));
}
for (const file of targets) {
  if (inject(file)) injected++;
}
console.log("injected", injected, "of", targets.length);

const configPath = path.join(root, "next.config.ts");
let config = fs.readFileSync(configPath, "utf8");
const rewrite = '{ source: "/learning/courses/:slug", destination: "/captured/training/pages/learning/course-view.html" },';
if (!config.includes('"/learning/courses/:slug"')) {
  const needle = '{ source: "/learning/courses", destination: "/captured/training/pages/learning/courses.html" },';
  if (!config.includes(needle)) throw new Error("courses rewrite not found");
  config = config.replace(needle, `${needle}\n        ${rewrite}`);
  fs.writeFileSync(configPath, config);
  console.log("added course rewrite");
} else {
  console.log("course rewrite already present");
}
