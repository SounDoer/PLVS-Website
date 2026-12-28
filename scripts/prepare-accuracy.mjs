// Offline reconstruction of the legacy snapshot only. Releases use the product attachment.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";

const suites = ["core", "official", "timing", "analysis", "display"];
const files = process.argv.slice(2);
assert.equal(
  files.length,
  suites.length,
  "Expected core, official, timing, analysis and display JSON in order",
);

const snapshot = { credit: "EBU test sequences © EBU", suites: {} };
for (const [index, file] of files.entries()) {
  const report = JSON.parse(await readFile(file, "utf8"));
  const { revision, platform, node, rust, suite, started, caseSetVersion, decoder, rows, totals } =
    report;
  assert.equal(report.schemaVersion, 1);
  assert.equal(revision, "0f0ba7b777a776faa598e2d9b23d4e5856028155");
  assert.equal(report.dirty, false);
  assert.equal(totals.blocked, 0);
  assert.equal(totals.fail, 0);
  assert.equal(totals.failedComparisons, 0);
  assert.equal(report.status, "pass");
  assert.equal(suite, suites[index]);
  const environment = { revision, platform, node, rust };
  snapshot.environment ??= environment;
  assert.deepEqual(environment, snapshot.environment);
  assert.deepEqual(
    rows.map((row) => row.id),
    report.selected,
  );
  assert.equal(new Set(report.selected).size, rows.length);
  assert.equal(rows.filter((row) => row.status === "pass").length, totals.pass);
  assert.equal(rows.length, totals.pass + totals["observed only"]);
  assert.equal(rows.flatMap((row) => row.checks).length, totals.comparisons);

  snapshot.suites[suite] = {
    started,
    caseSetVersion,
    decoder,
    rows: rows.map(({ id, status, checks, integratedLufs, input }) => {
      if (suite === "official") {
        assert.ok(input.durationMs > 0);
        assert.equal(input.durationMs, input.decodedDurationMs);
      }
      if (status === "observed only") {
        assert.equal(suite, "official");
        assert.equal(checks.length, 0);
        assert.ok(Number.isFinite(integratedLufs));
        return { id, integratedLufs };
      }
      assert.equal(status, "pass");
      assert.ok(checks.length);
      return {
        id,
        checks: checks.map(({ metric, unit, expected, min, max, finite, observed, status }) => {
          assert.equal(status, "pass");
          return { metric, unit, expected, min, max, finite, observed };
        }),
      };
    }),
  };
}

// Keep one comparison per line so changes remain reviewable.
const output = JSON.stringify(snapshot, null, 2).replace(/\{\s+"metric":[^{}]+\}/g, (check) =>
  JSON.stringify(JSON.parse(check)),
);
assert.doesNotMatch(output, /[a-z]:[\\/]|\\\\|\/Users\/|\/home\/|\.wav|\.zip|notebook|@\w+\./i);
await writeFile("website/accuracy/readings.json", output + "\n");
