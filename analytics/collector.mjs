import { snapshot, day } from "./store.mjs";
import { readFileSync, existsSync } from "node:fs";

async function github(path, token) {
  const res = await fetch(
    "https://api.github.com/repos/SounDoer/PLVS/" + path,
    {
      headers: {
        "User-Agent": "PLVS-release-analytics",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!res.ok) throw Error("GitHub HTTP " + res.status);
  return res.json();
}
export async function collect(db, get = github) {
  const rows = new Map();
  for (let page = 1; ; page++) {
    const batch = await get("releases?per_page=100&page=" + page);
    if (!Array.isArray(batch)) throw Error("Expected releases");
    for (const r of batch) rows.set(r.id, r);
    if (batch.length < 100) break;
  }
  if (!rows.size) throw Error("Empty response");
  const now = Date.now();
  snapshot(db, rows.values(), now);
  db.prepare("DELETE FROM events WHERE bucket<?").run(now - 90 * day);
  db.prepare("DELETE FROM link_counts WHERE bucket<?").run(now - 90 * day);
  db.prepare("DELETE FROM traffic WHERE at<?").run(now - 365 * day);
  console.log("Release snapshot", new Date(now).toISOString(), rows.size);
}
export async function collectTraffic(db, get = github) {
  const path = "/data/github-token";
  if (!existsSync(path)) return;
  const token = readFileSync(path, "utf8").trim();
  const now = Date.now();
  if (
    !token ||
    db
      .prepare("SELECT 1 FROM traffic WHERE at>? LIMIT 1")
      .get(now - day + 60000)
  )
    return;
  const data = {};
  for (const key of ["views", "popular/referrers", "popular/paths"])
    data[key.split("/").at(-1)] = await get("traffic/" + key, token);
  db.prepare("INSERT INTO traffic VALUES(?,?)").run(now, JSON.stringify(data));
}
