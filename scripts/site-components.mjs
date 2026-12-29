export const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// Each renderer has already escaped its title. Reuse it without parsing or
// serializing the body, which can contain reviewed HTML and inline scripts.
export function withSiteBrand(html) {
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  if (!title || !html.includes("</head>")) throw new Error("Missing page title or head");
  const image = "https://plvs.soundoer.com/assets/landing-hero.png";
  const alt = "PLVS monitoring a 7.1.4 mix in real time";
  return html.replace("</head>", () => `  <link rel="icon" type="image/svg+xml" href="/assets/app-icon.svg" />
    <link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png" />
    <meta property="og:site_name" content="PLVS" />
    <meta property="og:title" content="${title.replaceAll('"', "&quot;")}" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:alt" content="${alt}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${image}" />
    <meta name="twitter:image:alt" content="${alt}" />
  </head>`);
}

export function siteNavigation(active = "sharesets") {
  const links = [
    ["sharesets", "/sharesets/", "Sharesets"],
    ["docs", "/docs/", "Docs"],
    ["github", "https://github.com/SounDoer/PLVS", "GitHub"],
  ];
  return `<nav class="site-nav" aria-label="Primary" data-site-navigation>
    <a class="site-brand" href="/" aria-label="PLVS home"><img src="/assets/app-icon.svg" alt="" /></a>
    <div class="site-nav-links" id="site-nav-links">${links.map(([id, href, label]) => `<a href="${href}"${id === active ? ' aria-current="page"' : ""}${id === "github" ? ' target="_blank" rel="noopener"' : ""}>${label}</a>`).join("")}</div>
    <div class="site-nav-actions"><a class="site-download" href="/#download">Download</a><button type="button" class="site-menu" aria-label="menu" aria-controls="site-nav-links" aria-expanded="false" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path class="menu-bars" d="M4 6h16M4 12h16M4 18h16"/><path class="menu-close" d="m6 6 12 12M6 18 18 6"/></svg></button></div>
  </nav>`;
}

export function pageNavigation(active) {
  return siteNavigation(active).replace(
    '<a href="/sharesets/">Sharesets</a>',
    '<!-- SHARESETS_NAV_START --><a href="/sharesets/">Sharesets</a><!-- SHARESETS_NAV_END -->',
  );
}

export function resourceCard({
  attributes,
  href,
  title,
  family,
  author,
  summary,
  tags,
  image,
  profile,
  stats,
  hidden,
}) {
  const visibleTags = tags.length > 3 ? tags.slice(0, 2) : tags;
  const hiddenTags = tags.slice(visibleTags.length);
  return `<a class="resource-card card" href="${escapeHtml(href)}"${hidden ? " hidden" : ""} ${Object.entries(
    attributes,
  )
    .map(([key, value]) => `data-${key}="${escapeHtml(value)}"`)
    .join(" ")}>
    ${profile ? profilePreview(profile, stats) : image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy" />` : `<div class="resource-placeholder">${escapeHtml(family)}</div>`}
    <div class="card-body"><div class="card-meta"><span>${escapeHtml(family)}</span><span>By ${escapeHtml(author)}</span></div>
    <h2>${escapeHtml(title)}</h2><p>${escapeHtml(summary)}</p>
    <div class="card-tags" title="${escapeHtml(tags.join(", "))}">${visibleTags.map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}${hiddenTags.length ? `<span class="tag tag-overflow" aria-label="${hiddenTags.length} more tags: ${escapeHtml(hiddenTags.join(", "))}">+${hiddenTags.length}</span>` : ""}</div></div>
  </a>`;
}

const profileNumber = (value) => escapeHtml(String(value).replace("-", "−"));
const ruleLabel = (rule, stats) => stats[rule.metricId]?.label ?? rule.metricId;
const ruleText = (rule, stats) => {
  const severity = rule.severity === "warn" ? "Warn" : "Fail";
  return `${escapeHtml(rule.op)} ${profileNumber(rule.value)} ${escapeHtml(stats[rule.metricId]?.unit ?? "")} → <span class="profile-rule-severity profile-rule-severity-${rule.severity}">${severity}</span>`;
};

function ruleRows(rules, stats) {
  const groups = new Map();
  for (const rule of rules) {
    if (!groups.has(rule.metricId)) groups.set(rule.metricId, []);
    groups.get(rule.metricId).push(rule);
  }
  return [...groups.values()]
    .map(
      (group) =>
        `<div><dt>${escapeHtml(ruleLabel(group[0], stats))}</dt><dd>${group.map((rule) => `<span>${ruleText(rule, stats)}</span>`).join("")}</dd></div>`,
    )
    .join("");
}

export function profilePreview(profile, stats, detail = false) {
  const remaining = Math.max(0, profile.rules.length - 3);
  const reference =
    profile.referenceLufs == null
      ? "Not Set"
      : `${profileNumber(profile.referenceLufs)} LUFS`;
  return `<div class="profile-preview${detail ? " profile-preview-detail" : ""}" aria-label="Profile rule summary">
    <div class="profile-reference"><span>Reference Loudness</span><strong>${reference}</strong></div>
    <div class="profile-preview-summary">
      <dl class="profile-preview-rules">${ruleRows(profile.rules.slice(0, 3), stats)}</dl>
      ${profile.rules.length ? "" : `<p class="profile-preview-note">No rules configured.</p>`}
      ${remaining ? `<p class="profile-preview-note">${detail ? `<a href="#profile-details">${remaining} more ${remaining === 1 ? "rule" : "rules"} · View Details</a>` : `${remaining} more ${remaining === 1 ? "rule" : "rules"}`}</p>` : ""}
    </div>
  </div>`;
}

export function profileDetails(profile, stats) {
  if (!profile) return "";
  return `<dl class="profile-rule-details"><div><dt>Reference Loudness</dt><dd>${profile.referenceLufs == null ? "Not Set" : `${profileNumber(profile.referenceLufs)} LUFS`}</dd></div>${ruleRows(profile.rules, stats)}</dl>`;
}
