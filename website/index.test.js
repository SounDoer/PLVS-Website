import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { JSDOM } from "jsdom";
import { describe, expect, test } from "vitest";
import { pinHomepageRelease } from "../scripts/build-website.mjs";

/**
 * Behaviour of the website homepage. Marketing copy is deliberately not asserted: it is reviewed
 * at release, and facts it shares with the code (macOS version, package names) are checked across
 * all public documents in scripts/documentationStructure.test.js. Focused assertions below protect
 * the homepage's structural contracts.
 */

const currentDir = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(currentDir, "index.html"), "utf8");

describe("website homepage navigation", () => {
  test("uses the packaged PLVS app icon in the navigation", () => {
    expect(html).toContain('src="assets/app-icon.svg"');
  });

  test("links to the docs subpage from the nav", () => {
    expect(html).toContain('href="docs/"');
  });

  test("places Accuracy immediately before Licenses in the footer only", () => {
    const { document } = new JSDOM(html).window;
    const links = document.querySelectorAll('a[href="accuracy/"]');
    expect(links).toHaveLength(1);
    expect(links[0].closest("footer")).not.toBeNull();
    expect(links[0].nextElementSibling.textContent.trim()).toBe("Licenses");
  });
});

describe("website homepage assets", () => {
  test("every referenced local asset exists", () => {
    const assets = [...html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map(([, path]) => path);
    expect(assets.length).toBeGreaterThan(0);
    expect(assets.filter((path) => !existsSync(join(currentDir, path)))).toEqual([]);
  });
});

describe("website homepage downloads", () => {
  test("download links fall back to GitHub Releases instead of inert anchors", () => {
    expect(html).not.toContain("|| '#'");
    expect(html).toContain("https://github.com/SounDoer/PLVS/releases");
  });

  test("pins downloads to the exported product release without querying latest", () => {
    const releaseAssets = {
      windowsInstaller: "windows.exe",
      windowsPortable: "windows.zip",
      macosDmg: "mac.dmg",
      linuxDeb: "linux.deb",
    };
    const result = pinHomepageRelease(html, { productVersion: "0.26.0", releaseAssets });
    expect(result).toContain('"tag":"v0.26.0"');
    for (const file of Object.values(releaseAssets)) {
      expect(result).toContain(`/releases/download/v0.26.0/${file}`);
    }
    expect(result).not.toContain("/releases/latest");
    expect(() => pinHomepageRelease(html, {
      productVersion: "0.26.0",
      releaseAssets: { ...releaseAssets, linuxDeb: "../other.deb" },
    })).toThrow(/release asset/);
  });
});

describe("website homepage responsive layout", () => {
  test("mobile breakpoint stacks dense sections", () => {
    expect(html).toContain("@media (max-width: 920px)");
    expect(html).toContain("@media (max-width: 620px)");
    expect(html).toMatch(/\.platform-grid,[\s\S]*grid-template-columns:\s*1fr/s);
    expect(html).toMatch(/\.hero-actions\s*\{[\s\S]*grid-template-columns:\s*1fr/s);
  });
});

describe("website homepage subscribe form", () => {
  test("posts to the newsletter service with a honeypot field", () => {
    expect(html).toContain('id="subscribe-form"');
    expect(html).toContain("https://list.plvs.soundoer.com/subscribe");
    expect(html).toContain('name="email"');
    expect(html).toContain('name="website"');
    expect(html).toContain("subscribe-honeypot");
  });

  test("links to the Privacy Policy in the footer", () => {
    expect(html).toMatch(/footer-links[\s\S]*href="privacy\/">Privacy/);
  });
});
