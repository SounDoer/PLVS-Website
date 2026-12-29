import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { Marked } from "marked";
import { JSDOM } from "jsdom";

import { pageNavigation } from "./site-components.mjs";
import { externalLinks } from "./external-links.mjs";

/**
 * Renders the Markdown user guide in `docs/user/` into the website's docs page. The Markdown is the
 * source; `website/docs/template.html` only supplies the page around it. Chapter order comes from
 * the numbered list under "## Chapters" in `docs/user/README.md`.
 *
 */

const TEMPLATE = join("website", "docs", "template.html");
const TROUBLESHOOTING_PATH = "/docs/troubleshooting/";

const escapeHtml = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const slugify = (text) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** @returns {{ slug: string, file: string, title: string }[]} */
export function readChapters(guideDirectory) {
  const index = readFileSync(join(guideDirectory, "README.md"), "utf8");
  const section = index.split(/^## Chapters$/m)[1]?.split(/^## /m)[0] ?? "";
  const chapters = [...section.matchAll(/^\d+\. \[([^\]]+)\]\(([^)]+\.md)\)$/gm)].map(
    ([, title, file]) => ({
      slug: basename(file, ".md"),
      file,
      title,
    }),
  );
  const files = readdirSync(guideDirectory).filter(
    (name) => name.endsWith(".md") && !["README.md", "cli.md"].includes(name),
  );
  if (chapters.length !== files.length || files.some((file) =>
    chapters.filter((chapter) => chapter.file === file).length !== 1)) {
    throw new Error("The guide index must list every chapter exactly once");
  }
  return chapters;
}

/**
 * A chapter's `# Title` becomes the section heading and every heading below it moves down one
 * level. Heading ids carry the chapter slug, because chapters share headings such as "Limits".
 */
function renderSection(markdown, slug, standalone) {
  const headings = new Map();
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        if (standalone && depth === 1) return "";
        const text = this.parser.parseInline(tokens);
        if (depth === 1) return `<h2>${text}</h2>\n`;
        const level = Math.min(depth + (standalone ? 0 : 1), 6);
        const fragment = slugify(text);
        const id = `${slug}-${fragment}`;
        headings.set(fragment, id);
        return `<h${level} id="${id}">${text}</h${level}>\n`;
      },
    },
  });
  const body = JSDOM.fragment("").ownerDocument.createElement("section");
  body.className = "docs-section";
  body.id = slug;
  body.innerHTML = "\n" + marked.parse(markdown);
  // Existing targets, including explicit HTML anchors, take precedence.
  headings.delete(slug);
  for (const element of body.querySelectorAll("[id]")) headings.delete(element.id);
  return { body, headings };
}

function resolveHref(href, sections, productSha, slug) {
  // Match the browser's decoded target, keeping explicit links byte-for-byte.
  const target = (name, fragment) =>
    sections.get(name)?.headings.get(decodeURIComponent(fragment)) ?? fragment;
  if (href.startsWith("#")) return "#" + target(slug, href.slice(1));
  const match = /^([^/:#]+)\.md(?:#(.+))?$/.exec(href);
  if (!match) return href;
  const [, name, fragment] = match;
  if (sections.has(name)) {
    const anchor = fragment ? "#" + target(name, fragment) : "";
    if (name === "troubleshooting") return TROUBLESHOOTING_PATH + anchor;
    const base = slug === "troubleshooting" ? "/docs/" : "";
    return base + (anchor || `#${name}`);
  }
  return `https://github.com/SounDoer/PLVS/blob/${productSha}/docs/user/${name}.md${fragment ? `#${fragment}` : ""}`;
}

function linkedSection(sections, slug, productSha) {
  const { body } = sections.get(slug);
  for (const link of body.querySelectorAll("a[href]")) {
    link.setAttribute("href", resolveHref(link.getAttribute("href"), sections, productSha, slug));
  }
  return externalLinks(body.outerHTML);
}

export function buildDocsPage({ root, guideDirectory, productSha, troubleshooting = false }) {
  const chapters = readChapters(guideDirectory);
  const slugs = chapters.map((chapter) => chapter.slug);
  if (troubleshooting && !slugs.includes("troubleshooting")) return null;
  const sidebar = chapters
    .map(({ slug, title }) => {
      if (slug === "troubleshooting") {
        const active = troubleshooting ? ' class="active" aria-current="page"' : "";
        return `<a href="${TROUBLESHOOTING_PATH}"${active}>${escapeHtml(title)}</a>`;
      }
      return `<a href="${troubleshooting ? "/docs/" : ""}#${slug}">${escapeHtml(title)}</a>`;
    })
    .join("\n        ");
  // Resolve forward references against the destination, including the separate help page.
  const sections = new Map(chapters.map(({ slug, file }) => [
    slug, renderSection(readFileSync(join(guideDirectory, file), "utf8"), slug, slug === "troubleshooting"),
  ]));
  const content = chapters
    .filter(({ slug }) => (slug === "troubleshooting") === troubleshooting)
    .map(({ slug }) => linkedSection(sections, slug, productSha))
    .join("\n");
  const template = readFileSync(join(root, TEMPLATE), "utf8");
  return (troubleshooting
    ? template
        .replace("<title>PLVS Docs</title>", "<title>PLVS Troubleshooting</title>")
        .replace(
          "How to use PLVS: signal sources, meter panels, workspace, and settings.",
          "Fix common PLVS audio capture and measurement issues.",
        )
        .replace("<h1>Docs</h1>", "<h1>Troubleshooting</h1>")
        .replace(
          "Get started with PLVS and explore its sources, meters, and workspace.",
          "Find steps for the message shown in Status.",
        )
    : template)
    .replace("<!-- SITE_NAVIGATION -->", pageNavigation("docs"))
    .replace("<!-- USER_DOCS_SIDEBAR -->", sidebar)
    .replace("<!-- USER_DOCS_CONTENT -->", content);
}
