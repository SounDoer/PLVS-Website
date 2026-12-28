import { readFileSync } from "node:fs";
import process from "node:process";
import assert from "node:assert/strict";
import { escapeHtml, pageNavigation } from "./site-components.mjs";

const metrics = [
  ["integratedLufs", "Integrated Loudness", "LU"],
  ["mMaxLufs", "Momentary Max", "LU"],
  ["stMaxLufs", "Short-Term Max", "LU"],
  ["lra", "Loudness Range", "LU"],
  ["truePeakMaxDbtp", "True Peak", "dB"],
];

function comparisons(rows) {
  return rows.flatMap(({ id, checks = [] }) =>
    checks.map((check) => ({ id, ...check, delta: check.observed - check.expected })),
  );
}

function largest(checks) {
  return checks.reduce((a, b) => (Math.abs(a.delta) >= Math.abs(b.delta) ? a : b));
}

const tick = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"
  stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true"><path d="M3 9l4 4 8-8"/></svg>`;

function readingLabel(check, ebu) {
  const { id, metric } = check;
  if (ebu) {
    const prefix = metric === "lra" ? "3342/" : "3341/";
    const part = id.split("+").find((value) => value.startsWith(prefix));
    assert.ok(part, "Missing EBU case for " + id);
    return escapeHtml(part);
  }
  // A signal can supply several channels, angles or frequencies.
  const suffix = metric.startsWith("bin error @ ")
    ? metric.slice(12) + " Hz"
    : metric.startsWith("level @ ")
      ? metric.slice(8)
      : metric;
  return (
    escapeHtml(id) +
    (id.startsWith("stereo/") || id.startsWith("dialogue/")
      ? ""
      : `<small>${escapeHtml(suffix)}</small>`)
  );
}

function formatReading(value, digits, signed = false) {
  if (!value) return "0";
  const text =
    Math.abs(value) < 10 ** -digits
      ? value.toExponential(2)
      : value.toFixed(digits).replace(/\.?0+$/, "");
  return (signed && value > 0 ? "+" : "") + text.replaceAll("-", "−");
}

function measurement({ label, unit, checks }, ebu) {
  assert.ok(checks.length, "Missing readings for " + label);
  const worst = largest(checks);
  const low = Number((worst.min - worst.expected).toFixed(8));
  const high = Number((worst.max - worst.expected).toFixed(8));
  assert.ok(low < 0 && high > 0);
  for (const c of checks) {
    assert.equal(c.unit, worst.unit);
    assert.ok(Math.abs(c.max - c.expected - high) < 1e-10);
    assert.ok(Math.abs(c.expected - c.min + low) < 1e-10);
  }
  const digits = ebu ? 5 : 8;
  const symmetric = low === -high;
  const tolerance = symmetric
    ? "±" + (ebu ? high.toFixed(2) : high)
    : `${formatReading(low, digits)} / ${formatReading(high, digits, true)}`;
  const magnitude = Math.abs(worst.delta);
  const error =
    magnitude > 0 && magnitude < 10 ** -digits && symmetric
      ? "&lt;" + (10 ** -digits).toFixed(digits)
      : formatReading(symmetric ? magnitude : worst.delta, digits, !symmetric);
  const suffix = unit ? " " + unit : "";
  const x = (delta) => ((100 * (delta - low)) / (high - low)).toFixed(4) + "%";
  const readingMark = ({ delta }) =>
    `<line class="reading" x1="${x(delta)}" x2="${x(delta)}" y1="5" y2="17" />`;
  const readingUnit = worst.unit === "ratio" ? "" : ` (${escapeHtml(worst.unit)})`;
  const errorUnit = unit ? " (" + unit + ")" : "";
  const rows = checks
    .map(
      (c) => `<tr>
    <th scope="row">${readingLabel(c, ebu)}</th>
    <td data-label="Target${readingUnit}">${formatReading(c.expected, digits)}</td>
    <td data-label="PLVS${readingUnit}">${formatReading(c.observed, digits)}</td>
    <td data-label="Error${errorUnit}">${formatReading(c.delta, digits, true)}</td>
  </tr>`,
    )
    .join("");
  return `<details class="measurement">
    <summary>
      <span class="metric">${label}</span>
      <span class="count">${checks.length}<span> ${checks.length === 1 ? "test" : "tests"}</span></span>
      <span class="tolerance"><span>Tolerance </span>${tolerance}${suffix}</span>
      <span class="max-error"><span>Max error </span>${error}${suffix}</span>
      <span class="pass">${tick}Passed</span>
      <span class="chevron" aria-hidden="true"></span>
    </summary>
    <div class="expanded">
      <div class="scale" aria-hidden="true">
        <svg width="100%" height="22">
          <line class="axis" x1="0" x2="100%" y1="11" y2="11" />
          <line class="target" x1="${x(0)}" x2="${x(0)}" y1="0" y2="22" />
          ${checks.map(readingMark).join("")}
        </svg>
        <div class="limits"><span>${formatReading(low, digits)}${suffix}</span><span>${formatReading(high, digits, true)}${suffix}</span></div>
      </div>
      <p class="note">The white line marks zero error. Orange marks show each reading’s error and may overlap.</p>
      <div class="table-scroll" tabindex="0" role="region" aria-label="${label} readings">
        <table>
          <thead><tr><th scope="col">${ebu ? "EBU case" : "Signal"}</th><th scope="col">Target${readingUnit}</th><th scope="col">PLVS${readingUnit}</th><th scope="col">Error${errorUnit}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  </details>`;
}

