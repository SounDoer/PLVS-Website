# PLVS release analytics

The public Pages build contains the dashboard shell in website/analytics/ and no
private reports. Keep the service directory outside website/. Run the tests with
npm test from the repository root. The runtime uses Node 24 built-ins.

## Private deployment

Use rootless Docker Compose on the service host. Place the runtime .mjs files
and compose.yaml in ~/plvs-analytics/app/. Create the sibling private/ directory
with mode 0700. Never place keys or databases in the checkout, Pages output,
client scripts or URLs. From app/, run:

~~~sh
docker compose up -d
docker compose logs --tail 10
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/analytics/report
~~~

Expect 401. The only published port is host loopback. Restart the service after
updating bind-mounted modules. The application generates a random owner-token
file on first start. Read it only in a private SSH terminal and paste it into the
owner form over HTTPS. Sign out to clear the in-memory token and report.
To revoke it, move the file to a private quarantine location outside app/ and
restart the container. Confirm that the old token is refused, then securely
dispose of the old file. Never share a desktop GitHub credential with the host.

The optional private/github-token file enables repository traffic collection.
Use a dedicated fine-grained token limited to SounDoer/PLVS with read-only
Administration permission for the GitHub traffic endpoints. Restrict the file to
0600. Public release polling needs no credentials. Monitor the snapshot dates
and container logs for stale results and permission errors.

Configure a DNS A record for plvs-api.soundoer.com. On a systemd Caddy host,
review add-caddy-site.sh and run it with bash in preview mode. An administrator
can use --apply to install the validated block and reload. Confirm the HTTPS
report endpoint returns 401 without credentials and the existing hosts still
work. Keep access logging disabled for the analytics site. Protect the Pages
origin from untrusted scripts since it hosts the login form. The API checks
the owner token on every report request. CORS alone provides no authentication.

## Collection and privacy

The owner-only Link Builder stores a public promotion code and immutable tags
with an editable private name and notes. Save before sharing. Each new draft
gets a fresh code shared by all recipients. Counts span releases for 90 days.
Deleting a saved link clears its separate counts and metadata. The URL keeps
working and aggregate website history remains until normal expiry.
Documentation and Sharesets landing pages only report tagged builder visits.
Homepage links carry validated labels and the shared code in the URL. The
homepage suppresses the second landing event and reports package clicks.
Untagged follow-up navigation can lose attribution. No visitor storage is used.
The static build bundles qrcode-generator locally for offline PNG rendering.

- At startup and hourly, read all releases before writing one transaction.
  Stable desktop tags use vMAJOR.MINOR.PATCH. The first reading is a cumulative
  baseline. Comparisons use the first sample within one hour after the milestone.
  A changed asset set or falling counter interrupts the increment series.
  GitHub requests cannot establish completed installs or channel attribution.
- Repository traffic uses daily rolling 14-day reports. Do not sum overlapping
  windows. Keep the most recent year. The per-asset counter history is retained
  indefinitely. SQLite backups rotate daily with seven days on the same host.
  Verify a copy with PRAGMA integrity_check before restoring while stopped.
  These backups cannot recover from complete host loss.
- Website events default to off. Keep them off until the privacy review covers
  the deployed configuration and the public disclosure is ready. The renderer
  requires the reviewed Website Analytics heading with id release-analytics and
  the API hostname in the policy bundle. Older policy bundles omit the script.
  Set EVENTS=on in the deployment environment and recreate the service only
  when ready. To suspend ingestion, unset it and run docker compose up -d.
  Remove the script from the published build to stop browser requests as well.
- The homepage sends a view or download click without changing the package link.
  The request omits cookies and referrer. GPC and DNT suppress reporting.
  No visitor IDs, unique visitor estimates or cross-page attribution are used.
  URL tags are public. Use short ASCII labels with letters, digits, underscores
  and hyphens. Campaign also accepts a version such as v0.29.0. Never put personal
  data in tags. Unknown sources remain unknown.
- Only hourly counts by release, source, campaign, content and target enter SQLite.
  The public endpoint accepts up to 300 events per minute in aggregate and
  rejects bodies over 512 bytes. Events can be blocked or fabricated. It is a
  directional metric. Keep 90 days plus backup rotation. Review the proxy and
  host logging separately before enabling. The dashboard shows 30 days.
- Test direct download links with the API blocked. Never put a proxy, awaited
  request or redirect between the user and GitHub.
