import { it, expect } from "vitest";
import {
  open,
  report,
  snapshot,
  hour,
  day,
  record,
} from "../analytics/store.mjs";
import { collect } from "../analytics/collector.mjs";
import { api } from "../analytics/api.mjs";

const start = Date.parse("2026-01-01T00:00Z");
const release = (n, id = 1) => ({
  id: 12,
  tag_name: "v1.0.0",
  published_at: new Date(start).toISOString(),
  assets: [
    { name: "setup.exe", id, download_count: n },
    { name: "latest.json", id: 2, download_count: 999 },
  ],
});
it("keeps manifests separate, marks discontinuities and never fills missing milestones", () => {
  const db = open(":memory:");
  snapshot(db, [release(7)], start + day);
  snapshot(db, [release(3, 3)], start + day * 7 + hour + 1);
  const r = report(db, start + day * 8);
  expect(r.active).toMatchObject({
    n: 3,
    d1: 7,
    d7: null,
    d30: null,
    changed: 1,
  });
  expect(r.assets).toHaveLength(2);
  expect(r.history.map((x) => x.n)).toEqual([7, 3]);
  expect(() => snapshot(db, [release(-1)], start + day * 9)).toThrow();
  expect(report(db, start + day * 10).history).toHaveLength(2);
  db.close();
});
it("discards a failed partial poll", async () => {
  const db = open(":memory:");
  await expect(
    collect(db, async (path) => {
      if (path.endsWith("=1")) return Array(100).fill(release(4));
      throw Error("timeout");
    }),
  ).rejects.toThrow("timeout");
  expect(report(db, start).releases).toEqual([]);
  db.close();
});
it("protects private data and aggregates only bounded events", async () => {
  const db = open(":memory:");
  snapshot(db, [release(10)], Date.now());
  const token = "a".repeat(64);
  const server = api(db, token, true);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/analytics/";
  try {
    const headers = { Origin: "https://plvs.soundoer.com" };
    expect((await fetch(base + "report", { headers })).status).toBe(401);
    const event = {
      tag: "v1.0.0",
      target: "mac",
      source: "bilibili",
      campaign: "demo",
      content: "part1",
    };
    const post = (body, h = headers) =>
      fetch(base + "events", { method: "POST", headers: h, body });
    expect((await post(JSON.stringify(event), {})).status).toBe(403);
    expect((await post("x".repeat(513))).status).toBe(413);
    expect(
      (await post(JSON.stringify({ ...event, content: "user@example.org" })))
        .status,
    ).toBe(400);
    expect((await post(JSON.stringify(event))).status).toBe(204);
    expect(record(db, event, Date.now())).toBe(true);
    const result = await fetch(base + "report", {
      headers: { ...headers, Authorization: "Bearer " + token },
    });
    expect((await result.json()).channels).toEqual([
      { ...event, tag: undefined, n: 2 },
    ]);
  } finally {
    server.close();
    db.close();
  }
});