function group(id, title, measurements) {
  return `<section class="group" aria-labelledby="${id}">
    <h2 id="${id}">${title}</h2>
    <div class="columns" aria-hidden="true">
      <span>Measurement</span><span>Tests</span><span>Tolerance</span><span>Max Error</span><span>Result</span>
    </div>
    ${measurements.map((item) => measurement(item, id === "file")).join("")}
  </section>`;
}

function signalResults({ core, analysis }) {
  const generated = comparisons(core.rows);
  const readings = comparisons(analysis.rows).filter((c) => Number.isFinite(c.min));
  const select = (prefix, metric) =>
    readings.filter((c) => c.id.startsWith(prefix + "/") && c.metric.startsWith(metric));
  const signal = (label, unit, checks) => ({ label, unit, checks });
  const peak = signal(
    "Sample Peak",
    "dB",
    generated.filter((c) => c.metric === "samplePeak"),
  );
  const rms = signal("RMS Level", "dB", [
    ...generated.filter((c) => c.metric === "rmsLeft"),
    ...readings.filter((c) => c.id.startsWith("spatial/") && c.unit === "dBFS"),
  ]);
  const phase = signal("Phase Correlation", "", [
    ...generated.filter((c) => c.id === "phase"),
    ...select("stereo", "scopeCorrelation"),
  ]);
  const position = signal("Stereo Position", "", select("stereo", "position"));
  const levels = signal("Spectrum Levels", "dB", select("spectrum", "level @ "));
  return [
    group("signals", "Level and Phase", [peak, rms, phase]),
    group("spectrum", "Spectrum Analysis", [
      levels,
      signal("Spectrum Peak Frequency", "bins", select("spectrum", "bin error @ ")),
    ]),
    group("stereo", "Stereo and Spatial Analysis", [
      position,
      signal("Mono Loss", "dB", select("stereo", "monoLossDb")),
      signal("Mid/Side Ratio", "dB", select("stereo", "msRatioDb")),
      signal("Spatial Centre", "", select("spatial", "centre/")),
    ]),
    group("dialogue", "Dialogue Loudness", [
      signal("Dialogue Loudness", "LU", select("dialogue", "dialogueLoudnessLufs")),
      signal("Loudness-to-Dialogue Ratio", "LU", select("dialogue", "loudnessToDialogueRatioLu")),
      signal("Dialogue Range", "LU", select("dialogue", "dialogueRangeLu")),
    ]),
  ].join("");
}

