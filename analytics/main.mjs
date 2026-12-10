import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { open, hour } from "./store.mjs";
import { collect, collectTraffic } from "./collector.mjs";
import { api } from "./api.mjs";
import { rotate } from "./backup.mjs";

process.umask(0o077);
const db = open("/data/analytics.db");
const file = "/data/owner-token";
if (!existsSync(file))
  writeFileSync(file, randomBytes(32).toString("hex") + "\n", { flag: "wx" });
api(db, readFileSync(file, "utf8").trim(), process.env.EVENTS === "on").listen(
  8787,
  "0.0.0.0",
);
async function tick() {
  for (const task of [collect, collectTraffic, () => rotate(db, "/data")]) {
    try {
      await task(db);
    } catch (e) {
      console.error(task.name, e.message);
    }
  }
  setTimeout(tick, hour - (Date.now() % hour));
}
tick();
