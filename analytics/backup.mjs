import { backup } from "node:sqlite";
import { existsSync, readdirSync, renameSync, unlinkSync } from "node:fs";
import { day } from "./store.mjs";

// Keep one consistent snapshot per UTC day, outside the static site.
export async function rotate(db, dir, now = Date.now()) {
  const name =
    dir + "/backup-" + new Date(now).toISOString().slice(0, 10) + ".db";
  if (!existsSync(name)) {
    await backup(db, name + ".partial");
    renameSync(name + ".partial", name);
  }
  for (const file of readdirSync(dir)) {
    const match = /^backup-(\d{4}-\d{2}-\d{2})\.db$/.exec(file);
    if (match && Date.parse(match[1]) <= now - 7 * day)
      unlinkSync(dir + "/" + file);
  }
}
