import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { buildSharesetsSite } from "./build-sharesets-site.mjs";
import { pageNavigation } from "./site-components.mjs";

it.each([false, true])("matches troubleshooting navigation to catalogue visibility (%s)", async (visible) => {
  const root = await mkdtemp(join(tmpdir(), "plvs-navigation-"));
  try {
    const help = join(root, "docs", "troubleshooting");
    await mkdir(help, { recursive: true });
    const page = join(help, "index.html");
    await writeFile(page, pageNavigation("docs"));
    const entries = visible ? [{ id: "x", slug: "x", type: "themes", title: "Test",
      summary: "Test", descriptionMarkdown: "Test", tags: [], references: [], releases: [],
      included: { metadata: { facets: {}, dependencies: [], content: { summary: {} } }, previews: [] } }] : [];
    await buildSharesetsSite({
      catalogueDirectory: root, siteDirectory: root, outputDirectory: join(root, "sharesets"),
      manifest: { listings: entries, modules: {}, stats: {} },
    });
    const html = await readFile(page, "utf8");
    expect(html.includes('href="/sharesets/"')).toBe(visible);
    expect(html).not.toContain("SHARESETS_NAV_START");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("retains original and revised preview paths while rendering the latest revision", async () => {
  const root = await mkdtemp(join(tmpdir(), "plvs-site-preview-"));
  try {
    const outputDirectory = join(root, "site");
    await writeFile(join(root, "original.png"), "original");
    await writeFile(join(root, "revision.png"), "revision");
    const id = "product-workspace-file";
    const listing = {
      id: "theme",
      slug: "theme",
      type: "themes",
      title: "Example Theme",
      summary: "Example",
      descriptionMarkdown: "Example",
      tags: [],
      references: [],
      releases: [],
      included: {
        metadata: { facets: {}, dependencies: [], content: { summary: {} } },
        previews: [{ id, path: "original.png" }],
        previewRevisions: [{ number: 1, previews: [{ id, path: "revision.png" }] }],
      },
    };
    await buildSharesetsSite({
      catalogueDirectory: root,
      outputDirectory,
      siteDirectory: root,
      manifest: { listings: [listing], modules: {}, stats: {} },
    });
    for (const icon of ["apple-touch-icon.png", "app-icon.svg"]) {
      expect(await readFile(join(root, "assets", icon))).toEqual(
        await readFile(join("website/assets", icon)),
      );
    }
    const filePath = "files/theme/included";
    expect(await readFile(join(outputDirectory, "themes/theme/index.html"), "utf8"))
      .toContain(`/sharesets/${filePath}/previews/r1/${id}.png`);
    expect(await readFile(join(outputDirectory, filePath, `${id}.png`), "utf8")).toBe("original");
    expect(await readFile(join(outputDirectory, filePath, "previews/r1", `${id}.png`), "utf8"))
      .toBe("revision");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
