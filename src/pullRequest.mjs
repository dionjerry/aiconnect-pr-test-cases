// Reads a public GitHub pull request for the model: its title, description and the diff of each changed file,
// trimmed to a budget so a large pull request still fits in one tool result.

const PULL_URL = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i;
const SHORT_REF = /^([\w.-]+)\/([\w.-]+)#(\d+)$/;

// Files whose diff tells a tester nothing: lock files, generated bundles, images and other binaries.
const SKIPPED = [
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock)$/,
  /\.(png|jpe?g|gif|webp|ico|svg|pdf|zip|woff2?|ttf|mp4|mov)$/i,
  /(^|\/)(dist|build|vendor)\//,
  /\.min\.(js|css)$/,
];

export const DEFAULT_BUDGET = 40000;
export const PER_FILE_LIMIT = 8000;

// The owner, repository and number of a pull request given as its address or as owner/repo#number.
export function parsePullRequest(input) {
  const text = String(input ?? '').trim();
  const match = PULL_URL.exec(text) ?? SHORT_REF.exec(text);
  if (!match) {
    throw new Error('Give a GitHub pull request address, such as https://github.com/owner/repo/pull/123');
  }
  const [, owner, repo, number] = match;
  return { owner, repo: repo.replace(/\.git$/, ''), number: Number(number) };
}

export function isSkipped(filename) {
  return SKIPPED.some((pattern) => pattern.test(filename));
}

// Each file with its diff, the files a tester needs first, and within the budget. A file past the budget keeps its
// name and counts, so the model still knows it changed.
export function trimFiles(files, budget = DEFAULT_BUDGET) {
  let left = budget;
  const ordered = [...files].sort((a, b) => Number(isTest(a.filename)) - Number(isTest(b.filename)));
  return ordered.map((file) => {
    const entry = {
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      ...(typeof file.blob_url === 'string' ? { url: file.blob_url } : {}),
    };
    if (isSkipped(file.filename)) {
      return { ...entry, patch: null, note: 'Generated, lock or binary file: diff left out' };
    }
    if (typeof file.patch !== 'string') {
      return { ...entry, patch: null, note: 'GitHub gives no diff for this file (too large or binary)' };
    }
    const patch = file.patch.length > PER_FILE_LIMIT
      ? `${file.patch.slice(0, PER_FILE_LIMIT)}\n… diff cut at ${PER_FILE_LIMIT} characters`
      : file.patch;
    if (patch.length > left) {
      return { ...entry, patch: null, note: 'Diff left out: the pull request is larger than the reading budget' };
    }
    left -= patch.length;
    return { ...entry, patch };
  });
}

function isTest(filename) {
  return /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[a-z]+$/i.test(filename);
}

async function getJson(fetchImpl, url, signal) {
  const response = await fetchImpl(url, { headers: { Accept: 'application/vnd.github+json' }, signal });
  if (response.status === 404) {
    throw new Error('GitHub found no such pull request. It may be private, or the address may be wrong.');
  }
  if (response.status === 403 || response.status === 429) {
    throw new Error('GitHub refused the request, most likely its limit of 60 requests an hour without a sign in.');
  }
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status}`);
  }
  return response.json();
}

// The pull request as the model reads it. Up to 300 files, the most GitHub lists without paging further.
export async function readPullRequest(input, { fetchImpl = fetch, budget = DEFAULT_BUDGET, signal } = {}) {
  const { owner, repo, number } = parsePullRequest(input);
  const base = `https://api.github.com/repos/${owner}/${repo}/pulls/${number}`;
  const pull = await getJson(fetchImpl, base, signal);
  const files = [];
  for (let page = 1; page <= 3; page += 1) {
    const batch = await getJson(fetchImpl, `${base}/files?per_page=100&page=${page}`, signal);
    files.push(...batch);
    if (batch.length < 100) {
      break;
    }
  }
  return {
    pullRequest: `${owner}/${repo}#${number}`,
    // The addresses go into the result so that the chat's answer guard lets the answer link to the pull request and
    // its files: it allows a link only when a tool result holds it.
    url: pull.html_url ?? `https://github.com/${owner}/${repo}/pull/${number}`,
    title: pull.title,
    state: pull.merged_at ? 'merged' : pull.state,
    description: (pull.body ?? '').slice(0, 6000),
    base: pull.base?.ref,
    changedFiles: pull.changed_files,
    files: trimFiles(files, budget),
  };
}
