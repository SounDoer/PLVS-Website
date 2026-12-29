import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

import { buildSharesetsSite } from "./build-sharesets-site.mjs";
import { buildDocsPage } from "./build-user-docs.mjs";
import { buildAccuracyPages } from "./build-accuracy.mjs";
import { externalLinks } from "./external-links.mjs";
import { withSiteBrand } from "./site-components.mjs";
import {
  assertSafeWebsiteOutput,
  validateWebsite,
} from "./validate-website.mjs";

function writePage(path, html) {
  return writeFile(path, withSiteBrand(html));
}

async function removeSourceOnlyFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await removeSourceOnlyFiles(path);
    else if (entry.isFile() && entry.name.includes(".test.")) await rm(path);
  }
}

async function renameWithRetry(source, target) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(source, target);
      return;
    } catch (error) {
      if (
        !new Set(["EACCES", "EBUSY", "EPERM"]).has(error?.code) ||
        attempt === 7
      )
        throw error;
      await delay(40 * (attempt + 1));
    }
  }
}

async function replaceDirectory(staging, output) {
  const backup = join(
    dirname(output),
    `.${basename(output)}-backup-${process.pid}-${Date.now()}`,
  );
  let movedPrevious = false;
  try {
    await renameWithRetry(output, backup);
    movedPrevious = true;
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  try {
    await renameWithRetry(staging, output);
  } catch (error) {
    if (movedPrevious) await renameWithRetry(backup, output);
    throw error;
  }
  if (movedPrevious) await rm(backup, { recursive: true, force: true });
}

export function withAnalytics(html, policyBody) {
  if (
    !policyBody.includes('<h2 id="release-analytics">Website Analytics</h2>') ||
    !policyBody.includes("plvs-api.soundoer.com")
  )
    return html;
  return html.replace(
    "</body>",
    '<script defer src="/assets/release-events.js"></script>\n  </body>',
  );
}

export function pinHomepageRelease(html, { productVersion, releaseAssets }) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(productVersion)) {
    throw new Error("Expected a stable PLVS product version");
  }
  const tag = `v${productVersion}`;
  const keys = {
    mac: "macosDmg",
    winInstall: "windowsInstaller",
    winPortable: "windowsPortable",
    linux: "linuxDeb",
  };
  const urls = Object.fromEntries(
    Object.entries(keys).map(([platform, key]) => {
      const name = releaseAssets?.[key];
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name ?? "")) {
        throw new Error(`Missing or invalid release asset ${key}`);
      }
      return [
        platform,
        `https://github.com/SounDoer/PLVS/releases/download/${tag}/${name}`,
      ];
    }),
  );
  const placeholder = "/* PLVS_RELEASE */ null";
  if (html.split(placeholder).length !== 2) {
    throw new Error("Expected exactly one homepage release placeholder");
  }
  return html.replace(placeholder, () => JSON.stringify({ tag, urls }));
}

