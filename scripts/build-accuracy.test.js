import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { expect, test } from "vitest";
import { buildAccuracyPages } from "./build-accuracy.mjs";

const read = (name) =>
  readFileSync(new URL("../website/accuracy/" + name, import.meta.url), "utf8");
const snapshot = JSON.parse(read("readings.json"));
const template = read("template.html");
const pages = buildAccuracyPages(template, snapshot);
const { document } = new JSDOM(pages.report).window;

function checkLinks(doc) {
  for (const link of doc.querySelectorAll("a[href]")) {
    if (link.getAttribute("href").startsWith("https://")) {
      expect(link.target).toBe("_blank");
      expect(link.relList.contains("noopener")).toBe(true);
    } else {
      expect(link.hasAttribute("target")).toBe(false);
    }
  }
}

test("the accuracy page opens directly on the report and groups all 68 EBU readings", () => {
  expect(document.querySelector('link[rel="canonical"]').getAttribute("href")).toBe("/accuracy/");
  expect(document.querySelector("main header h1").textContent).toBe("Measurement Accuracy Report");
  expect(document.querySelector("main header a")).toBeNull();
  expect(document.querySelector("#references").textContent.replace(/\s+/g, " ")).toContain(
    "68 comparisons across 62 files",
  );
  const tables = [...document.querySelectorAll('[aria-labelledby="file"] .measurement')];
  expect(tables.map((t) => t.querySelector(".metric").textContent)).toEqual([
    "Integrated Loudness",
    "Momentary Max",
    "Short-Term Max",
    "Loudness Range",
    "True Peak",
  ]);
  for (const [index, count] of [9, 22, 22, 6, 9].entries()) {
    expect(tables[index].querySelector(".count").textContent).toBe(`${count} tests`);
    expect(tables[index].querySelectorAll("tbody tr")).toHaveLength(count);
  }
});

test("generated measurements have their own verdicts and error limits", () => {
  const details = [
    ...document.querySelectorAll('section.group:not([aria-labelledby="file"]) details.measurement'),
  ];
  const byName = new Map(
    details.map((detail) => [detail.querySelector(".metric").textContent, detail]),
  );
  for (const [label, count] of [
    ["Sample Peak", 1],
    ["RMS Level", 23],
    ["Phase Correlation", 19],
    ["Stereo Position", 15],
    ["Spectrum Levels", 56],
  ]) {
    const detail = byName.get(label);
    expect(detail.querySelector(".count").firstChild.textContent).toBe(String(count));
    expect(detail.querySelectorAll("tbody tr")).toHaveLength(count);
  }
  expect(byName.get("Sample Peak").querySelector(".tolerance").textContent).toContain(
    "±0.00001 dB",
  );
  expect(byName.get("Sample Peak").querySelector(".max-error").textContent).toContain(
    "0.00000043 dB",
  );
  expect(byName.get("Phase Correlation").querySelector(".max-error").textContent).toContain(
    "<0.00000001",
  );
  expect(byName.has("Dialogue Loudness")).toBe(true);
});

test("each measurement opens to its own plot and labelled readings", () => {
  expect(document.querySelectorAll(".group")).toHaveLength(5);
  expect(document.querySelectorAll(".notes details")).toHaveLength(5);
  expect(document.querySelector("details[open]")).toBeNull();
  const metrics = [...document.querySelectorAll(".group details")];
  expect(metrics).toHaveLength(17);
  for (const detail of metrics) {
    const count = Number(detail.querySelector(".count").firstChild.textContent);
    expect(count).toBeGreaterThan(0);
    expect(detail.querySelector("summary .pass").textContent).toBe("Passed");
    expect(detail.querySelectorAll(".scale .reading")).toHaveLength(count);
    const rows = [...detail.querySelectorAll("tbody tr")];
    expect(rows).toHaveLength(count);
    expect(new Set(rows.map((row) => row.cells[0].textContent)).size).toBe(count);
    const labels = [...detail.querySelectorAll("thead th")].slice(1).map((th) => th.textContent);
    for (const row of rows) {
      expect([...row.querySelectorAll("td")].map((td) => td.dataset.label)).toEqual(labels);
    }
  }
});

