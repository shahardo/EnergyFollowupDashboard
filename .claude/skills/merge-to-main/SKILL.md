---
name: merge-to-main
description: Commit the current changes, push the branch to GitHub, open a pull request, wait for green CI, merge it into main and switch the local checkout to an up-to-date main. Use only when the user asks to commit, PR and merge.
disable-model-invocation: true
---

# Commit, PR, merge into main, switch to main

Run the whole flow in one go. Per CLAUDE.md, no plan approval or "should I proceed?" is needed for creating a PR or
merging it into `main`; do stop when something below says to stop.

Optional argument: a short description of the change, used for the commit message and PR title.

## Steps

1. **Look first.** `git status`, `git branch --show-current`, `git diff` (and `git diff --staged`). If there is
   nothing to commit and the branch has no unpushed commits, say so and stop.
2. **Branch.** If on `main`, create a branch named after the change (`git switch -c <short-kebab-name>`). Never
   commit directly to `main`.
3. **Check before committing.** If the change touches `src/model/`, `src/schema/` or the presets, the repo's
   conventions apply (goldens, schema mirror, `CLAUDE.md` kept current); run `npm run lint`, `npm test` and
   `npm run build` for TS changes (and `npm run test:py` for backend changes) and fix or report failures before
   going on. If the change has a visible effect, CLAUDE.md also wants the Artifact refreshed: mention it in the
   final report if you did not do it.
4. **Commit.** Stage files by name (not `git add -A` blindly). Never stage secrets (`.env`, credentials,
   `.claude/settings.local.json`) and warn if any show up. Write a message in the repo's style: a short imperative
   subject, a body only if the why is not obvious. End it with:

   ```
   Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
   ```

   Pass the message with a heredoc / here-string so the lines survive. Never skip hooks (`--no-verify`).
5. **Push.** `git push -u origin <branch>`.
6. **Pull request.** If `gh pr view` shows an open PR for the branch, reuse it. Otherwise
   `gh pr create --base main` with a title and a body (Summary bullets, Test plan). End the body with:

   ```
   🤖 Generated with [Claude Code](https://claude.com/claude-code)
   ```

7. **Wait for CI.** `gh pr checks --watch`. If any check fails, show the failing output, stop, and do not merge.
8. **Merge.** `gh pr merge --merge --delete-branch`. Use a **merge commit**, not squash or rebase: the app's
   version number (`scripts/version.mjs`) counts `Merge pull request` commits on `main`. If the merge is blocked
   (conflicts, required review), report why and stop.
9. **Switch to main.** `git switch main` then `git pull --ff-only`. Confirm with `git log -1 --oneline` that the
   merge commit is at the head.
10. **Report** in a few lines: PR URL, merge commit, and that the checkout is on an up-to-date `main`. Mention
    anything skipped (e.g. Artifact not refreshed).

## Notes

- Shell is PowerShell on Windows: no `&&` (use `;` with `if ($?)`), and multi-line messages go in a single-quoted
  here-string with the closing `'@` at column 0. The Bash tool also works.
- If the working tree has unrelated changes the user did not mention, ask which files belong in the commit rather
  than sweeping them in.
- Never force-push, and never merge with failing or pending checks.