export async function buildWebsite({
  rootDirectory,
  inputDirectory,
  outputDirectory,
  catalogueReviewDirectory,
}) {
  const root = resolve(rootDirectory ?? process.cwd());
  const website = resolve(root, "website");
  const inputs = resolve(inputDirectory);
  const manifest = JSON.parse(
    await readFile(join(inputs, "manifest.json"), "utf8"),
  );
  if (
    manifest.schemaVersion !== 1 ||
    !["productSha", "policySha", "contentSha"].every((key) =>
      /^[a-f0-9]{40}$/.test(manifest[key]),
    ) ||
    !manifest.modules ||
    !manifest.stats ||
    !Array.isArray(manifest.listings)
  ) {
    throw new Error("Expected a version 1 PLVS website input bundle");
  }
  const guideDirectory = join(inputs, "guide");
  const review = catalogueReviewDirectory
    ? resolve(catalogueReviewDirectory)
    : null;
  const catalogueManifest = review
    ? JSON.parse(await readFile(join(review, "manifest.json"), "utf8"))
    : manifest;
  if (
    catalogueManifest.schemaVersion !== 1 ||
    !Array.isArray(catalogueManifest.listings)
  ) {
    throw new Error("Expected a version 1 Catalogue review bundle");
  }
  const catalogueDirectory = join(review ?? inputs, "catalogue");
  const output = assertSafeWebsiteOutput(
    outputDirectory ?? join(root, "artifacts", "website"),
    [website, inputs, ...(review ? [review] : [])],
    { repositoryRoot: root, localOutputRoot: join(root, "artifacts") },
  );
  const staging = join(
    dirname(output),
    `.${basename(output)}-staging-${process.pid}-${Date.now()}`,
  );

  await mkdir(dirname(output), { recursive: true });
  await rm(staging, { recursive: true, force: true });
  try {
    await cp(website, staging, { recursive: true });
    await removeSourceOnlyFiles(staging);
    // Share the approved screenshot without publishing the source directory.
    await cp(
      join(staging, "assets", "raw", "landing-hero.png"),
      join(staging, "assets", "landing-hero.png"),
    );
    await rm(join(staging, "assets", "raw"), { recursive: true, force: true });
    const homepage = join(staging, "index.html");
    await writePage(
      homepage,
      pinHomepageRelease(await readFile(homepage, "utf8"), manifest),
    );
    const accuracy = join(staging, "accuracy");
    const readings = join(accuracy, "readings.json");
    if (Object.hasOwn(manifest, "metering")) {
      if (manifest.metering !== "metering.json") throw Error("Invalid metering attachment");
      await cp(join(inputs, "metering.json"), readings);
    }
    const pages = buildAccuracyPages(
      await readFile(join(accuracy, "template.html"), "utf8"),
      JSON.parse(await readFile(readings, "utf8")),
      manifest,
    );
    await rm(join(accuracy, "template.html"));
    await writePage(join(accuracy, "index.html"), pages.report);
    for (const [platform, html] of Object.entries(pages.additional ?? {})) {
      const directory = join(accuracy, platform);
      await mkdir(directory);
      await writePage(join(directory, "index.html"), html);
    }
    await mkdir(join(staging, "docs"), { recursive: true });
    await writePage(
      join(staging, "docs", "index.html"),
      buildDocsPage({ root, guideDirectory, productSha: manifest.productSha }),
    );
    const troubleshooting = buildDocsPage({
      root,
      guideDirectory,
      productSha: manifest.productSha,
      troubleshooting: true,
    });
    if (troubleshooting) {
      const directory = join(staging, "docs", "troubleshooting");
      await mkdir(directory, { recursive: true });
      await writePage(join(directory, "index.html"), troubleshooting);
    }
    const policyPage = join(staging, "privacy", "index.html");
    const policyTemplate = await readFile(policyPage, "utf8");
    const policyBody = await readFile(join(inputs, "policy.html"), "utf8");
    // An older policy bundle must never activate collection on the homepage.
    await writeFile(
      homepage,
      withAnalytics(await readFile(homepage, "utf8"), policyBody),
    );
    const policyPlaceholder = "<!-- PRIVACY_POLICY -->";
    if (
      policyTemplate.split(policyPlaceholder).length !== 2 ||
      !/^<main\b[^>]*>[\s\S]*<\/main>$/.test(policyBody)
    ) {
      throw new Error("Privacy page requires exactly one reviewed policy body");
    }
    await writePage(
      policyPage,
      policyTemplate.replace(policyPlaceholder, () => externalLinks(policyBody)),
    );
    await buildSharesetsSite({
      catalogueDirectory,
      manifest: catalogueManifest,
      outputDirectory: join(staging, "sharesets"),
      siteDirectory: staging,
      websiteDirectory: website,
    });
    await cp(
      join(root, "node_modules/qrcode-generator/dist/qrcode.mjs"),
      join(staging, "analytics/qr.js"),
    );
    if (
      policyBody.includes('id="campaign-links"') &&
      policyBody.includes("plvs-api.soundoer.com")
    ) {
      for (const [dir, destination] of [
        ["docs", "d"],
        ["sharesets", "s"],
      ]) {
        const file = join(staging, dir, "index.html");
        const html = await readFile(file, "utf8");
        if (!html.includes("</body>"))
          throw Error("Missing campaign landing page body");
        await writeFile(
          file,
          html.replace(
            "</body>",
            `<script defer data-tag="v${manifest.productVersion}" data-destination="${destination}" src="/assets/release-events.js"></script></body>`,
          ),
        );
      }
    }
    await rm(join(staging, "docs", "template.html"));
    const validation = await validateWebsite(staging);
    await replaceDirectory(staging, output);
    return { outputDirectory: output, ...validation, root: output };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

async function main(args) {
  if (args.length < 1 || args.length > 3) {
    throw new Error(
      "Usage: npm run build -- <PLVS-input-directory> [output-directory] [Catalogue-review-input-directory]",
    );
  }
  const result = await buildWebsite({
    inputDirectory: args[0],
    outputDirectory: args[1],
    catalogueReviewDirectory: args[2],
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.stack : String(error)}\n`,
    );
    process.exitCode = 1;
  });
}
