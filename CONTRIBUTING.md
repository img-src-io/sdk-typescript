# Contributing to the img-src TypeScript SDK

Thank you for your interest in contributing.

## Bug reports

Open an issue with:

- A clear, descriptive title
- Steps to reproduce the problem
- Expected and actual behavior
- SDK version, runtime and version (e.g. Node.js 22), and OS
- Relevant code and error messages

`npx envinfo --system --binaries --npmPackages` collects the environment details.

## Feature requests and API changes

Open an issue in this repository. Describe the use case and, if you have one,
the change you propose. This includes requests for new endpoints or parameters
and reports of the SDK disagreeing with the API: the SDK is written by hand,
not generated, so we track API changes here.

## Pull requests

PRs for fixes, tests and documentation are welcome. Fill in
`.github/PULL_REQUEST_TEMPLATE.md`, and add or update a test for any change in
behavior.

## Development

```bash
npm install
npm run build   # tshy: ESM and CommonJS output in dist/
npm run lint    # ESLint, zero warnings allowed
npm test        # Vitest; live E2E tests run only with IMGSRC_API_KEY set
```

Tests fake only the HTTP layer: they pass an `HTTPClient` with a custom
`fetcher` (see `test/helpers.ts`) and assert the request the SDK sends.

## Code of Conduct

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) before contributing.

## Questions

Open an issue or write to support@img-src.io.
