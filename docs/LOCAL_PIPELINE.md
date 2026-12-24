# Local pipeline v7.1

The launcher fetches the exact script from main using Git and starts it from a temporary directory, passing the existing project directory. It must not execute a candidate script before acceptance.

## Developer protocol
Create a release branch named `codex/<plan>-release-candidate` from current main. Stage PRs target the release branch (or form a stack); preserve stage heads in history, no squash. The final same-repository PR targets main, is non-draft, and contains a single line:

<!-- iscribe-release: {"schema":1,"release_id":"EXAMPLE-001","base_sha":"<40 lowercase hex>","head_sha":"<40 lowercase hex>","stages":[{"id":"EXAMPLE-01","pr":123,"sha":"<40 lowercase hex>"}]} -->

Replace all placeholders with actual SHA values. For a single-stage plan the final PR itself can be the stage. For multi-stage plans list the real stage PRs and exact head SHAs. The manifest lives in the PR body to avoid a self-referencing commit. Update it after any change to base/head. Stage PRs must be non-draft, same-repo, open or merged and their heads must be ancestors of the candidate. A release must contain current main before testing. The script checks the declared stages, not semantic completeness or exclusivity of arbitrary commits; review the final diff.

## Operation
The default `Auto` mode synchronizes `main`, inventories open PRs and runs the full local CI on every launch. It selects a single manifest-ready PR automatically. If several qualify, choose one by PR number. With no ready PR, it runs the same TypeScript, lint, Vitest, Chromium, offline and release checks on the synchronized `main`. With a PR, it publishes the exact tested merge commit. In both cases the launcher installs the verified HTML in `dist`. Explicit `-Mode MainOnly` requests the shorter sync, build and package check. Explicit `-Mode Online` requests cloud CI. Explicit `-Integrate` retains its PR-number and SHA pin requirement.

Draft, unrelated, experimental, paused, abandoned, development and failed candidates are excluded. Automatic integration requires a valid manifest with a current base. A conflict stops the run. Local CI uses an isolated worktree and never dispatches Actions. Workflow-definition changes are blocked on the local integration route. The existing remote diagnostics privacy gate and read-back verification remain.

No automatic deletion of branches or remote success-report publication in v7.1. Failure recovery after changed main may require rebuilding from main. Do not upload audio, transcripts or raw private logs. No actual hardware acceptance is claimed. Windows execution and complete end-to-end acceptance are pending.

Playwright 1.56.1 is pinned in devDependencies and package-lock.json. Local CI verifies the locally installed CLI instead of running a second npm install. Chromium installation and all browser checks remain mandatory. Lock entries were reconstructed from matching published lock metadata; Windows npm ci and browser acceptance remain required before integration. The stable v6.4 launcher needs a one-time compatible local bootstrap until this candidate is integrated. Cloud workflow definition is unchanged.

## One installation (v7.2)

The primary Git checkout owns dist/iScribe.html. Linked worktrees share the release queue. The updater serializes runs with an exclusive file handle in the common Git directory. A normal BAT run fetches main, prefers eligible PRs and lists local branches with unpublished commits. A branch name or modification time alone never authorizes publication.

For an approved, single-stage local release, the developer may run `git update-ref refs/iscribe/ready HEAD` after reviewing and committing the complete intended change on top of current main. This authorizes Auto to test that exact revision and publish it through a same-repo PR. Without a pin or an eligible PR, Auto offers local commits for explicit selection by the displayed 12-character SHA. Enter builds only main. Never select an experiment. A pinned release must include main and must agree with any selected PR. For multi-stage releases retain the manifest workflow above. A failed run leaves the pin for retry. Inspect it with `git show refs/iscribe/ready`. Withdraw it with `git update-ref -d refs/iscribe/ready <expected-full-sha>`.

A local release is tested as an isolated merge. The script publishes its candidate branch and single-stage manifest after CI and verifies the PR again before pushing the tested merge. If PR creation or editing is interrupted, inspect the existing PR before retrying. Uncommitted files, unrelated worktrees, local recordings and logs are never staged automatically. Temporary checkouts created by this invocation are removed on exit. Existing unrelated directories are left intact.

For a local rehearsal pass `-VerifyOnlySha <full-commit-sha>` to the stable script. This runs the checks in a disposable checkout, with no GitHub writes, diagnostics upload or replacement of the installed HTML.
