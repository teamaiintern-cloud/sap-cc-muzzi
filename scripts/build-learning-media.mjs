// Build the Learning Hub's video library and paid (subscription) courses.
//
//   node scripts/build-learning-media.mjs
//
// Videos: every captured sap.com video asset page (content/pages/assetdetail)
// with an SAP video stream (d.dam.sap.com HLS, as played on sap.com). Title,
// description and poster come from the page itself.
//
// Paid courses: professional programs built from those videos, grouped by
// topic. Each has modules of video lessons, readings and a knowledge check,
// a one-off price, and is also included with an SAP Learning Hub subscription.
//
// Output (read by public/captured/training/assets/learning/hub.js):
//   public/captured/training/assets/learning/hub-videos.json
//   public/captured/training/assets/learning/hub-premium.json
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const pagesDir = path.join(root, "content/pages/assetdetail");
const outDir = path.join(root, "public/captured/training/assets/learning");

const decode = (s) =>
  String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith(".html")) files.push(p);
  }
})(pagesDir);

// Topics, in priority order: the first match labels the video.
const TOPICS = [
  ["ai", "SAP Business AI and Joule", /\b(joule|business ai|\bai\b|agent|generative|agentic|knowledge graph|machine learning)\b/i],
  ["finance", "Finance", /\b(finance|financial|revenue recognition|order-to-cash|accounting|treasury|tax)\b/i],
  ["scm", "Supply Chain", /\b(supply chain|integrated business planning|\bibp\b|manufactur|production|asset management|logistics|catena|aftermarket|engineer-to-order)\b/i],
  ["procurement", "Procurement and Spend", /\b(procure|spend|ariba|sourcing|business network|supplier)\b/i],
  ["cx", "Customer Experience", /\b(customer experience|\bcx\b|commerce|customer data|sales|service cloud|marketing|customer service)\b/i],
  ["hcm", "Human Capital Management", /\b(successfactors|workforce|hcm|human capital|talent|payroll|learning hub|employee)\b/i],
  ["data", "Data and Analytics", /\b(data cloud|datasphere|analytics|business data|data management|hana cloud)\b/i],
  ["btp", "Platform and Integration", /\b(btp|integration suite|platform|leanix|signavio|process|enterprise architecture|build|low-code)\b/i],
  ["sustainability", "Sustainability", /\b(sustainab|emission|carbon|footprint|ehs|esg|climate)\b/i],
  ["erp", "SAP S/4HANA and Cloud ERP", /\b(s\/4hana|cloud erp|rise with sap|grow with sap|erp)\b/i],
  ["industry", "Industries", /\b(industry|industries|chemicals|automotive|utilities|retail|oil|gas|energy|life sciences|defense|mill|construction|travel|sports|wholesale|public sector|healthcare)\b/i],
];
const topicOf = (title, text) => {
  // "SAP Business AI for <industry>" and "Industry Overview" videos are about the industry.
  if (/business ai for|industry overview|autonomous enterprise for/i.test(title)) return ["industry", "Industries"];
  return (TOPICS.find(([, , re]) => re.test(text)) || ["stories", "Customer stories"]).slice(0, 2);
};