function renderPlatform(template, { environment, suites, reference }, version, platform) {
  const { revision } = environment;
  const legacy = !platform;
  const observations = suites.official.rows.filter((row) => !row.checks);
  assert.equal(observations.length, 8);
  assert.ok(observations.every((row) => Number.isFinite(row.integratedLufs)));
  const source = `https://github.com/SounDoer/PLVS/blob/${revision}`;
  const files = suites.official.rows.filter(
    ({ id, checks }) => /^334[12]\//.test(id) && checks?.length,
  );
  const ebu = comparisons(files);
  const results = metrics.map(([metric, label, unit]) => ({
    metric,
    label,
    unit,
    checks: ebu.filter((check) => check.metric === metric),
  }));
  const timing = comparisons(suites.timing.rows).filter((c) => c.unit === "LUFS");
  const groups = [
    [
      "core",
      "Generated signals",
      "48 kHz tones test peak, RMS, phase and loudness. Peak and RMS allow 0.00001 dB of rounding error. A mono channel contributes its energy once.",
    ],
    [
      "official",
      "File summaries",
      "The decoder read 73 files. Eight had no summary target and count only as observations.",
    ],
    [
      "timing",
      "Live and File timing",
      `Four signals on each path produced ${timing.length} readings and eight timeline checks. The largest error was ${formatReading(largest(timing).delta, 5, true)} LU against ±0.1 LU.`,
    ],
    [
      "analysis",
      "Analysis",
      "Generated signals test Spectrum, Vectorscope, Stereo Map and Spatial Scope. Spectrum peaks must fall within 0.05 bins of the reference. Fixed speech intervals isolate dialogue loudness.",
    ],
    [
      "display",
      "Display and export",
      "We checked Waveform and Spectrogram data, Stats and JSON and CSV exports. A profile test verified that the unrounded reading determines the verdict.",
    ],
  ];
  let total = 0;
  let cases = 0;
  const breakdown = groups
    .map(([suite, label, text]) => {
      const { rows } = suites[suite];
      const judged = rows.filter((row) => row.checks?.length);
      const checks = comparisons(judged);
      for (const c of checks) {
        const pass =
          c.min !== undefined
            ? Number.isFinite(c.observed) && c.observed >= c.min && c.observed <= c.max
            : c.finite
              ? Number.isFinite(c.observed)
              : c.expected === c.observed;
        assert.ok(pass, `Unexpected result for ${suite} ${c.id} ${c.metric}`);
      }
      cases += judged.length;
      total += checks.length;
      return `<li><div><h3>${label}</h3><small>${judged.length} cases · ${checks.length} comparisons</small></div><p>${text}</p></li>`;
    })
    .join("");
  assert.deepEqual([cases, total, ebu.length, timing.length], [140, 1440, 68, 504]);
  assert.equal(files.length, 62);
  assert.equal(results.flatMap((row) => row.checks).length, ebu.length);
  const values = {
    VERSION: version,
    BUILD_LABEL: legacy ? " (development build)" : "",
    SIGNAL_GROUPS: signalResults(suites),
    TEST_DATE: dates([suites]),
    SYSTEM: legacy ? "Windows 11" : systems[platform].label,
    ARCH: environment.platform.split("-")[1],
    PLATFORMS: legacy ? "" : platformNavigation(platform),
    CANONICAL: systems[platform ?? "windows"].href,
    SHORT_SHA: revision.slice(0, 8),
    LOOKUP: legacy ? "" : "platform, ",
    NODE: environment.node.slice(1),
    RUST: environment.rust.split(" ")[1] + (legacy ? " (MSVC)" : ""),
    DECODER: suites.official.decoder.slice("ffmpeg-sidecar-".length),
    REFERENCE: legacy ? "8.1" : escapeHtml(reference.ffmpeg),
    EBU_COUNT: ebu.length,
    EBU_FILES: files.length,
    NAVIGATION: pageNavigation(null),
    SOURCE: source,
    COMMIT: `<a href="https://github.com/SounDoer/PLVS/commit/${revision}" target="_blank" rel="noopener">${revision.slice(0, 8)}</a>`,
    COMPARISONS: total.toLocaleString("en-US"),
    CASES: cases,
    LOUDNESS: group("file", "Loudness and True Peak", results),
    TICK: tick,
    BREAKDOWN: breakdown,
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    assert.ok(Object.hasOwn(values, key), `Unknown accuracy placeholder ${key}`);
    return values[key];
  });
}

const systems = {
  windows: { label: "Windows", platform: "win32-x64", href: "/accuracy/" },
  macos: { label: "macOS", platform: "darwin-arm64", href: "/accuracy/macos/" },
  linux: { label: "Linux", platform: "linux-x64", href: "/accuracy/linux/" },
};
function platformNavigation(active) {
  return `<nav class="platforms" aria-label="Test platform">${Object.entries(systems)
    .map(
      ([key, { label, href }]) =>
        `<a href="${href}"${active === key ? ' aria-current="page"' : ""}>${label}</a>`,
    )
    .join("")}</nav>`;
}

