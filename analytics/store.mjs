import { DatabaseSync } from "node:sqlite";

export const hour = 3600000;
export const day = 24 * hour;
export const packages = ["winInstall", "winPortable", "mac", "linux"];
export function kind(name) {
  if (/^latest.*\.json$/i.test(name)) return "manifest";
  if (/\.app\.tar\.gz$/i.test(name)) return "updater";
  if (/\.dmg$/i.test(name)) return "mac";
  if (/\.deb$/i.test(name)) return "linux";
  if (/\.exe$/i.test(name)) return "winInstall";
  if (/\.zip$/i.test(name)) return "winPortable";
  return "other";
}

export function open(path) {
  const db = new DatabaseSync(path);
  db.exec(`
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS releases(id INTEGER PRIMARY KEY,tag TEXT,published INTEGER);
 CREATE TABLE IF NOT EXISTS assets(id INTEGER PRIMARY KEY,rid INTEGER,name TEXT,kind TEXT);
 CREATE INDEX IF NOT EXISTS assets_release ON assets(rid);
 CREATE TABLE IF NOT EXISTS samples(at INTEGER,asset INTEGER,n INTEGER,PRIMARY KEY(asset,at)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS totals(rid INTEGER,at INTEGER,n INTEGER,changed INTEGER,PRIMARY KEY(rid,at)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS traffic(at INTEGER PRIMARY KEY,body TEXT);
 CREATE TABLE IF NOT EXISTS links(id TEXT PRIMARY KEY,created INTEGER,name TEXT,notes TEXT,source TEXT,campaign TEXT,content TEXT);
 CREATE TABLE IF NOT EXISTS link_counts(id TEXT,bucket INTEGER,target TEXT,n INTEGER,
 PRIMARY KEY(id,bucket,target)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS events(bucket INTEGER,tag TEXT,source TEXT,campaign TEXT,content TEXT,target TEXT,n INTEGER,
 PRIMARY KEY(bucket,tag,source,campaign,content,target)) WITHOUT ROWID;`);
  return db;
}

