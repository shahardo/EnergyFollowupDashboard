/** The current release (major.minor). */
export const RELEASE: string;
/** main's head when the release started. */
export const RELEASE_BASE: string;
/** `<release>.<NNN>` from the PR merges since the release (+1 when HEAD isn't a PR merge itself). */
export function formatVersion(release: string, merges: number, headIsMerge: boolean): string;
/** The version of this checkout: env BUILD_VERSION, else build-version.txt, else git, else `<release>.000`. */
export function appVersion(root?: string): string;
