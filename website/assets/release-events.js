// The renderer only loads this file with a matching reviewed policy.
(() => {
  if (
    location.origin !== "https://plvs.soundoer.com" ||
    !release ||
    navigator.globalPrivacyControl ||
    navigator.doNotTrack === "1"
  )
    return;
  const query = new URLSearchParams(location.search);
  function field(key, fallback) {
    const value = query.get("utm_" + key);
    if (key === "campaign" && /^v\d{1,6}\.\d{1,6}\.\d{1,6}$/i.test(value || ""))
      return value.toLowerCase();
    return /^[a-z0-9_-]{1,48}$/i.test(value || "")
      ? value.toLowerCase()
      : fallback;
  }
  function referral() {
    try {
      const host = new URL(document.referrer).hostname;
      for (const site of [
        "google.com",
        "github.com",
        "bilibili.com",
        "youtube.com",
        "zhihu.com",
        "feishu.cn",
        "weixin.qq.com",
        "bing.com",
      ]) {
        if (host === site || host.endsWith("." + site))
          return site.split(".")[0];
      }
    } catch {}
    return "unknown";
  }
  const base = {
    tag: release.tag,
    source: field("source", referral()),
    campaign: field("campaign", "-"),
    content: field("content", "-"),
  };
  function send(target) {
    try {
      void fetch("https://plvs-api.soundoer.com/analytics/events", {
        method: "POST",
        body: JSON.stringify({ ...base, target }),
        keepalive: true,
        referrerPolicy: "no-referrer",
        credentials: "omit",
        redirect: "error",
      }).catch(() => {});
    } catch {}
  }
  function click(event) {
    const link = event.target.closest?.("a[href]");
    if (!link) return;
    const target = Object.keys(release.urls).find(
      (k) => release.urls[k] === link.href,
    );
    if (target) send(target);
  }
  document.addEventListener("click", click, { passive: true });
  document.addEventListener(
    "auxclick",
    (event) => {
      if (event.button === 1) click(event);
    },
    { passive: true },
  );
  send("visit");
})();
