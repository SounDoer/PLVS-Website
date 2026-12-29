import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { JSDOM } from "jsdom";
import { describe, expect, test, vi } from "vitest";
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
  const releaseAssets = {
    windowsInstaller: "windows.exe",
    windowsPortable: "windows.zip",
    macosDmg: "mac.dmg",
    linuxDeb: "linux.deb",
  };

  test.each([
    ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS like Mac OS X)", 5, null],
    ["MacIntel", "Mozilla/5.0 (Macintosh)", 5, null],
    ["Linux armv8l", "Android", 5, null],
    ["Linux x86_64", "CrOS x86_64", 0, null],
    ["", "Unknown", 0, null],
    ["Win32", "Windows NT 10.0", 0, "windows.exe"],
    ["MacIntel", "Macintosh", 0, "mac.dmg"],
    ["Linux x86_64", "Linux", 0, "linux.deb"],
  ])("offers an appropriate desktop download for %s / %s with %i touch points", (platform, userAgent, maxTouchPoints, file) => {
    const page = pinHomepageRelease(html, { productVersion: "1.2.3", releaseAssets });
    const { window } = new JSDOM(page, { runScripts: "outside-only" });
    try {
      for (const [key, value] of Object.entries({ platform, userAgent, maxTouchPoints })) {
        Object.defineProperty(window.navigator, key, { value });
      }
      const { document } = window;
      window.eval([...document.scripts].find((s) => s.textContent.includes("const release =")).textContent);
      const primary = document.querySelector("#hero-actions a");
      const links = document.querySelectorAll("#platform-grid a");
      expect(links).toHaveLength(4);
      if (file) {
        expect(primary.href).toBe(`https://github.com/SounDoer/PLVS/releases/download/v1.2.3/${file}`);
        expect(links[0].href).toBe(primary.href);
        expect(document.querySelector('#hero-actions a[href="#download"]')).not.toBeNull();
      } else {
        expect(primary.getAttribute("href")).toBe("#download");
        expect(document.querySelector("#hero-actions a[href*='/releases/download/']")).toBeNull();
      }
    } finally {
      window.close();
    }
  });

  test("download links fall back to GitHub Releases instead of inert anchors", () => {
    expect(html).not.toContain("|| '#'");
    expect(html).toContain("https://github.com/SounDoer/PLVS/releases");
  });

  test("pins downloads to the exported product release without querying latest", () => {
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
  test("keeps email out of URLs until the newsletter POST handler is ready", () => {
    const { window } = new JSDOM(html, { runScripts: "outside-only" });
    try {
      const { document } = window;
      const form = document.querySelector("#subscribe-form");
      const email = form.elements.namedItem("email");
      expect(form.method).toBe("post");
      expect(email.matches(":disabled")).toBe(true);
      expect(form.querySelector("button").matches(":disabled")).toBe(true);
      expect(new window.FormData(form).has("email")).toBe(false);
      expect(form.querySelector(".subscribe-honeypot input").name).toBe("website");
      window.fetch = vi.fn().mockResolvedValue({ ok: true });
      const script = [...document.scripts].find((s) => s.textContent.includes("subscribe-form"));
      window.eval(script.textContent);
      expect(email.matches(":disabled")).toBe(false);
      email.value = "reader@example.com";
      form.querySelector("button").click();
      expect(window.fetch).toHaveBeenCalledWith(
        "https://list.plvs.soundoer.com/subscribe",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ email: email.value, website: "" }),
        }),
      );
    } finally {
      window.close();
    }
  });

  test("links to the Privacy Policy in the footer", () => {
    expect(html).toMatch(/footer-links[\s\S]*href="privacy\/">Privacy/);
  });
});
