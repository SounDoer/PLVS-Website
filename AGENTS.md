# AGENTS.md — PLVS Website

This repository owns presentation for the PLVS website. Run
`npm run check -- <input-directory>` before pushing. Use the PLVS exporter to produce inputs
from exact source commits. CI uses its pinned reference to make builds reproducible.

Write documentation, comments and commits in English. Use scoped Conventional Commits.

## Working in a shared checkout

- Before editing and again before committing, check the repository root, branch, status,
  staged and unstaged diffs, and untracked files. Re-read shared files before patching.
  Stage and commit only your own hunks. Review the staged diff before committing.
- Never overwrite, revert, unstage or clean up another session's work without explicit approval.
  For temporary copies, resolve the destination in the shell doing the work, including WSL.
  Use an explicit, separate directory. Verify the actual path before extracting, writing or
  deleting. Stop if it is unexpected or points at the live checkout.

## Presentation and publication

- Before visual changes, follow the [design review workflow](DESIGN.md#review-workflow).
  Reuse site tokens. Check real generated pages on desktop and mobile, including keyboard focus.
- Keep user guide changes, policy wording and review records, and Sharesets validation in PLVS.
- Keep public URLs and download and preview paths stable. Treat published Sharesets payloads and
  previews as immutable.
- Keep the site renderer independent of PLVS application modules. Add needed product facts to the
  input contract at their source.
- A push does not authorize deployment. For an authorized [publication](README.md#publish),
  verify push CI on the exact Website commit and follow the Desktop `plvs-website-publish` skill.
  The PLVS production workflow owns the Pages lock, domain and live Catalogue history comparison.
