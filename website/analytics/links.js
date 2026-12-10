"use strict";
window.linkBuilder = (() => {
  let draft,
    request,
    revision = 0,
    qrReady = false;
  const paths = { h: "/", d: "/docs/", s: "/sharesets/" };
  const buttons = ["copyLink", "downloadQR", "saveLink"];
  const fields = [
    "destination",
    "source",
    "customSource",
    "campaign",
    "customCampaign",
    "contentTag",
  ];
  const message = (s) => {
    el("linkMessage").textContent = s;
  };
  function show(build) {
    el("builder").hidden = !build;
    el("overview").hidden = build;
    el("overviewTab").setAttribute("aria-pressed", String(!build));
    el("linksTab").setAttribute("aria-pressed", String(build));
  }
  function urlFor(row) {
    const url = new URL(paths[row.id[0]], "https://plvs.soundoer.com");
    for (const k of ["source", "campaign", "content", "id"])
      if (row[k] !== "-") url.searchParams.set("utm_" + k, row[k]);
    return url.href;
  }
  function idFor(destination) {
    return (
      destination +
      Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("")
    );
  }
  function value(key) {
    return el(key).value.trim().toLowerCase();
  }
  function read() {
    const source = value("source") || value("customSource"),
      campaign = value("campaign") || value("customCampaign"),
      content = value("contentTag") || "-";
    const plain = (s) => /^[a-z0-9_-]{1,48}$/.test(s) && s !== "-";
    if (
      !plain(source) ||
      !(
        campaign === "-" ||
        plain(campaign) ||
        /^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(campaign)
      ) ||
      !(content === "-" || plain(content))
    )
      return;
    return {
      id: draft.id,
      source,
      campaign,
      content,
      name:
        el("linkName").value.trim() ||
        [source, campaign, content]
          .filter((v) => v !== "-")
          .join(" · ")
          .slice(0, 100),
      notes: el("linkNotes").value.trim(),
    };
  }
  async function preview() {
    const seq = ++revision;
    const row = read();
    el("customLabel").hidden = !!value("source");
    el("campaignLabel").hidden = !!value("campaign");
    el("linkUrl").value = row ? urlFor(row) : "";
    el("qr").hidden = true;
    qrReady = false;
    for (const key of buttons) el(key).disabled = !row || key === "downloadQR";
    if (!row) {
      message("Check the public tags. Custom fields cannot be empty.");
      return;
    }
    message(
      draft.saved
        ? "This link is saved. Its public tags are locked."
        : "Save before sharing to track this link separately.",
    );
    try {
      const { default: make } = await import("./qr.js");
      if (seq !== revision) return;
      const code = make(0, "M");
      code.addData(urlFor(row));
      code.make();
      const n = code.getModuleCount(),
        canvas = el("qr"),
        size = 12;
      canvas.width = canvas.height = (n + 8) * size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "black";
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++)
          if (code.isDark(y, x))
            ctx.fillRect((x + 4) * size, (y + 4) * size, size, size);
      canvas.hidden = false;
      qrReady = true;
      el("downloadQR").disabled = false;
    } catch {
      if (seq === revision)
        message("QR code unavailable. You can still copy the link.");
    }
  }
  function edit(row) {
    draft = row
      ? { id: row.id, saved: true }
      : { id: idFor("h"), saved: false };
    el("destination").value = draft.id[0];
    for (const [name, custom] of [
      ["source", "customSource"],
      ["campaign", "customCampaign"],
    ]) {
      const select = el(name);
      if (row)
        select.value = Array.from(select.options).some(
          (option) => option.value === row[name],
        )
          ? row[name]
          : "";
      else select.selectedIndex = 0;
      el(custom).value = select.value ? "" : row?.[name] || "";
    }
    el("contentTag").value = row && row.content !== "-" ? row.content : "";
    el("linkName").value = row?.name || "";
    el("linkNotes").value = row?.notes || "";
    for (const key of fields) el(key).disabled = !!row;
    el("saveLink").textContent = row ? "Update Details" : "Save Link";
    preview();
  }
  async function copy(url) {
    try {
      await navigator.clipboard.writeText(url);
      message("Link copied.");
    } catch {
      el("linkUrl").select();
      message("Copy the selected URL manually.");
    }
  }
  function action(label, fn) {
    const button = document.createElement("button");
    button.textContent = label;
    button.onclick = fn;
    return button;
  }
  function list(rows) {
    const host = el("savedLinks");
    host.replaceChildren();
    if (!rows.length) host.textContent = "No saved links yet.";
    for (const row of rows) {
      const item = document.createElement("article");
      const info = document.createElement("div"),
        title = document.createElement("b"),
        details = document.createElement("p"),
        notes = document.createElement("span");
      title.textContent = row.name;
      notes.textContent = row.notes;
      details.textContent = [
        row.source,
        paths[row.id[0]],
        row.campaign,
        row.content,
        date(row.created).slice(0, 10),
      ]
        .filter((x) => x !== "-")
        .join(" · ");
      info.append(title, details, notes);
      const stats = document.createElement("b");
      stats.textContent =
        row.views +
        (row.views === 1 ? " view · " : " views · ") +
        row.clicks +
        (row.clicks === 1 ? " click" : " clicks");
      const controls = document.createElement("div");
      controls.className = "row";
      controls.append(
        action("Copy", async (e) => {
          try {
            await navigator.clipboard.writeText(urlFor(row));
            e.target.textContent = "Copied";
          } catch {
            edit(row);
            el("linkUrl").focus();
            el("linkUrl").select();
          }
        }),
        action("Open", () => {
          edit(row);
          el("builder").scrollIntoView();
        }),
        action("Delete", () => {
          if (
            confirm(
              "Delete “" +
                row.name +
                "” and its separate counts? Shared URLs will still work.",
            )
          )
            sync({ id: row.id, remove: true });
        }),
      );
      item.append(info, stats, controls);
      host.append(item);
    }
  }
  async function sync(change) {
    if (request || !token) return;
    const controller = (request = new AbortController());
    const seq = revision;
    el("builder").inert = true;
    try {
      const response = await fetch(
        "https://plvs-api.soundoer.com/analytics/links",
        {
          method: change ? "POST" : "GET",
          body: change ? JSON.stringify(change) : undefined,
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(15000),
          ]),
        },
      );
      if (!response.ok) throw Error(String(response.status));
      const rows = await response.json();
      if (controller.signal.aborted) return;
      list(rows);
      if (change && seq === revision) {
        if (change.id === draft.id) edit(rows.find((x) => x.id === change.id));
        message(change.remove ? "Link deleted." : "Link saved.");
      }
    } catch (error) {
      if (!controller.signal.aborted)
        message(
          error.message === "401"
            ? "Sign in again."
            : "Could not sync saved links. Refresh to check the result.",
        );
    } finally {
      if (request === controller) {
        request = null;
        el("builder").inert = false;
      }
    }
  }
  el("linksTab").onclick = () => {
    show(true);
    if (!draft) edit();
    sync();
  };
  el("overviewTab").onclick = () => show(false);
  el("newLink").onclick = () => edit();
  for (const key of fields)
    el(key).oninput = () => {
      draft.id = idFor(value("destination"));
      preview();
    };
  el("copyLink").onclick = () => copy(el("linkUrl").value);
  el("downloadQR").onclick = () => {
    if (!qrReady) return;
    const a = document.createElement("a");
    a.download = "PLVS-" + draft.id + ".png";
    a.href = el("qr").toDataURL("image/png");
    a.click();
  };
  el("saveLink").onclick = () => {
    const row = read();
    if (row) sync(row);
  };
  el("reloadLinks").onclick = () => sync();
  return {
    releases(rows) {
      const select = el("campaign"),
        choice = select.value;
      select.replaceChildren(
        ...rows.map(
          (r, i) => new Option(r.tag + (i ? "" : " (Latest)"), r.tag),
        ),
        new Option("No Campaign", "-"),
        new Option("Custom", ""),
      );
      if (draft) {
        const known = Array.from(select.options).some(
          (option) => option.value === choice,
        );
        select.value = known ? choice : "";
        if (!known) {
          el("customCampaign").value = choice;
          el("campaignLabel").hidden = false;
        }
      }
    },
    reset() {
      request?.abort();
      request = null;
      revision++;
      draft = null;
      qrReady = false;
      el("builder").inert = false;
      show(false);
      for (const node of el("builder").querySelectorAll(
        "input,textarea,select",
      ))
        node.value = "";
      el("campaign").replaceChildren();
      el("savedLinks").replaceChildren();
      el("qr").width = 0;
      message("");
    },
  };
})();