test("the historical page links the tested revision and exposes 68 EBU summary comparisons", () => {
  checkLinks(document);
  expect(document.querySelector(".meta").textContent).toContain("PLVS 0.29.0 (development build)");
  expect(document.querySelector(".site-nav [aria-current]")).toBeNull();
  expect(document.querySelector('.site-nav a[href="/accuracy/"]')).toBeNull();
  expect(document.querySelector("#environment a").href).toBe(
    "https://github.com/SounDoer/PLVS/commit/0f0ba7b777a776faa598e2d9b23d4e5856028155",
  );
  expect(document.querySelector("a[download]").getAttribute("href")).toBe(
    "/accuracy/readings.json",
  );
  expect(document.querySelectorAll('[aria-labelledby="file"] tbody tr')).toHaveLength(68);
  expect(document.querySelector("header").textContent).toContain("Tested 23 Dec 2026 UTC");
  expect(document.querySelector('[aria-labelledby="file"] .max-error').textContent).toContain(
    "0.04645 LU",
  );
  expect(document.querySelector("main").textContent).not.toContain("{{");
  expect(document.querySelector(".platforms")).toBeNull();
  expect([...document.querySelectorAll(".totals li")].map((li) => li.textContent.trim())).toEqual([
    "1,440 Checks",
    "140 Test Cases",
    "All Passed",
  ]);
  expect(document.querySelector(".suites").textContent).toContain("65 cases · 77 comparisons");
  expect(document.querySelector(".suites").textContent).toContain("504 readings");
});

test("True Peak preserves the negative deviation and asymmetric bounds", () => {
  const row = [...document.querySelectorAll("tbody tr")].find(
    (tr) => tr.querySelector("th").textContent === "3341/16",
  );
  expect([...row.cells].map((cell) => cell.textContent)).toEqual([
    "3341/16",
    "−6",
    "−6.16862",
    "−0.16862",
  ]);
  const measurement = row.closest("details");
  const summary = measurement.querySelector("summary");
  expect(summary.querySelector(".tolerance").textContent).toContain("−0.4 / +0.2 dB");
  expect(summary.textContent).toContain("−0.16862 dB");
  expect([...measurement.querySelectorAll(".limits span")].map((s) => s.textContent)).toEqual([
    "−0.4 dB",
    "+0.2 dB",
  ]);
  expect(parseFloat(measurement.querySelector(".target").getAttribute("x1"))).toBeCloseTo(
    66.667,
    2,
  );
});

test("a changed revision, failed reading or missing observation cannot inherit the verdict", () => {
  const copy = structuredClone(snapshot);
  copy.environment.revision = "f".repeat(40);
  expect(() => buildAccuracyPages(template, copy)).toThrow();
  const { official } = copy.suites;
  copy.environment.revision = snapshot.environment.revision;
  official.rows[0].checks[0].observed = -23.10001;
  expect(() => buildAccuracyPages(template, copy)).toThrow(/3341\/1 integratedLufs/);
  official.rows[0] = snapshot.suites.official.rows[0];
  official.rows.find((row) => !row.checks).integratedLufs = null;
  expect(() => buildAccuracyPages(template, copy)).toThrow();
});

test("the public snapshot omits paths, media names and private report metadata", () => {
  expect(read("readings.json")).not.toMatch(
    /[a-z]:[\\/]|\\\\|\/Users\/|\/home\/|\.wav|\.zip|notebook|"baseline"|"media"|"input"/i,
  );
});

const manifest = { productVersion: "1.2.3", productSha: "c".repeat(40), metering: "metering.json" };
function releaseFixture() {
  const identity = { version: manifest.productVersion, revision: manifest.productSha, runId: "42" };
  const platforms = {};
  for (const [key, platform] of Object.entries({
    windows: "win32-x64",
    macos: "darwin-arm64",
    linux: "linux-x64",
  })) {
    const { suites, environment } = structuredClone(snapshot);
    for (const suite of Object.values(suites)) {
      suite.started = key === "linux" ? "2027-02-02T00:00:05.000Z" : "2027-02-01T23:59:05.000Z";
    }
    platforms[key] = {
      suites,
      environment: { ...environment, ...identity, platform },
      reference: {
        ffmpeg: "8.2",
        passed: [
          "compare_mono_reproduction_and_peaks_with_ffmpeg",
          "plvs_meters_agree_with_ffmpeg_ebur128",
        ],
      },
    };
  }
  return { schemaVersion: 1, credit: snapshot.credit, ...identity, platforms };
}

