import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { assertSafeWebsiteOutput, validateWebsite } from "./validate-website.mjs";
import { buildDocsPage } from "./build-user-docs.mjs";

const temporaryDirectories = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "plvs-website-validation-"));
  temporaryDirectories.push(root);
  for (const path of ["docs", "privacy", "sharesets", "assets"]) {
    mkdirSync(join(root, path), { recursive: true });
  }
  writeFileSync(join(root, "assets", "site-tokens.css"), "body {}\n");
  writeFileSync(join(root, "assets", "site-components.css"), ".button {}\n");
  writeFileSync(join(root, "index.html"), '<a href="/docs/">Docs</a>');
  writeFileSync(join(root, "docs", "index.html"), '<a href="../privacy/">Privacy</a>');
  writeFileSync(join(root, "privacy", "index.html"), '<img src="/assets/site-tokens.css">');
  writeFileSync(join(root, "sharesets", "index.html"), '<a href="/">Home</a>');
  return root;
}

function guideFixture(chapters) {
  const root = mkdtempSync(join(tmpdir(), "plvs-guide-source-"));
  temporaryDirectories.push(root);
  const guideDirectory = join(root, "guide");
  mkdirSync(guideDirectory);
  mkdirSync(join(root, "website/docs"), { recursive: true });
  writeFileSync(join(root, "website/docs/template.html"), "<!-- USER_DOCS_CONTENT -->");
  const index = Object.entries(chapters).map(([name, text], i) => {
    writeFileSync(join(guideDirectory, name + ".md"), text);
    return `${i + 1}. [${name}](${name}.md)`;
  });
  writeFileSync(join(guideDirectory, "README.md"), "## Chapters\n" + index.join("\n"));
  return { root, guideDirectory, productSha: "a".repeat(40) };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("website output safety", () => {
  it("rejects output that contains or sits inside a source directory", () => {
    const root = fixture();
    expect(() => assertSafeWebsiteOutput(join(root, "output"), [root])).toThrow(/overlaps/);
    expect(() => assertSafeWebsiteOutput(root, [join(root, "source")])).toThrow(/overlaps/);
  });

  it("allows local artifacts and external CI output but rejects other repository paths", () => {
    const root = fixture();
    const options = { repositoryRoot: root, localOutputRoot: join(root, "artifacts") };
    expect(() =>
      assertSafeWebsiteOutput(join(root, "artifacts", "website"), [], options)
    ).not.toThrow();
    expect(() => assertSafeWebsiteOutput(join(root, "src"), [], options)).toThrow(/must be below/);
    expect(() => assertSafeWebsiteOutput(join(root, "artifacts"), [], options)).toThrow(
      /must be below/
    );
    expect(() =>
      assertSafeWebsiteOutput(join(root, "..", "external-site"), [], options)
    ).not.toThrow();
  });
});

describe("assembled website validation", () => {
  it("accepts root-relative and page-relative references", async () => {
    const root = fixture();
    await expect(validateWebsite(root)).resolves.toMatchObject({ htmlPageCount: 4 });
  });

  it("reports missing local references", async () => {
    const root = fixture();
    writeFileSync(join(root, "index.html"), '<img src="/assets/missing.png">');
    await expect(validateWebsite(root)).rejects.toThrow("index.html -> /assets/missing.png");
  });

  it("resolves a guide chapter's local headings and preserves explicit support IDs", async () => {
    const root = fixture();
    const chapter = buildDocsPage(guideFixture({
      "hardware-display": '[Setup](#first-installation) [Help](#usb)\n\n## First installation\n\n<span id="usb"></span>',
    }));
    expect(chapter).toContain('href="#hardware-display-first-installation"');
    expect(chapter).toContain('href="#usb"');
    writeFileSync(join(root, "docs", "index.html"), chapter);
    writeFileSync(join(root, "index.html"), '<a href="/docs/#hardware-display-first-installation">Setup</a>');
    await expect(validateWebsite(root)).resolves.toMatchObject({ htmlPageCount: 4 });
    writeFileSync(join(root, "docs", "index.html"), '<a href="#first-installation">Setup</a>');
    const result = validateWebsite(root);
    await expect(result).rejects.toThrow("index.html -> #first-installation");
    await expect(result).rejects.toThrow("index.html -> /docs/#hardware-display-first-installation");
  });

  it("resolves chapter roots, explicit anchors and generated headings on the destination page", () => {
    const options = guideFixture({
      start: [
        "# Start", "[Home](#start) [Explicit](#audio) [Existing](#start-options)",
        '<a class="support" id="audio"></a>', "## Options",
        "[Setup](troubleshooting.md#first-installation) [USB](troubleshooting.md#usb)",
        "[Encoded](troubleshooting.md#first%2Dinstallation) [Explicit](#%61udio)",
      ].join("\n\n"),
      troubleshooting: [
        "# Troubleshooting", "## First installation", '<span class="target" id="usb"></span>',
        "[Audio](start.md#audio) [Options](start.md#options)",
      ].join("\n\n"),
    });
    const guide = buildDocsPage(options);
    expect(guide).toContain('href="#start"');
    expect(guide).toContain('href="#audio"');
    expect(guide).toContain('href="#start-options"');
    expect(guide).toContain('href="/docs/troubleshooting/#troubleshooting-first-installation"');
    expect(guide).toContain('href="/docs/troubleshooting/#usb"');
    expect(guide).toContain('href="/docs/troubleshooting/#troubleshooting-first-installation">Encoded');
    expect(guide).toContain('href="#%61udio"');
    const help = buildDocsPage({ ...options, troubleshooting: true });
    expect(help).toContain('href="/docs/#audio"');
    expect(help).toContain('href="/docs/#start-options"');
  });

  it("checks each responsive candidate, including picture sources", async () => {
    const root = fixture();
    writeFileSync(join(root, "assets", "small.webp"), "");
    writeFileSync(
      join(root, "index.html"),
      '<picture><source srcset="/assets/small.webp 480w, /assets/large.webp 800w"><img src="/assets/small.webp"></picture>'
    );
    await expect(validateWebsite(root)).rejects.toThrow("index.html -> /assets/large.webp");
    writeFileSync(join(root, "assets", "large.webp"), "");
    await expect(validateWebsite(root)).resolves.toMatchObject({ htmlPageCount: 4 });
  });

  it("rejects source-only files", async () => {
    const root = fixture();
    writeFileSync(join(root, "docs", "template.html"), "template");
    await expect(validateWebsite(root)).rejects.toThrow(/source-only files/);
  });

  it("rejects screenshot originals under assets/raw", async () => {
    const root = fixture();
    mkdirSync(join(root, "assets", "raw"));
    writeFileSync(join(root, "assets", "raw", "hero.json"), "{}");
    await expect(validateWebsite(root)).rejects.toThrow(/source-only files/);
  });

  it("rejects images that no page, stylesheet or script names", async () => {
    const root = fixture();
    writeFileSync(join(root, "assets", "used.webp"), "");
    writeFileSync(join(root, "assets", "styled.png"), "");
    writeFileSync(join(root, "assets", "orphan.webp"), "");
    writeFileSync(join(root, "index.html"), '<img src="/assets/used.webp">');
    writeFileSync(join(root, "assets", "site-tokens.css"), "body { background: url(styled.png); }");
    await expect(validateWebsite(root)).rejects.toThrow(/unreferenced images:\n.*orphan\.webp$/);
  });
});
