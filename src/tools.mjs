// The tools the chat offers the visitor's model, in the shape the `tools` property of `<aiconnect-chat>` takes:
// `listTools()` and `callTool(name, args)`, whose result is a string the model reads.

import { readPullRequest } from './pullRequest.mjs';

export const TOOL_DEFINITIONS = [{
  name: 'read_pull_request',
  description: 'Read a public GitHub pull request: its title, description, and the diff of each changed file. '
    + 'Call it before writing test cases for a pull request.',
  inputSchema: {
    type: 'object',
    properties: {
      pull_request: {
        type: 'string',
        description: 'The address of the pull request, such as https://github.com/owner/repo/pull/123, or owner/repo#123',
      },
    },
    required: ['pull_request'],
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
}];

export function createTools({ fetchImpl } = {}) {
  return {
    async listTools() {
      return TOOL_DEFINITIONS;
    },
    async callTool(name, args, { signal } = {}) {
      if (name !== 'read_pull_request') {
        throw new Error(`Unknown tool ${name}`);
      }
      const options = fetchImpl ? { fetchImpl, signal } : { signal };
      return JSON.stringify(await readPullRequest(args?.pull_request, options));
    },
  };
}
