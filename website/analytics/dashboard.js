"use strict";
const el = (id) => document.getElementById(id);
let token = "",
  current;
const date = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
const labels = {
  mac: "macOS",
  winInstall: "Windows",
  winPortable: "Portable ZIP",
  linux: "Linux",
  updater: "Update archive",
  manifest: "Manifest",
  other: "Other",
  visit: "View",
};
function table(id, headers, rows, empty = "No observations yet.") {
  const parent = el(id);
  parent.replaceChildren();
  if (!rows.length) {
    parent.textContent = empty;
    return;
  }
  const t = document.createElement("table");
  const head = t.createTHead().insertRow();
  for (const name of headers) {
    const th = document.createElement("th");
    th.textContent = name;
    head.append(th);
  }
  const body = t.createTBody();
  for (const values of rows) {
    const tr = body.insertRow();
    values.forEach((value, i) => {
      const cell = tr.insertCell();
      cell.dataset.label = headers[i];
      cell.textContent = value ?? "—";
    });
  }
  parent.append(t);
}
function trend(rows) {
  const host = el("trend");
  host.replaceChildren();
  if (rows.length < 2) return;
  const min = Math.min(...rows.map((x) => x.n)),
    max = Math.max(...rows.map((x) => x.n));
  const first = rows[0].at,
    last = rows.at(-1).at;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 600 96");
  svg.setAttribute("preserveAspectRatio", "none");
  const line = document.createElementNS(svg.namespaceURI, "path");
  line.setAttribute(
    "d",
    rows
      .map((x, i) => {
        const gap = !i || x.changed || x.at - rows[i - 1].at > 5400000;
        const y = max === min ? 48 : 90 - (84 * (x.n - min)) / (max - min);
        return (
          (gap ? "M" : "L") + (600 * (x.at - first)) / (last - first) + " " + y
        );
      })
      .join(" "),
  );
  svg.append(line);
  const caption = document.createElement("p");
  caption.textContent =
    date(first) +
    " → " +
    date(last) +
    " UTC · " +
    min +
    "–" +
    max +
    " downloads";
  host.append(svg, caption);
}
function render(r) {
  if (!r.active) throw Error("empty");
  el("version").replaceChildren(
    ...r.releases.map((x) => new Option(x.tag, x.tag)),
  );
  el("version").value = r.active.tag;
  window.linkBuilder?.releases(r.releases);
  el("updated").textContent =
    "Published " +
    date(r.active.published) +
    " UTC · Last sample " +
    date(r.active.at) +
    " UTC" +
    (Date.now() - r.active.at > 7200000 ? " · Collection delayed" : "");
  el("count").textContent = r.active.n.toLocaleString();
  trend(r.history);
  table(
    "files",
    ["File", "Type", "Requests"],
    r.assets.map((x) => [x.name, labels[x.kind], x.n]),
  );
  table(
    "history",
    ["Observed (UTC)", "Total", "Change"],
    r.history
      .map((x, i, a) => {
        const p = a[i - 1];
        return [
          date(x.at),
          x.n,
          x.changed
            ? "Asset change"
            : !p
              ? null
              : x.at - p.at > 5400000
                ? "Gap"
                : "+" + (x.n - p.n),
        ];
      })
      .reverse(),
  );
  table(
    "versions",
    ["Release", "Published (UTC)", "24h", "7d", "30d", "Latest"],
    r.releases.map((x) => [
      x.tag + (x.changed ? " *" : ""),
      date(x.published),
      x.d1,
      x.d7,
      x.d30,
      x.n,
    ]),
  );
  table(
    "channels",
    ["Source", "Campaign", "Content", "Event", "Count"],
    r.channels
      .slice(0, 500)
      .map((x) => [x.source, x.campaign, x.content, labels[x.target], x.n]),
    "No website events recorded for this release.",
  );
  if (r.channels.length > 500)
    el("channels").prepend("Showing the 500 largest groups.");
  el("trafficNote").textContent = r.traffic
    ? "14-day repository totals as of " +
      date(r.traffic.at) +
      " UTC · " +
      r.traffic.views.count +
      " views · " +
      r.traffic.views.uniques +
      " unique visitors"
    : "No authenticated GitHub Traffic snapshot available.";
  table(
    "traffic",
    ["Referrer", "Views", "Unique"],
    (r.traffic?.referrers ?? []).map((x) => [x.referrer, x.count, x.uniques]),
    "",
  );
  table(
    "paths",
    ["Path", "Views", "Unique"],
    (r.traffic?.paths ?? []).map((x) => [x.path, x.count, x.uniques]),
    "",
  );
}
function logout() {
  window.linkBuilder?.reset();
  current?.abort();
  token = "";
  el("token").value = "";
  el("reports").hidden = el("exit").hidden = true;
  el("login").hidden = false;
  for (const id of [
    "files",
    "history",
    "trend",
    "versions",
    "channels",
    "traffic",
    "paths",
    "updated",
    "count",
    "version",
    "trafficNote",
    "status",
  ])
    el(id).replaceChildren();
}
async function load(tag = "") {
  current?.abort();
  const controller = (current = new AbortController());
  el("status").textContent = "Loading release data…";
  try {
    const res = await fetch(
      "https://plvs-api.soundoer.com/analytics/report?tag=" +
        encodeURIComponent(tag),
      {
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(15000),
        ]),
        cache: "no-store",
        redirect: "error",
        credentials: "omit",
        headers: { Authorization: "Bearer " + token },
      },
    );
    if (!res.ok) throw Error(String(res.status));
    const data = await res.json();
    if (controller.signal.aborted) return;
    render(data);
    el("reports").hidden = el("exit").hidden = false;
    el("login").hidden = true;
    el("status").textContent = "";
  } catch (e) {
    if (controller.signal.aborted) return;
    logout();
    el("status").textContent =
      e.message === "401"
        ? "Invalid owner token."
        : e.message === "empty"
          ? "Waiting for the first snapshot."
          : "Report unavailable. Check the API connection and try again.";
  }
}
el("login").onsubmit = (e) => {
  e.preventDefault();
  token = el("token").value.trim();
  el("token").value = "";
  load();
};
el("version").onchange = el("refresh").onclick = () =>
  load(el("version").value);
el("exit").onclick = logout;
window.addEventListener("pagehide", logout);