function dates(runs) {
  const days = runs
    .flatMap((suites) =>
      Object.values(suites).map(({ started }) => {
        assert.equal(new Date(started).toISOString(), started);
        return started.slice(0, 10);
      }),
    )
    .sort();
  const format = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return [...new Set([days[0], days.at(-1)])]
    .map((day) => format.format(new Date(day)))
    .join(" – ");
}

// These are the case definitions described by the published methodology.
// A new case set needs a review of the accompanying explanations.
const historical = JSON.parse(
  readFileSync(new URL("../website/accuracy/readings.json", import.meta.url), "utf8"),
);
function rules(suites) {
  return Object.fromEntries(
    Object.entries(suites).map(([name, { caseSetVersion, rows }]) => [
      name,
      {
        caseSetVersion,
        rows: rows.map(({ id, checks }) => ({
          id,
          checks: checks?.map(({ observed, ...rule }) => {
            assert.notEqual(observed, undefined);
            return rule;
          }),
        })),
      },
    ]),
  );
}
const reviewedRules = rules(historical.suites);

export function buildAccuracyPages(template, snapshot, manifest) {
  assert.equal(snapshot.credit, "EBU test sequences © EBU");
  if (manifest?.releaseAssets) {
    assert.equal(
      manifest.metering,
      manifest.releaseAssets.metering,
      "Inconsistent metering attachment",
    );
  }
  if (!manifest?.metering) {
    const { environment, suites } = snapshot;
    assert.equal(environment.revision, "0f0ba7b777a776faa598e2d9b23d4e5856028155");
    assert.equal(environment.platform, "win32-x64");
    assert.equal(environment.node, "v24.22.3");
    assert.match(environment.rust, /^rustc 1\.100\.0 /);
    for (const name of ["official", "timing", "display"]) {
      assert.equal(suites[name].decoder, "ffmpeg-sidecar-7.1.5-r2");
    }
    assert.deepEqual(rules(suites), reviewedRules);
    return { report: renderPlatform(template, snapshot, "0.29.0") };
  }
  const { version, revision, runId, platforms } = snapshot;
  assert.equal(manifest.metering, "metering.json");
  assert.equal(snapshot.schemaVersion, 1);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(version, manifest.productVersion);
  assert.match(revision, /^[0-9a-f]{40}$/);
  assert.equal(revision, manifest.productSha);
  assert.match(runId, /^[1-9]\d*$/);
  assert.deepEqual(Object.keys(platforms).sort(), Object.keys(systems).sort());
  const pages = {};
  for (const [key, { platform }] of Object.entries(systems)) {
    const record = platforms[key];
    const { environment, reference, suites } = record;
    assert.deepEqual(
      [environment.version, environment.revision, environment.runId, environment.platform],
      [version, revision, runId, platform],
    );
    assert.match(environment.node, /^v\d+\.\d+\.\d+$/);
    assert.match(environment.rust, /^rustc \d+\.\d+\.\d+ /);
    assert.match(reference.ffmpeg, /^[a-zA-Z0-9][a-zA-Z0-9.+_~-]{0,95}$/);
    assert.deepEqual(reference.passed, [
      "compare_mono_reproduction_and_peaks_with_ffmpeg",
      "plvs_meters_agree_with_ffmpeg_ebur128",
    ]);
    assert.match(suites.official.decoder, /^ffmpeg-sidecar-[a-zA-Z0-9.+_-]+$/);
    assert.equal(suites.official.decoder, suites.timing.decoder);
    assert.equal(suites.official.decoder, suites.display.decoder);
    assert.deepEqual(rules(suites), reviewedRules, "Unreviewed measurement rules for " + key);
    pages[key] = renderPlatform(template, record, version, key);
  }
  return { report: pages.windows, additional: { macos: pages.macos, linux: pages.linux } };
}

if (import.meta.main) {
  const [file, productVersion, productSha] = process.argv.slice(2);
  const pages = buildAccuracyPages(
    readFileSync(new URL("../website/accuracy/template.html", import.meta.url), "utf8"),
    JSON.parse(readFileSync(file, "utf8")),
    { productVersion, productSha, metering: "metering.json" },
  );
  assert.ok(pages.report && pages.additional.macos && pages.additional.linux);
  console.log(productSha);
}