test("one release displays per-platform counts, actual UTC dates and separate measurements", () => {
  const fixture = releaseFixture();
  fixture.platforms.linux.suites.official.rows[0].checks[0].observed = -23.092;
  const { report, additional } = buildAccuracyPages(template, fixture, manifest);
  expect(report).toContain("Tested 1 Feb 2027 UTC");
  expect(report).toContain("PLVS 1.2.3");
  expect(report).toContain("Windows x64");
  expect(additional.macos).toContain("macOS arm64");
  expect(additional.linux).toContain("Tested 2 Feb 2027 UTC");
  expect(additional.linux).toContain("Linux x64");
  expect(additional.linux).toContain("0.092 LU");
  expect(additional.linux).toContain("−23.092");
  expect(report).not.toContain("−23.092");
  for (const html of [report, ...Object.values(additional)]) {
    expect(html).not.toMatch(/0\.29\.0|2026|0f0ba7b7|\{\{/);
    expect(html).toContain("FFmpeg 8.2");
    const doc = new JSDOM(html).window.document;
    expect(doc.querySelector(".totals").textContent).toMatch(
      /1,440 Checks\s+140 Test Cases\s+All Passed/,
    );
    checkLinks(doc);
    expect(doc.querySelector(".meta").textContent).not.toContain("development build");
    expect([...doc.querySelectorAll(".platforms a")].map((a) => a.getAttribute("href"))).toEqual([
      "/accuracy/",
      "/accuracy/macos/",
      "/accuracy/linux/",
    ]);
    expect(doc.querySelector('link[rel="canonical"]').getAttribute("href")).toBe(
      doc.querySelector(".platforms [aria-current]").getAttribute("href"),
    );
    expect(doc.querySelector(".platforms [aria-current]").textContent).toBe(
      html === report ? "Windows" : html === additional.macos ? "macOS" : "Linux",
    );
    expect(doc.querySelector("a[download]").getAttribute("href")).toBe("/accuracy/readings.json");
    expect(doc.querySelectorAll('[aria-labelledby="file"] tbody tr')).toHaveLength(68);
  }
});

test("renders bounded distribution versions of the reference FFmpeg", () => {
  const fixture = releaseFixture();
  const reference = fixture.platforms.linux.reference;
  for (const version of ["7.1.1-1~deb13u1", "9.0.2", "n8.1-12-gabcd+build_1", "a".repeat(96)]) {
    reference.ffmpeg = version;
    const { additional } = buildAccuracyPages(template, fixture, manifest);
    expect(additional.linux).toContain("FFmpeg " + version);
  }
  for (const version of ["~build", "a".repeat(97), "9.0 PATH", "9.0/path", "9.0<tag>"]) {
    reference.ffmpeg = version;
    expect(() => buildAccuracyPages(template, fixture, manifest)).toThrow();
  }
});

test("no missing or mismatched report can receive the all-pass headline", () => {
  for (const mutate of [
    (data) => delete data.platforms.macos,
    (data) => (data.version = "1.2.4"),
    (data) => (data.revision = "d".repeat(40)),
    (data) => (data.platforms.linux.suites.core.rows[0].checks[0].min = -100),
    (data) => (data.platforms.macos.suites.timing.rows[0].checks[1].observed = 0),
    (data) => data.platforms.windows.reference.passed.pop(),
    (data) => (data.platforms.windows.environment.runId = "12"),
  ]) {
    const fixture = releaseFixture();
    mutate(fixture);
    expect(() => buildAccuracyPages(template, fixture, manifest)).toThrow();
  }
  expect(() => buildAccuracyPages(template, snapshot, manifest)).toThrow();
  expect(() =>
    buildAccuracyPages(template, snapshot, {
      releaseAssets: { metering: "metering.json" },
    }),
  ).toThrow(/Inconsistent metering attachment/);
});
