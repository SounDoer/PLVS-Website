import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { record, report, listLinks, saveLink } from "./store.mjs";

const origin = "https://plvs.soundoer.com";
export function api(db, secret, enabled = false) {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw Error("Invalid owner token");
  let window = -1,
    remaining = 0;
  return createServer(
    { requestTimeout: 10000, headersTimeout: 8000 },
    async (req, res) => {
      const send = (code, data) => {
        res.writeHead(code);
        res.end(data ? JSON.stringify(data) : undefined);
      };
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json");
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (req.headers.origin && req.headers.origin !== origin) return send(403);
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST");
      if (req.method === "OPTIONS") return send(204);
      try {
        const url = new URL(req.url, "http://localhost");
        const links =
          req.url === "/analytics/links" &&
          ["GET", "POST"].includes(req.method);
        if (
          links ||
          (req.method === "GET" && url.pathname === "/analytics/report")
        ) {
          const auth = Buffer.from(req.headers.authorization || "");
          const expected = Buffer.from("Bearer " + secret);
          if (
            auth.length !== expected.length ||
            !timingSafeEqual(auth, expected)
          )
            return send(401);
          if (links) {
            if (req.method === "POST") {
              const body = [];
              let size = 0;
              for await (const chunk of req) {
                size += chunk.length;
                if (size > 8192) return send(413);
                body.push(chunk);
              }
              const status = saveLink(
                db,
                JSON.parse(Buffer.concat(body).toString()),
                Date.now(),
              );
              if (status !== 200) return send(status);
            }
            return send(200, listLinks(db, Date.now()));
          }
          return send(200, report(db, Date.now(), url.searchParams.get("tag")));
        }
        if (
          enabled &&
          req.method === "POST" &&
          req.url === "/analytics/events"
        ) {
          if (
            req.headers.origin !== origin ||
            !/^text\/plain(;|$)/i.test(req.headers["content-type"] || "")
          )
            return send(403);
          const minute = Math.floor(Date.now() / 60000);
          if (minute !== window) {
            window = minute;
            remaining = 300;
          }
          if (--remaining < 0) return send(429);
          let size = 0;
          const body = [];
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 512) return send(413);
            body.push(chunk);
          }
          const event = JSON.parse(Buffer.concat(body).toString());
          return send(record(db, event, Date.now()) ? 204 : 400);
        }
        send(404);
      } catch (e) {
        send(e instanceof SyntaxError ? 400 : 500);
      }
    },
  );
}
