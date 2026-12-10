# Development Guide

This guide describes how to set up a local development environment for
`@adguard/github-stats`, run the CLI tools against real data, run tests
and linters, and contribute changes back.

For a high-level overview of what the tool does and how end users install
it, see [README.md](./README.md). For coding conventions, architecture
rules, and AI agent guidance, see [AGENTS.md](./AGENTS.md).

## Table of Contents

- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
    - [1. Clone the repository](#1-clone-the-repository)
    - [2. Install dependencies](#2-install-dependencies)
    - [3. Configure environment variables](#3-configure-environment-variables)
    - [4. Build the CLI bundles](#4-build-the-cli-bundles)
    - [5. Run a CLI locally](#5-run-a-cli-locally)
- [Development Workflow](#development-workflow)
    - [Branching and pull requests](#branching-and-pull-requests)
    - [Releases and versioning](#releases-and-versioning)
    - [Code style](#code-style)
    - [Testing](#testing)
    - [Building](#building)
    - [Pre-commit hooks](#pre-commit-hooks)
- [Common Tasks](#common-tasks)
    - [Polling events locally](#polling-events-locally)
    - [Printing stats locally](#printing-stats-locally)
    - [Publishing stats to Slack locally](#publishing-stats-to-slack-locally)
    - [Adding a new dependency](#adding-a-new-dependency)
    - [Adding a new environment variable](#adding-a-new-environment-variable)
    - [Adding a new test](#adding-a-new-test)
- [Debugging](#debugging)
    - [Debugging a CLI entry in VS Code](#debugging-a-cli-entry-in-vs-code)
    - [Debugging a Jest test in VS Code](#debugging-a-jest-test-in-vs-code)
- [Troubleshooting](#troubleshooting)
- [Additional Resources](#additional-resources)

## Prerequisites

Install the following tools before you start:

- **Node.js 22.17.0 or newer** — required by the runtime; the codebase uses
  ES Modules in `src/` and Rollup-bundled CommonJS in `dist/`.
- **Yarn 1.22.x (Classic)** — the committed lockfile is `yarn.lock` and
  every workflow under [.github/workflows/](./.github/workflows/) calls
  `yarn install` and `yarn build`. Yarn 2+ (Berry) is not supported.
- **Git** — any recent version.
- A **GitHub Personal Access Token** with `public_repo` scope for
  authenticated polling. Without a token the GitHub Events API is
  limited to 60 requests per hour.
- A **Slack bot token** (`xoxb-...`) and target channel id, only if you
  want to exercise `github-publish` locally.

Recommended Editor:

- **VS Code** with the **ESLint** extension.

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/AdguardTeam/AdGuardFiltersStats.git
cd AdGuardFiltersStats
```

### 2. Install dependencies

```bash
yarn install
```

This installs both runtime and dev dependencies and sets up the Husky
pre-commit hook (see [Pre-commit hooks](#pre-commit-hooks)).

### 3. Configure environment variables

Copy [.env-example](./.env-example) to `.env` in the repository root and
fill in the values you need:

```bash
cp .env-example .env
```

`.env` is gitignored. The file is loaded by `dotenv` at the top of each
CLI entry script in [src/](./src/).

The supported variables are:

| Variable            | Used by                                  | Description                                                                                            |
| ------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `COLLECTION_PATH`   | `poll`, `stats`, `publish`               | Directory where daily JSONL event files and metadata sidecars are stored.                              |
| `REPO`              | `poll`, `stats`, `publish`               | Target repository in `{owner}/{repo_name}` form.                                                       |
| `GITHUB_TOKEN`      | `poll` (recommended), `stats`, `publish` | GitHub PAT. Without it, requests are limited to 60/hour.                                               |
| `SINCE`             | `stats`, `publish`                       | Optional. ISO 8601 lower bound. `stats`: all stored days up to `UNTIL`; `publish`: previous day start. |
| `UNTIL`             | `stats`, `publish`                       | Optional. ISO 8601 upper bound. `stats`: now; `publish`: previous day end.                             |
| `SLACK_OAUTH_TOKEN` | `publish`                                | Slack bot token (`xoxb-...`).                                                                          |
| `SLACK_CHANNEL_ID`  | `publish`                                | Slack channel id to post to.                                                                           |

When you add a new variable, also update [.env-example](./.env-example)
and the relevant section in [README.md](./README.md).

### 4. Build the CLI bundles

The `dist/` directory contains Rollup-generated CommonJS bundles with
shebangs. Source changes in `src/` are not picked up by `yarn poll`,
`yarn stats`, or `yarn run publish` until you rebuild:

```bash
yarn build
```

Rollup writes:

- `dist/github-poll.js`
- `dist/github-stats.js`
- `dist/github-publish.js`
- hashed shared chunks (e.g. `dist/fs-utils-*.js`,
  `dist/prepare-stats-*.js`)

Do not hand-edit any file under `dist/` — re-run `yarn build` instead.
`dist/` is gitignored: the regenerated bundles are only ever produced
locally or inside CI workflows, never committed.

### 5. Run a CLI locally

After `yarn build`, invoke any of:

```bash
yarn poll           # node ./dist/github-poll.js
yarn stats          # node ./dist/github-stats.js
yarn run publish    # node ./dist/github-publish.js
```

Each script reads its configuration from the environment (or `.env`) as
described above.

## Development Workflow

### Branching and pull requests

- Create a feature branch off the default branch.
- Keep changes focused; one logical change per PR.
- Match the existing commit message style (short imperative subject).
- Before opening a PR:
    - Run `yarn lint` to check JavaScript, TypeScript, and Markdown style.
    - Run `yarn test` to ensure all tests pass.
    - Run `yarn build` to verify the bundle still produces valid
      CommonJS output (do not commit the regenerated `dist/` artifacts —
      they are gitignored).
    - Update [README.md](./README.md), [.env-example](./.env-example),
      [examples/](./examples/), [AGENTS.md](./AGENTS.md), and
      [CHANGELOG.md](./CHANGELOG.md) when relevant (see the
      "Configuration & Documentation" section in
      [AGENTS.md](./AGENTS.md)).
    - Bump the `version` in [package.json](./package.json) and prepare
      the changelog release section, as
      [Releases and versioning](#releases-and-versioning) requires.

### Releases and versioning

Every merge to `master` is a release. The production workflows under
[.github/workflows/](./.github/workflows/) check out `master` and run
`yarn build` on each run, so a merged change is in use immediately.
There is no separate publish step.

Each PR MUST therefore ship its own release:

- Bump the `version` in [package.json](./package.json) in the PR itself.
  Fixes and documentation take the next patch version, new features the
  next minor version, and breaking changes the next major version
  ([Semantic Versioning](https://semver.org/spec/v2.0.0.html)).
- Move the changelog entry from `## Unreleased` to a new
  `## X.Y.Z - YYYY-MM-DD` section at the top of
  [CHANGELOG.md](./CHANGELOG.md). Date the section with the merge day
  in UTC. While the PR is open, use the expected merge day and correct
  it when the merge happens on another day. `## Unreleased` must be
  empty on `master`.
- A merge without a user-visible change (tooling, CI, or test-only)
  still bumps the patch version and adds no changelog section.

The `Events collection update` commits that the poll workflow pushes
directly to `master` are data updates, not releases. They do not bump
the version.

### Code style

- Source under [src/](./src/) and [tests/](./tests/) is authored as ES
  Modules. Babel + Rollup transpile to CommonJS for `dist/`.
- The TypeScript migration is incremental. New and migrated modules are
  `.ts` and are type-checked with `yarn lint:types`. Babel strips the types
  for Jest and Rollup. Untouched `.js` modules stay as they are until their
  own migration.
- Linting is the static-analysis gate: ESLint with
  `eslint-config-airbnb-base`, configured in [.eslintrc](./.eslintrc),
  checks JavaScript and TypeScript. TypeScript files use
  `@typescript-eslint/parser`. `markdownlint`, configured in
  [.markdownlint.json](./.markdownlint.json), checks Markdown.
- There is no Prettier. Match the surrounding style and let the linters
  catch deviations.
- Full conventions (naming, imports, JSDoc, layered architecture, etc.)
  are documented in [AGENTS.md](./AGENTS.md#code-guidelines) — read it
  before contributing non-trivial changes.

Useful commands:

```bash
yarn lint           # lint code, types, and Markdown
yarn lint:code      # lint JavaScript and TypeScript only
yarn lint:types     # type-check TypeScript only
yarn lint:md        # lint Markdown only
```

Do not pass flags to `yarn lint`. Yarn appends them to the last command
of the chain, so `yarn lint --fix` does not fix code. Use
`yarn lint:code --fix` or `yarn lint:md --fix` instead.

### Testing

The project uses Jest with `babel-jest`. Tests live under
[tests/](./tests/) and mirror the `src/` layout. Tests can be `.js` or
`.ts`; `@babel/preset-typescript` strips types from `.ts` tests. Static
fixtures live in [tests/test-files/](./tests/test-files/) — reuse them where
possible and add new fixtures rather than mutating shared ones.

Run all tests:

```bash
yarn test
```

Run a single test file:

```bash
yarn test tests/publish-utils/repo-stat-to-blocks.test.js
```

Run tests matching a name pattern:

```bash
yarn test -t "repo stat"
```

Watch mode while developing:

```bash
yarn test --watch
```

Focus testing on pure functions in `src/prepare-stats/` and
`src/publish-utils/format-utils/`. Mock network and filesystem
boundaries (`@octokit/core`, `@slack/web-api`) with
`jest.mock` rather than hitting them live. New behavior MUST come with
at least one success-path test and one failure-path test.

### Building

```bash
yarn build
```

Configuration lives in [rollup.config.js](./rollup.config.js) and
[babel.config.js](./babel.config.js). Babel strips TypeScript types with
`@babel/preset-typescript`, and Rollup resolves `.ts` modules. The build
doubles as a bundle sanity check; `yarn lint:types` performs the type
check. Treat a failed build the same as a failed lint.

### Pre-commit hooks

Husky installs a pre-commit hook at [.husky/pre-commit](./.husky/pre-commit)
that runs:

```bash
yarn lint-staged
yarn test
```

`lint-staged` lints staged files matching `{src,tests,scripts}/**/*.{js,ts}`.
Do not bypass the hook with `git commit --no-verify` unless you have a
specific reason and call it out in the PR description.

## Common Tasks

### Polling events locally

Authenticated polling against a public repository:

```bash
env \
    COLLECTION_PATH=stats-data \
    GITHUB_TOKEN=ghp_xxx \
    REPO=AdguardTeam/AdguardFilters \
    yarn poll
```

Re-running on the same day is safe — events are deduplicated and the
metadata sidecar (`stats-data/YYYY-MM-DD-metadata.json`) is updated in
place.

### Printing stats locally

```bash
env \
    COLLECTION_PATH=stats-data \
    REPO=AdguardTeam/AdguardFilters \
    SINCE=2025-05-01T00:00:00Z \
    UNTIL=2025-05-25T15:00:00Z \
    yarn stats
```

### Publishing stats to Slack locally

Use a private test channel and a dedicated bot token. Never publish to
production channels from a dev machine.

```bash
env \
    SLACK_OAUTH_TOKEN=xoxb-xxx \
    SLACK_CHANNEL_ID=Cxxxxxxxx \
    COLLECTION_PATH=stats-data \
    REPO=AdguardTeam/AdguardFilters \
    SINCE=2025-05-01T00:00:00Z \
    UNTIL=2025-05-02T00:00:00Z \
    yarn run publish
```

### Adding a new dependency

Follow the rules in [AGENTS.md → Dependency Management](./AGENTS.md#dependency-management):

- Pin the exact version (no `^` or `~`) in `package.json`.
- Use the latest stable release from npm.
- Justify the addition; prefer Node built-ins or existing helpers.

```bash
yarn add <pkg>@<exact-version>
yarn add --dev <pkg>@<exact-version>
```

After adding, run `yarn build` and `yarn test` to confirm nothing
regressed.

### Adding a new environment variable

1. Add a required variable to the list passed to `requireEnvVars` from
   [src/tools/env-utils.js](./src/tools/env-utils.js) at the top of the
   relevant CLI entry in [src/](./src/). The helper reports every absent
   variable in one line and the entry exits non-zero. Read an optional
   variable, such as `SINCE` or `UNTIL`, directly from `process.env`.
2. Add it to [.env-example](./.env-example) with a placeholder value.
3. Document it in [README.md](./README.md#configuration) and in the table in
   [Step 3](#3-configure-environment-variables) of this guide.
4. Update [examples/](./examples/) workflows if the new variable is
   needed in CI.

### Adding a new test

1. Create a `*.test.js` or `*.test.ts` file under [tests/](./tests/) that
   mirrors the path of the module under test.
2. Add fixtures to [tests/test-files/](./tests/test-files/) when
   helpful.
3. Mock external boundaries with `jest.mock`.
4. Run `yarn test` and confirm the suite passes.

## Debugging

### Debugging a CLI entry in VS Code

The CLI entries source-map back to `src/`. A minimal launch
configuration in `.vscode/launch.json`:

```json
{
    "version": "0.2.0",
    "configurations": [
        {
            "type": "node",
            "request": "launch",
            "name": "Debug github-poll",
            "program": "${workspaceFolder}/dist/github-poll.js",
            "envFile": "${workspaceFolder}/.env",
            "console": "integratedTerminal",
            "skipFiles": ["<node_internals>/**"]
        }
    ]
}
```

Run `yarn build` once before starting the debugger so `dist/` reflects
your latest changes.

### Debugging a Jest test in VS Code

```bash
```

```json
{
    "type": "node",
    "request": "launch",
    "name": "Debug Jest (current file)",
    "program": "${workspaceFolder}/node_modules/.bin/jest",
    "args": ["--runInBand", "${relativeFile}"],
    "console": "integratedTerminal",
    "internalConsoleOptions": "neverOpen"
}
```

You can also drop `debugger;` statements anywhere in `src/` or
`tests/` — Babel preserves them.

For ad-hoc logging, use `logger` from
[src/tools/logger.ts](./src/tools/logger.ts) (`logger.log`,
`logger.warn`, `logger.error`). The wrapper forwards to `console` and
centralizes the `no-console` disable. A direct `console` call needs an
inline `// eslint-disable-next-line no-console` comment at each call
site.

## Troubleshooting

**`API rate limit exceeded` from `github-poll`**
You are running unauthenticated. Set `GITHUB_TOKEN` in `.env` (PAT with
`public_repo` scope is enough). The unauthenticated limit is 60
requests per hour; authenticated is 5000.

**Stats are missing recent events**
The GitHub Events API only returns the 300 most recent events per
repository, and daily JSONL files and their metadata sidecars older than
`EVENT_EXPIRATION_DAYS` (30) are pruned during `github-poll`. Run
`github-poll` more frequently from CI to avoid gaps.

Commit activity is different: it is read from the GitHub REST commits
endpoint for the reporting window. When the request fails or the window
has no `SINCE` bound, the tools count the stored `PushEvent`s instead: a
push counts its own commit list when GitHub included one, and one commit
otherwise. A commit count that is lower than expected means the commits
request failed (check the warning in the output and `GITHUB_TOKEN`) or the
window has no `SINCE` bound. Polling more often does not recover commits.

**`yarn poll` / `yarn stats` / `yarn run publish` does not reflect my
changes**
These scripts run the bundled files under `dist/`. Re-run `yarn build`
after any change to `src/`.

**Pre-commit hook does not run**
Re-install dependencies (`yarn install`) so Husky re-installs the git
hook. Verify `.husky/pre-commit` is executable
(`chmod +x .husky/pre-commit`).

**`yarn build` fails with a Rollup chunk error**
Stale or hand-edited files under `dist/` (especially the hashed
`fs-utils-*.js` / `prepare-stats-*.js` chunks) can confuse incremental
builds. Delete `dist/` and re-run `yarn build`.

**Slack publish fails with `not_in_channel`**
Invite the bot user (whose token is in `SLACK_OAUTH_TOKEN`) to the
target channel — `/invite @your-bot` from inside the channel.

**Slack publish fails with `invalid_blocks`**
Block Kit payloads above Slack's per-message limits are pruned by the
helpers under [src/publish-utils/format-utils/](./src/publish-utils/format-utils/).
If you changed a formatter, add a unit test under
[tests/publish-utils/](./tests/publish-utils/) reproducing the failing
input.

## Additional Resources

- [GitHub Events API documentation](https://docs.github.com/en/rest/activity/events)
- [Slack Block Kit Builder](https://app.slack.com/block-kit-builder)
- [Jest documentation](https://jestjs.io/docs/getting-started)
- [Rollup documentation](https://rollupjs.org/guide/en/)
