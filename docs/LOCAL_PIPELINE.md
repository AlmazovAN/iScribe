# Local pipeline v7.5

The launcher fetches the exact script from main using Git and starts it from a temporary directory, passing the existing project directory. It must not execute a candidate script before acceptance.

## Explicit release protocol (separate from default Auto)
Create a release branch named `codex/<plan>-release-candidate` from current main. Stage PRs target the release branch (or form a stack); preserve stage heads in history, no squash. The final same-repository PR targets main, is non-draft, and contains a single line:

<!-- iscribe-release: {"schema":1,"release_id":"EXAMPLE-001","base_sha":"<40 lowercase hex>","head_sha":"<40 lowercase hex>","stages":[{"id":"EXAMPLE-01","pr":123,"sha":"<40 lowercase hex>"}]} -->

Replace all placeholders with actual SHA values. For a single-stage plan the final PR itself can be the stage. For multi-stage plans list the real stage PRs and exact head SHAs. The manifest lives in the PR body to avoid a self-referencing commit. Update it after any change to base/head. Stage PRs must be non-draft, same-repo, open or merged and their heads must be ancestors of the candidate. A release must contain current main before testing. The script checks the declared stages, not semantic completeness or exclusivity of arbitrary commits; review the final diff.

## Default BAT / Auto

Auto snapshots tracked edits in the primary checkout. Stage intended new files explicitly with `git add -- path`. Review staged content before launching. Never stage recordings, private logs, transcripts or credentials.

The queue considers local main, the current branch, local snapshots and branch tips matching refs/iscribe/ready or open PRs. Other inactive branches are reported and left alone. Local candidates take priority over remaining same-repository PRs targeting main. Ordinary Auto does not require the release manifest. Draft, blocked, fork and stacked PRs are skipped. Remote branches without PRs are not independently published.

Each merge runs full local CI in an isolated worktree. Auto creates a PR for tested local work if needed, rechecks the PR and base, then pushes the tested commit without force. When local main can fast-forward, Auto installs that verified HTML immediately. A later failure stops the queue and preserves earlier results. An unchanged final SHA needs no duplicate CI within that run. An empty queue at startup still runs full local CI. Auto does not dispatch Actions. MainOnly syncs and builds without processing PRs.

Playwright 1.56.1 is pinned in devDependencies and package-lock.json. Local CI verifies the locally installed CLI instead of running a second npm install. Chromium installation and all browser checks remain mandatory. Lock entries were reconstructed from matching published lock metadata; Windows npm ci and browser acceptance remain required before integration. The stable v6.4 launcher needs a one-time compatible local bootstrap until this candidate is integrated. Cloud workflow definition is unchanged.

## Local verification

For a local rehearsal pass `-VerifyOnlySha <full-commit-sha>` to the stable script. This runs the checks in a disposable checkout, with no GitHub writes, diagnostics upload or replacement of the installed HTML.
