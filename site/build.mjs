import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(siteRoot);
const distRoot = join(repoRoot, "dist");
const read = (...parts) => readFileSync(join(siteRoot, ...parts), "utf8");
const safeScript = (source) => source.replace(/<\/script/gi, "<\\/script");
const inlineScripts = (...files) => `<script>\n${files.map((file) => safeScript(read(...file))).join("\n;\n")}\n</script>`;
const inlineStyle = (...file) => `<style>\n${read(...file).replace(/<\/style/gi, "<\\/style")}\n</style>`;

mkdirSync(distRoot, { recursive: true });

let guide = read("index.html");
guide = guide.replace(
  /<link rel="stylesheet" href="style\.css">/,
  () => inlineStyle("style.css")
);
guide = guide.replace(
  /  <script src="assets\/lucide\.min\.js"><\/script>\r?\n  <script src="registration\.js"><\/script>\r?\n  <script src="dashboard-config\.js"><\/script>\r?\n  <script src="dashboard\.js"><\/script>\r?\n  <script src="guide\.js"><\/script>\r?\n  <script src="read-aloud\.js"><\/script>/,
  () => "  " + inlineScripts(
    ["assets", "lucide-subset.js"],
    ["registration.js"],
    ["dashboard-config.js"],
    ["dashboard.js"],
    ["guide.js"],
    ["read-aloud.js"]
  )
);
writeFileSync(join(distRoot, "i.html"), guide, "utf8");
writeFileSync(join(repoRoot, "i.html"), guide, "utf8");

let survey = read("survey", "index.html");
survey = survey.replace(
  /<link rel="stylesheet" href="style\.css">/,
  () => inlineStyle("survey", "style.css")
);
survey = survey.replace(
  /  <script src="\.\.\/assets\/lucide\.min\.js"><\/script>\r?\n  <script src="registration-options\.js"><\/script>\r?\n  <script src="app\.js"><\/script>/,
  () => "  " + inlineScripts(
    ["assets", "lucide.min.js"],
    ["survey", "registration-options.js"],
    ["survey", "app.js"]
  ).replaceAll("../index.html#", "i.html#")
);
survey = survey.replaceAll("../index.html", "i.html");
writeFileSync(join(distRoot, "survey.html"), survey, "utf8");

let admin = read("admin", "index.html");
admin = admin.replace(
  /<link rel="stylesheet" href="admin\.css">/,
  () => inlineStyle("admin", "admin.css")
);
admin = admin.replace(
  /  <script src="admin\.js"><\/script>/,
  () => "  " + inlineScripts(["admin", "admin.js"])
);
admin = admin.replaceAll('href="../i.html"', 'href="i.html"');
writeFileSync(join(distRoot, "admin.html"), admin, "utf8");

console.log(`Built i.html and dist/i.html (${Buffer.byteLength(guide)} bytes)`);
console.log(`Built dist/survey.html (${Buffer.byteLength(survey)} bytes)`);
console.log(`Built dist/admin.html (${Buffer.byteLength(admin)} bytes)`);