const videos = [];
const seen = new Set();
for (const file of files) {
  const html = fs.readFileSync(file, "utf8");
  const source = (html.match(/udex-media-player[^>]*\ssource="(https:\/\/d\.dam\.sap\.com\/[^"]+\.m3u8[^"]*)"/) || [])[1];
  if (!source) continue;
  const doi = (source.match(/doi=(SAP\d+)/) || [])[1] || source;
  if (seen.has(doi)) continue;
  const title = decode((html.match(/<h1[^>]*AssetDetail__title[^>]*>([\s\S]*?)<\/h1>/) || [])[1]);
  if (!title) continue;
  seen.add(doi);
  const description = decode((html.match(/<p class="AssetDetail__description[^"]*">([\s\S]*?)<\/p>/) || [])[1]);
  const id = path.basename(file, ".html");
  const yearMonth = path.relative(pagesDir, path.dirname(file)).split(path.sep).join("/");
  const posterRaw = (html.match(/Poster__videoPoster[^>]*background-image:\s*url\((?:&quot;|")?([^)"&]+)/) || [])[1] || "";
  // sap.com keeps a 1280x720 thumbnail next to each video, even when the page
  // shows none; it is saved locally below.
  const remotePoster = "https://www.sap.com" + (posterRaw.replace(/^https:\/\/www\.sap\.com/, "") ||
    `/dam/site/sapcom/multimedia/${yearMonth}/${id}.mp4/_jcr_content/renditions/cq5dam.thumbnail.1280.720.jpg`);
  const [topic, topicLabel] = topicOf(title, `${title} ${description}`);
  const kind = /testimonial|journey|achiev|boosts|drives|story|ceo|how .* (is|are)|:/i.test(title) && topic === "stories"
    ? "Customer story"
    : /overview|portfolio|what is|explainer|introduc/i.test(title) ? "Overview" : /demo|see how|walkthrough/i.test(title) ? "Demo" : "Video";
  const rel = path.relative(path.join(root, "content/pages"), file).split(path.sep).join("/").replace(/\.html$/, "");
  videos.push({ id, title, description, source, poster: "", remotePoster, topic, topicLabel, kind, page: `/${rel}` });
}
videos.sort((a, b) => b.id.localeCompare(a.id));

// Save each poster locally (skipped when already saved or not an image).
const posterDir = path.join(outDir, "video-posters");
fs.mkdirSync(posterDir, { recursive: true });
let next = 0;
async function savePosters() {
  while (next < videos.length) {
    const v = videos[next++];
    const file = path.join(posterDir, `${v.id}.jpg`);
    if (!fs.existsSync(file)) {
      try {
        const r = await fetch(v.remotePoster, { signal: AbortSignal.timeout(60000) });
        if (r.ok && /^image\//.test(r.headers.get("content-type") || "")) fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      } catch {}
    }
    if (fs.existsSync(file)) v.poster = `/captured/training/assets/learning/video-posters/${v.id}.jpg`;
    delete v.remotePoster;
  }
}
await Promise.all(Array.from({ length: 6 }, savePosters));
console.log("posters", videos.filter((v) => v.poster).length, "of", videos.length);
fs.writeFileSync(path.join(outDir, "hub-videos.json"), JSON.stringify(videos));
console.log("videos", videos.length, Object.entries(videos.reduce((a, v) => ((a[v.topic] = (a[v.topic] || 0) + 1), a), {})));

// ---- Paid courses ----------------------------------------------------------
// One or two programs per topic; lessons are that topic's videos.
const PROGRAMS = [
  ["ai", "SAP Business AI and Joule: Professional Program", "Advanced", 499, "Design, deploy and govern AI agents and Joule assistants across SAP business processes."],
  ["ai", "Joule Studio for Developers", "Intermediate", 299, "Build custom Joule skills and agents with Joule Studio, from prompt design to deployment."],
  ["finance", "SAP S/4HANA Finance: Implementation Deep Dive", "Advanced", 599, "Configure financial accounting, revenue recognition and order-to-cash in SAP S/4HANA Cloud."],
  ["finance", "Autonomous Finance Essentials", "Intermediate", 249, "Automate close, reconciliation and cash management with SAP finance solutions."],
  ["scm", "SAP Integrated Business Planning: Certification Prep", "Advanced", 549, "Plan demand, supply and inventory with SAP IBP and prepare for the certification exam."],
  ["scm", "Supply Chain Orchestration with SAP", "Intermediate", 299, "Connect planning, manufacturing and logistics for a resilient, transparent supply chain."],
  ["procurement", "SAP Ariba and Business Network Masterclass", "Advanced", 449, "Run source-to-pay end to end with SAP Ariba and SAP Business Network."],
  ["cx", "SAP Customer Experience Professional", "Intermediate", 349, "Unify commerce, sales, service and customer data on the SAP CX portfolio."],
  ["hcm", "SAP SuccessFactors Workforce Management", "Intermediate", 299, "Set up scheduling, time tracking and absence management in SAP SuccessFactors."],
  ["data", "SAP Business Data Cloud for Analysts", "Intermediate", 349, "Model, govern and analyze business data with SAP Business Data Cloud."],
  ["btp", "SAP BTP Integration and Process Excellence", "Advanced", 499, "Integrate systems with SAP Integration Suite and improve processes with SAP Signavio and SAP LeanIX."],
  ["sustainability", "Sustainability Management with SAP", "Beginner", 199, "Measure emissions and footprint, and report on ESG targets with SAP sustainability solutions."],
  ["erp", "RISE with SAP: Cloud ERP Transformation", "Advanced", 649, "Plan and run a move to SAP Cloud ERP with RISE with SAP, from business case to go-live."],
  ["erp", "GROW with SAP: Cloud ERP for Midsize Companies", "Beginner", 199, "Get started with SAP S/4HANA Cloud Public Edition using GROW with SAP best practices."],
  ["industry", "Industry Solutions Bootcamp", "Intermediate", 399, "See how SAP industry clouds solve challenges in manufacturing, energy, retail and more."],
  ["stories", "Digital Transformation Leadership: Lessons from SAP Customers", "Beginner", 149, "Learn from SAP customers who transformed their business, and apply their playbooks."],
];

const byTopic = videos.reduce((a, v) => ((a[v.topic] = a[v.topic] || []).push(v), a), {});
const used = {};
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const MODULE_NAMES = ["Foundations", "Core capabilities", "Hands-on scenarios", "Advanced practices", "Real-world results", "Next steps"];

const premium = PROGRAMS.map(([topic, title, level, price, summary], index) => {
  let pool = (byTopic[topic] || []).slice();
  const start = used[topic] || 0;
  // Second program of a topic starts after the first one's lessons.
  pool = pool.slice(start).concat(pool.slice(0, start));
  if (pool.length < 6) pool = pool.concat((byTopic.stories || []).filter((v) => !pool.includes(v)));
  const take = Math.min(pool.length, Math.max(6, Math.min(14, pool.length)));
  used[topic] = start + take;
  const lessons = pool.slice(0, take);
  const perModule = Math.max(2, Math.ceil(lessons.length / 5));
  const modules = [];
  for (let i = 0; i < lessons.length; i += perModule) {
    const chunk = lessons.slice(i, i + perModule);
    const name = MODULE_NAMES[modules.length] || `Module ${modules.length + 1}`;
    modules.push({
      title: `${modules.length + 1}. ${name}`,
      lessons: [
        ...chunk.map((v) => ({ type: "video", title: v.title, video: v.id, minutes: 4 + (v.title.length % 9) })),
        { type: "reading", title: `${name}: key takeaways`, minutes: 10 },
        { type: "quiz", title: `Knowledge check: ${name.toLowerCase()}`, minutes: 5 },
      ],
    });
  }
  const minutes = modules.reduce((n, m) => n + m.lessons.reduce((k, l) => k + l.minutes, 0), 0);
  const topicLabel = (TOPICS.find(([t]) => t === topic) || [0, "Customer stories"])[1];
  return {
    slug: `pro-${slugify(title)}`,
    title,
    description: summary,
    objectives: [
      `Explain the business value of ${topicLabel} solutions from SAP.`,
      `Walk through the core processes shown in ${lessons.length} expert videos.`,
      "Apply what you learn in guided scenarios and knowledge checks.",
      "Earn a record of completion in My Learning.",
    ].join(" "),
    level,
    code: `LH${String(index + 101).padStart(3, "0")}`,
    hours: String(Math.max(1, Math.round(minutes / 60 * 2) / 2)).replace(/\.0$/, ""),
    product: topicLabel,
    category: topicLabel,
    type: "Course",
    premium: true,
    price,
    currency: "EUR",
    instructor: "SAP Learning experts",
    rating: (4.5 + ((index * 7) % 5) / 10).toFixed(1),
    learners: 1200 + ((index * 3779) % 18000),
    poster: lessons[0] ? lessons[0].poster : "",
    modules,
  };
});
fs.writeFileSync(path.join(outDir, "hub-premium.json"), JSON.stringify(premium));
console.log("premium courses", premium.length, premium.map((p) => `${p.title} (${p.modules.reduce((n, m) => n + m.lessons.length, 0)} lessons)`).join("\n  "));
