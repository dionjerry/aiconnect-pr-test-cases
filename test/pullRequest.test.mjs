import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePullRequest, trimFiles, isSkipped, readPullRequest, PER_FILE_LIMIT } from '../src/pullRequest.mjs';

test('reads a pull request from its address, its files tab and the short form', () => {
  const expected = { owner: 'tensorpass', repo: 'aiconnect', number: 1469 };
  assert.deepEqual(parsePullRequest('https://github.com/tensorpass/aiconnect/pull/1469'), expected);
  assert.deepEqual(parsePullRequest(' https://github.com/tensorpass/aiconnect/pull/1469/files?w=1 '), expected);
  assert.deepEqual(parsePullRequest('http://www.github.com/tensorpass/aiconnect/pull/1469#issuecomment-1'), expected);
  assert.deepEqual(parsePullRequest('tensorpass/aiconnect#1469'), expected);
  assert.deepEqual(parsePullRequest('https://github.com/a.b/c-d.js/pull/7'), { owner: 'a.b', repo: 'c-d.js', number: 7 });
});

test('refuses an address that is not a pull request', () => {
  for (const input of ['', null, 'hello', 'https://github.com/tensorpass/aiconnect/issues/707',
    'https://gitlab.com/a/b/pull/1', 'https://github.com/tensorpass/aiconnect/pull/abc',
    'https://github.com.evil.example/a/b/pull/1']) {
    assert.throws(() => parsePullRequest(input), /GitHub pull request address/, String(input));
  }
});

test('leaves out lock files, bundles and binaries', () => {
  for (const name of ['package-lock.json', 'web/yarn.lock', 'logo.png', 'dist/app.js', 'app.min.js']) {
    assert.ok(isSkipped(name), name);
  }
  for (const name of ['src/lock.ts', 'packages/core/src/mcpToolResult.ts', 'README.md']) {
    assert.ok(!isSkipped(name), name);
  }
});

const file = (filename, patch, extra = {}) => ({ filename, status: 'modified', additions: 1, deletions: 0, patch, ...extra });

test('puts code before tests and keeps each file named when its diff is left out', () => {
  const files = trimFiles([
    file('src/a.test.ts', 'T'.repeat(10)),
    file('src/a.ts', 'A'.repeat(10)),
    file('package-lock.json', 'L'),
    file('big.bin', undefined),
  ]);
  assert.deepEqual(files.map((f) => f.filename), ['src/a.ts', 'package-lock.json', 'big.bin', 'src/a.test.ts']);
  assert.equal(files[0].patch, 'A'.repeat(10));
  assert.equal(files[1].patch, null);
  assert.match(files[1].note, /lock/);
  assert.match(files[2].note, /no diff/);
});

test('cuts a long diff and stops at the budget', () => {
  const [long] = trimFiles([file('src/long.ts', 'x'.repeat(PER_FILE_LIMIT + 50))]);
  assert.ok(long.patch.endsWith(`diff cut at ${PER_FILE_LIMIT} characters`));
  const files = trimFiles([file('src/a.ts', 'a'.repeat(60)), file('src/b.ts', 'b'.repeat(60))], 100);
  assert.equal(files[0].patch.length, 60);
  assert.equal(files[1].patch, null);
  assert.match(files[1].note, /budget/);
});

function fakeGitHub(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const route = routes[url];
    if (!route) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    return { ok: route.status === undefined, status: route.status ?? 200, json: async () => route.body };
  };
  return { fetchImpl, calls };
}

const API = 'https://api.github.com/repos/o/r/pulls/5';

test('reads the pull request and its files from GitHub', async () => {
  const { fetchImpl, calls } = fakeGitHub({
    [API]: { body: { title: 'Fix it', state: 'open', merged_at: null, body: 'Why', base: { ref: 'main' }, changed_files: 1 } },
    [`${API}/files?per_page=100&page=1`]: { body: [file('src/x.ts', '@@ -1 +1 @@')] },
  });
  const read = await readPullRequest('https://github.com/o/r/pull/5', { fetchImpl });
  assert.equal(read.pullRequest, 'o/r#5');
  assert.equal(read.url, 'https://github.com/o/r/pull/5');
  assert.equal(read.state, 'open');
  assert.equal(read.files[0].patch, '@@ -1 +1 @@');
  assert.equal(calls.length, 2);
});

test('pages through a pull request of more than 100 files', async () => {
  const withAddress = trimFiles([file('src/a.ts', 'a', { blob_url: 'https://github.com/o/r/blob/abc/src/a.ts' })]);
  assert.equal(withAddress[0].url, 'https://github.com/o/r/blob/abc/src/a.ts');
  const many = Array.from({ length: 100 }, (_, i) => file(`src/f${i}.ts`, 'x'));
  const { fetchImpl, calls } = fakeGitHub({
    [API]: { body: { title: 'Big', state: 'closed', merged_at: '2026-12-01T00:00:00Z', base: { ref: 'main' } } },
    [`${API}/files?per_page=100&page=1`]: { body: many },
    [`${API}/files?per_page=100&page=2`]: { body: [file('src/last.ts', 'y')] },
  });
  const read = await readPullRequest('o/r#5', { fetchImpl });
  assert.equal(read.state, 'merged');
  assert.equal(read.description, '');
  assert.equal(read.files.length, 101);
  assert.equal(calls.length, 3);
});

test('says plainly why GitHub refused', async () => {
  await assert.rejects(readPullRequest('o/r#5', fakeGitHub({})), /no such pull request/);
  const limited = fakeGitHub({ [API]: { status: 403 } });
  await assert.rejects(readPullRequest('o/r#5', limited), /60 requests an hour/);
  const broken = fakeGitHub({ [API]: { status: 502 } });
  await assert.rejects(readPullRequest('o/r#5', broken), /answered 502/);
});
