import { JSDOM } from "jsdom";
import { expect, it } from "vitest";

import { escapeHtml, withSiteBrand } from "./site-components.mjs";

it("keeps the page title intact and shares the same PLVS artwork on nested pages", () => {
  const title = 'PLVS "A & B" <Studio>';
  const html = withSiteBrand(
    `<html><head><title>${escapeHtml(title)}</title></head><body></body></html>`,
  );
  const { document } = new JSDOM(html, { url: "https://plvs.soundoer.com/docs/troubleshooting/" }).window;
  expect(document.querySelector('link[rel="icon"]').href).toBe("https://plvs.soundoer.com/assets/app-icon.svg");
  expect(document.querySelector('link[rel="apple-touch-icon"]').href).toBe("https://plvs.soundoer.com/assets/apple-touch-icon.png");
  expect(document.querySelector('meta[property="og:title"]').content).toBe(title);
  const image = "https://plvs.soundoer.com/assets/landing-hero.png";
  expect(document.querySelector('meta[property="og:image"]').content).toBe(image);
  expect(document.querySelector('meta[name="twitter:image"]').content).toBe(image);
});
