// The app version, `<release>.<NNN>`: NNN counts the pull requests merged into main since the release started, so it
// rises by one with every PR without a commit per PR. Used by vite.config.ts (the build stamp under ⚙) and run directly
// by the Cloud Run deploy, which writes it to build-version.txt because Cloud Build gets no .git.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The current release (major.minor). Raise it, and move RELEASE_BASE to main's head, to start a new release. */
export const RELEASE = '0.2';
/** main's head when the release started: PR merges after it are counted. */
export const RELEASE_BASE = 'c81acc8748071dd739416dfdeb54330049b8c7c1';

/**
 * The version from the count of PR merges since the release and whether HEAD is itself a PR merge: an unmerged branch
 * shows the number it gets once merged (+1), and main after that merge shows the same number.
 */
export function formatVersion(release, merges, headIsMerge) {
  return `${release}.${String(merges + (headIsMerge ? 0 : 1)).padStart(3, '0')}`;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** The version of this checkout: env BUILD_VERSION, else build-version.txt, else git, else `<release>.000`. */
export function appVersion(root = process.cwd()) {
  if (process.env.BUILD_VERSION) return process.env.BUILD_VERSION.trim();
  const file = `${root}/build-version.txt`;
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  try {
    const grep = '--grep=^Merge pull request';
    const merges = Number(git('-C', root, 'rev-list', '--count', grep, `${RELEASE_BASE}..HEAD`));
    const headIsMerge = git('-C', root, 'log', '-1', '--format=%s').startsWith('Merge pull request');
    return formatVersion(RELEASE, merges, headIsMerge);
  } catch {
    // no git, no history (a shallow clone) or an unreachable RELEASE_BASE: say so, the number is not real
    console.warn(`version: could not count merges since ${RELEASE_BASE}; using ${RELEASE}.000`);
    return `${RELEASE}.000`;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(appVersion());
