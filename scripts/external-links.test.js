import { JSDOM } from "jsdom";
import { test, expect } from "vitest";
import { externalLinks } from "./external-links.mjs";

test("off-site links open separately while author credits and local downloads are preserved", () => {
  const html = externalLinks(`
    <a href="https://github.com/example" rel="author opener">Author</a>
    <a href="//example.org">Source</a>
    <a href="https://plvs.soundoer.com/docs/">Docs</a>
    <a href="/accuracy/readings.json" download>Data</a>
    <a href="#limits">Limits</a>
    <a href="mailto:contact@example.org">Contact</a>`);
  const links = [...JSDOM.fragment(html).querySelectorAll("a")];
  expect(links.map((link) => link.target)).toEqual(["_blank", "_blank", "", "", "", ""]);
  expect(links[0].rel).toBe("author noopener");
  expect(links[1].rel).toBe("noopener");
  expect(links[3].hasAttribute("download")).toBe(true);
});
