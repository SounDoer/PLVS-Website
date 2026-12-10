import { it, expect, vi } from "vitest";
import {
  open,
  record,
  saveLink,
  listLinks,
  day,
  snapshot,
} from "../analytics/store.mjs";
import { api } from "../analytics/api.mjs";
import { JSDOM } from "jsdom";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const link = {
  id: "d0123456789abcdef",
  source: "studio",
  campaign: "v0.28.2",
  content: "-",
  name: "第一期",
  notes: "private",
};
it("isolates links, persists through restart, and never rewrites an existing URL", () => {
  const dir = mkdtempSync(join(tmpdir(), "plvs-links-"));
  const path = join(dir, "db");
  const now = Date.now();
  let db = open(path);
  try {
    snapshot(
      db,
      [{ id: 1, published_at: "2026-01-01", tag_name: "v1.0.0", assets: [] }],
      now,
    );
    expect(saveLink(db, link, now)).toBe(200);
    expect(saveLink(db, { ...link, id: "s0123456789abcdef" }, now + 1)).toBe(
      200,
    );
    const event = { ...link, link: link.id, tag: "v1.0.0", target: "visit" };
    expect(record(db, event, now)).toBe(true);
    record(db, { ...event, target: "linux" }, now);
    record(db, { ...event, source: "other" }, now);
    db.close();
    db = open(path);
    expect(saveLink(db, { ...link, source: "other" }, now)).toBe(409);
    expect(saveLink(db, { ...link, name: "Edited" }, now)).toBe(200);
    expect(listLinks(db, now)).toMatchObject([
      { views: 0, clicks: 0 },
      { name: "Edited", views: 1, clicks: 1 },
    ]);
    expect(listLinks(db, now + 91 * day)[1].views).toBe(0);
    saveLink(db, { id: link.id, remove: true }, now);
    expect(listLinks(db, now)).toHaveLength(1);
    expect(db.prepare("SELECT count(*) n FROM link_counts").get().n).toBe(0);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
it("requires owner credentials for reading, saving and deleting links", async () => {
  const db = open(":memory:"),
    secret = "b".repeat(64),
    server = api(db, secret, true);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port + "/analytics/links";
  const auth = { Authorization: "Bearer " + secret };
  try {
    expect((await fetch(url)).status).toBe(401);
    const write = (row, headers) =>
      fetch(url, { headers, body: JSON.stringify(row), method: "POST" });
    expect((await write(link)).status).toBe(401);
    expect((await write({ ...link, source: "../" }, auth)).status).toBe(400);
    expect((await write(link, auth)).status).toBe(200);
    expect((await write({ ...link, remove: true })).status).toBe(401);
    expect(await (await fetch(url, { headers: auth })).json()).toMatchObject([
      link,
    ]);
  } finally {
    server.close();
    db.close();
  }
});
const script = readFileSync("website/assets/release-events.js", "utf8");
it.each(["docs", "sharesets"])(
  "counts one %s landing and attributes the following package click",
  (dir) => {
    const id = dir[0] + link.id.slice(1);
    const fetch = vi.fn(async () => ({}));
    const site = "https://plvs.soundoer.com";
    const landing = new JSDOM(
      `<a href="/#download">Download</a><script data-tag="v1.0.0" data-destination="${dir[0]}">${script}</script>`,
      {
        runScripts: "dangerously",
        url:
          site + "/" + dir + "/?utm_id=" + id + "&utm_source=studio&private=no",
        beforeParse(w) {
          w.fetch = fetch;
        },
      },
    );
    const href = landing.window.document.querySelector("a").href;
    expect(href).toContain("utm_id=" + id);
    expect(href).not.toContain("private");
    expect(href.endsWith("#download")).toBe(true);
    const home = new JSDOM('<a href="https://github.com/file">Test</a>', {
      runScripts: "outside-only",
      url: href,
    });
    home.window.fetch = fetch;
    home.window.eval(
      'const release={tag:"v1.0.0",urls:{mac:"https://github.com/file"}};' +
        script,
    );
    home.window.document
      .querySelector("a")
      .dispatchEvent(new home.window.Event("click", { bubbles: true }));
    expect(
      fetch.mock.calls.map(([, opts]) => JSON.parse(opts.body)),
    ).toMatchObject([
      { link: id, target: "visit" },
      { link: id, target: "mac" },
    ]);
    landing.window.close();
    home.window.close();
  },
);
