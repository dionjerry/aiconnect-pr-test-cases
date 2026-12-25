import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTools, TOOL_DEFINITIONS } from '../src/tools.mjs';

test('lists one read only tool with a required pull request argument', async () => {
  const tools = createTools();
  const [tool] = await tools.listTools();
  assert.equal(tool.name, 'read_pull_request');
  assert.deepEqual(tool.inputSchema.required, ['pull_request']);
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(TOOL_DEFINITIONS.length, 1);
});

test('returns the pull request as a JSON string, and refuses an unknown tool', async () => {
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    json: async () => (url.includes('/files') ? [] : { title: 'T', state: 'open', base: { ref: 'main' } }),
  });
  const tools = createTools({ fetchImpl });
  const result = JSON.parse(await tools.callTool('read_pull_request', { pull_request: 'o/r#1' }));
  assert.equal(result.title, 'T');
  await assert.rejects(tools.callTool('delete_repo', {}), /Unknown tool/);
  await assert.rejects(tools.callTool('read_pull_request', {}), /pull request address/);
});