export function snapshot(db, rows, at) {
  const release = db.prepare("INSERT OR REPLACE INTO releases VALUES(?,?,?)");
  const asset = db.prepare("INSERT OR REPLACE INTO assets VALUES(?,?,?,?)");
  const sample = db.prepare("INSERT INTO samples VALUES(?,?,?)");
  const previous = db.prepare(
    "SELECT at FROM totals WHERE rid=? ORDER BY at DESC LIMIT 1",
  );
  const prior = db.prepare(
    "SELECT asset,n FROM samples JOIN assets ON asset=id WHERE rid=? AND at=?",
  );
  const total = db.prepare("INSERT INTO totals VALUES(?,?,?,?)");
  db.exec("BEGIN");
  try {
    for (const r of rows) {
      if (r.draft || r.prerelease || !/^v\d+\.\d+\.\d+$/.test(r.tag_name))
        continue;
      const published = Date.parse(r.published_at);
      if (!Number.isFinite(published) || !Number.isSafeInteger(r.id))
        throw Error("Invalid release");
      release.run(r.id, r.tag_name, published);
      const last = previous.get(r.id);
      const old = new Map(
        last ? prior.all(r.id, last.at).map((a) => [a.asset, a.n]) : [],
      );
      let n = 0,
        changed = false;
      for (const a of r.assets) {
        const k = kind(a.name);
        if (
          !Number.isSafeInteger(a.id) ||
          !Number.isSafeInteger(a.download_count) ||
          a.download_count < 0
        )
          throw Error("Invalid asset");
        if (last && (!old.has(a.id) || old.get(a.id) > a.download_count))
          changed = true;
        old.delete(a.id);
        asset.run(a.id, r.id, a.name, k);
        sample.run(at, a.id, a.download_count);
        if (packages.includes(k) || k === "updater") n += a.download_count;
      }
      total.run(r.id, at, n, Number(changed || old.size > 0));
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function report(db, now, tag) {
  const releases = db
    .prepare(
      `WITH latest AS (SELECT rid,max(at) at FROM totals GROUP BY rid)
 SELECT id,tag,published,t.at,t.n,
 (SELECT max(changed) FROM totals WHERE rid=id) changed,
 ${[1, 7, 30].map((d) => `(SELECT n FROM totals WHERE rid=id AND at BETWEEN published+${d * day} AND published+${d * day + hour} ORDER BY at LIMIT 1) d${d}`).join(",")}
 FROM releases JOIN latest ON rid=id JOIN totals t USING(rid,at) ORDER BY published DESC`,
    )
    .all();
  const active = tag ? releases.find((r) => r.tag === tag) : releases[0];
  const traffic = db
    .prepare("SELECT at,body FROM traffic ORDER BY at DESC LIMIT 1")
    .get();
  if (!active) return { releases };
  const assets = db
    .prepare(
      "SELECT name,kind,n FROM assets JOIN samples ON id=asset WHERE rid=? AND at=? ORDER BY n DESC",
    )
    .all(active.id, active.at);
  const history = db
    .prepare(
      "SELECT at,n,changed FROM totals WHERE rid=? ORDER BY at DESC LIMIT 744",
    )
    .all(active.id)
    .reverse();
  const channels = db
    .prepare(
      `SELECT source,campaign,content,target,sum(n) n FROM events WHERE tag=? AND bucket>=?
 GROUP BY source,campaign,content,target ORDER BY n DESC LIMIT 501`,
    )
    .all(active.tag, Math.floor(now / hour) * hour - 719 * hour);
  return {
    releases,
    active,
    assets,
    history,
    channels,
    traffic: traffic && { at: traffic.at, ...JSON.parse(traffic.body) },
  };
}

export function record(db, event, now) {
  if (!event || typeof event !== "object") return false;
  const { tag, source, campaign, content, target } = event;
  if (
    ![source, content].every(
      (s) => typeof s === "string" && /^[a-z0-9_-]{1,48}$/i.test(s),
    ) ||
    typeof campaign !== "string" ||
    !/^(?:[a-z0-9_-]{1,48}|v\d{1,6}\.\d{1,6}\.\d{1,6})$/i.test(campaign) ||
    typeof tag !== "string" ||
    !/^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(tag) ||
    !["visit", ...packages].includes(target) ||
    !db.prepare("SELECT 1 FROM releases WHERE tag=?").get(tag)
  )
    return false;
  const bucket = Math.floor(now / hour) * hour;
  const id = event.link;
  if (id !== undefined) {
    if (typeof id !== "string" || !linkPattern.test(id)) return false;
    db.prepare(
      `INSERT INTO link_counts
      SELECT id,?,?,1 FROM links WHERE id=? AND source=? AND campaign=? AND content=?
      ON CONFLICT DO UPDATE SET n=n+1`,
    ).run(bucket, target, id, source, campaign, content);
  }
  db.prepare(
    `INSERT INTO events VALUES(?,?,?,?,?,?,1)
 ON CONFLICT DO UPDATE SET n=n+1`,
  ).run(Math.floor(now / hour) * hour, tag, source, campaign, content, target);
  return true;
}

const linkPattern = /^[hds][a-f0-9]{16}$/;
export function listLinks(db, now) {
  return db
    .prepare(
      `SELECT l.*,coalesce(sum(CASE WHEN c.target='visit' THEN c.n ELSE 0 END),0) views,
    coalesce(sum(CASE WHEN c.target!='visit' THEN c.n ELSE 0 END),0) clicks
    FROM links l LEFT JOIN link_counts c ON c.id=l.id AND c.bucket>=?
    GROUP BY l.id ORDER BY l.created DESC`,
    )
    .all(Math.floor(now / hour) * hour - 2159 * hour);
}
export function saveLink(db, input, now) {
  if (!input || typeof input.id !== "string" || !linkPattern.test(input.id))
    return 400;
  const { id, name, notes, source, campaign, content } = input;
  if (input.remove === true) {
    db.exec("BEGIN");
    try {
      db.prepare("DELETE FROM link_counts WHERE id=?").run(id);
      db.prepare("DELETE FROM links WHERE id=?").run(id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return 200;
  }
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 100 ||
    typeof notes !== "string" ||
    notes.length > 500 ||
    ![source, content].every(
      (x) => typeof x === "string" && /^[a-z0-9_-]{1,48}$/.test(x),
    ) ||
    typeof campaign !== "string" ||
    !/^(?:[a-z0-9_-]{1,48}|v\d{1,6}\.\d{1,6}\.\d{1,6})$/.test(campaign)
  )
    return 400;
  const result = db
    .prepare(
      `INSERT INTO links VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,notes=excluded.notes
    WHERE source=excluded.source AND campaign=excluded.campaign AND content=excluded.content`,
    )
    .run(id, now, name.trim(), notes.trim(), source, campaign, content);
  return result.changes ? 200 : 409;
}
