# PR Test Case Writer

Paste a public GitHub pull request and get the test cases it needs: what changed, what it could break, and each case
with its priority, steps and expected result. The answers come from the visitor's own AI account through
[TensorPass AI Connect](https://github.com/tensorpass/aiconnect), so the page has no server and no AI bill.

## Why

Reviewers read a diff and approve it. Testers need to know what to run. This page turns the first into the second:
it reads the pull request's description and diff, and writes the cases a reviewer should run before merging, including
the edge cases and regressions the pull request's own tests leave out.

## How it works

- `index.html` puts AI Connect's `<aiconnect-chat>` on the page with a QA system prompt.
- `src/tools.mjs` gives the chat one read only tool, `read_pull_request`, through the element's `tools` property.
- `src/pullRequest.mjs` reads the pull request from GitHub's public API, puts code before tests, leaves out lock files,
  bundles and binaries, and trims each diff to a budget so a large pull request still fits in one tool result. A file
  whose diff is left out keeps its name, and the model is told not to guess its contents.
- The visitor connects their own AI with AI Wallet or signs in with OpenRouter. The pull request goes from GitHub to
  the visitor's browser to the visitor's model, and nowhere else.

## Run it

```bash
npm start      # http://localhost:8080
npm test       # unit tests, Node's own test runner, no dependencies
```

GitHub allows 60 requests an hour without a sign in, and each pull request takes two or more, so the tool says so
plainly when that limit is reached. Private repositories are out of reach by design.

## Tests

The unit tests cover the address formats a person pastes (the pull request page, its files tab, a comment link, the
`owner/repo#123` form), addresses that must be refused (issues, other hosts, look-alike domains), the files left out,
the ordering and the budget, paging past 100 files, and GitHub's 404, rate limit and server errors. CI runs them on
every push.

## License

MIT
