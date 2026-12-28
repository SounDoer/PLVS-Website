import { JSDOM } from "jsdom";

// Imported Markdown and policy content can contain both local and off-site links.
const site = new URL("https://plvs.soundoer.com/");

export function isExternalLink(href) {
  const url = new URL(href, site);
  return ["http:", "https:"].includes(url.protocol) && url.origin !== site.origin;
}

export function externalLinks(html) {
  if (!/<a\s/i.test(html)) return html;
  const container = JSDOM.fragment("").ownerDocument.createElement("div");
  container.innerHTML = html;
  for (const link of container.querySelectorAll("a[href]")) {
    if (!isExternalLink(link.getAttribute("href"))) continue;
    link.target = "_blank";
    link.relList.remove("opener");
    link.relList.add("noopener");
  }
  return container.innerHTML;
}
