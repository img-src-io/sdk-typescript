# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

This is the **@img-src/sdk** TypeScript SDK, the client library for the img-src image API. It was bootstrapped with Speakeasy from the API's OpenAPI spec and is now written by hand; nothing regenerates it. When the API changes, compare the spec and the API's behavior with the code operation by operation, then fix the code, tests and README together.

Scope: operations an `imgsrc_` API key can call (images, presets, settings, usage). Session-only operations (API keys, passkeys, account, subscription) are left out on purpose.

## Commands

```bash
npm install          # Install dependencies
npm run build        # Build via tshy (outputs ESM + CommonJS to dist/)
npm run lint         # ESLint with zero warnings allowed
npm run type-check:test  # tsc over test/ (tsconfig.test.json); build only checks src/
npm test             # Run tests (CI runs this across Node 20, 22, 24)
```

There is no `npm run dev` or watch mode — this is a library, not an application.

### CI Checks (what PR builds run)

```bash
npm run build && npm run lint && npm run type-check:test && npm test
```

CI matrix: Node.js 20, 22, 24 on ubuntu-latest. Vitest 5 declares Node `^22.12 || ^24 || >=26`, so `npm ci` warns `EBADENGINE` on Node 20; the suite still runs there. TypeScript stays on 6.x because typescript-eslint 8 supports `typescript <6.1.0`.

## Architecture

### Build System

- **tshy** produces dual ESM (`dist/esm/`) and CommonJS (`dist/commonjs/`) output
- Package exports are defined in both `package.json` (runtime) and `tshy.exports` (source)
- Only production dependency: `zod` (v4, imported as `zod/v4-mini`)

### SDK Structure

```
src/
├── index.ts              # Main export (Imgsrc class, HTTPClient, config)
├── core.ts               # ImgsrcCore: lightweight client for standalone functions
├── sdk/                  # Imgsrc class and its resources (images, presets, settings, usage)
├── funcs/                # 16 standalone functions; each is one callOperation(...) call
├── models/
│   ├── components/       # Data model types with Zod schemas (snake_case wire <-> camelCase)
│   ├── operations/       # Response types ({ httpMeta, <body key> }) and the upload request type
│   └── errors/           # ImgsrcError, ErrorResponse, network errors, the APIError union
├── lib/
│   ├── operation.ts      # callOperation: auth header, query, JSON/multipart body, send, parse
│   ├── sdks.ts           # ClientSDK: builds the Request, runs retries and per-attempt timeouts
│   ├── http.ts           # HTTPClient (fetch wrapper with hooks), error classifiers
│   ├── config.ts         # SDKOptions, server URL, SDK_METADATA (version, User-Agent)
│   └── retries.ts, files.ts, schemas.ts, primitives.ts, logger.ts
└── types/                # Result<T,E>, APIPromise, PageIterator, enums, Zod primitive helpers
```

### Two API Styles

1. **Class-based** (default): `new Imgsrc({ bearerAuth }).images.uploadImage(...)`
2. **Standalone functions** (tree-shakeable): `imagesUploadImage(core, ...)` returns `Result<T, E>` instead of throwing

### Key Patterns

- `callOperation` (`lib/operation.ts`) is the one request pipeline. A func passes method, path template and params, query, body, success status and `result: { key, schema }`. JSON bodies go through the component's `$outboundSchema` (camelCase to snake_case, defaults). The response body goes through the component's `$inboundSchema` and lands in `{ httpMeta, [key] }`. `callOperation<operations.XResponse>` is called with the response type, so a wrong key or schema fails to compile.
- Any 4xx/5xx JSON body of the shape `{ error: { code, message, status } }` becomes `ErrorResponse`, whatever the status. Anything else that is not the success status becomes `ImgsrcDefaultError`. Do not list per-operation error statuses again.
- Path parameters are `{name}` in the path template and are percent-encoded by `callOperation`. `{name*}` (only `deleteImagePath`'s `filepath`) encodes each `/`-separated segment, so nested paths keep their slashes. An empty, `.` or `..` segment is rejected with `InvalidRequestError` before auth or network: URL resolution would otherwise send the request to another endpoint.
- Auth is a bearer token (`bearerAuth` option): a string or `() => Promise<string>`, resolved once per call
- `listImages` returns an async iterable over pages; it follows the response's `has_more` and `offset`
- `HTTPClient` supports hooks (`beforeRequest`, `requestError`, `response`) and custom fetcher injection
- Error hierarchy: `ImgsrcError` → `ErrorResponse` (HTTP errors), plus `ConnectionError`, `RequestTimeoutError`, etc. (network errors)
- **Optional response fields must be wrapped in `z.optional`.** zod ≥ 4.4 treats an object key as optional only then; a union with `z.undefined()` no longer counts. The API omits absent fields instead of sending null. Until 0.3.4, `types.optional`/`types.nullable` used the union form, so every list call and every API error without `error.path` failed with `ResponseValidationError` (the 0.3.3 tests passed null instead of omitting keys, which hid it). Test responses with keys omitted, as the API sends them.
- **A func's `$do` must never throw.** `APIPromise` keeps a second derived promise, so a throw becomes an unhandled rejection that crashes Node. Return `ERR(...)`; `callOperation` catches its own failures (bad input, a bad path parameter, a failing `bearerAuth` callback, unparseable JSON) and returns them as a `Result`; anything else that throws while building the request becomes `UnexpectedClientError`.
- **Credentials stay out of what consumers log.** `httpMeta.request` on results and errors, and the request in `$inspect()`'s `APICall`, is a copy without credential headers (`requestWithoutCredentials` in `lib/http.ts`), and `debugLogger` prints those headers as `[REDACTED]`.
- **Retry rules.** A 429 is retried only when it carries `Retry-After`; without it (the monthly upload limit, `LIMIT_EXCEEDED`) the 429 comes back at once. No wait runs past `maxElapsedTime`, and a `Retry-After` longer than the time left returns the 429 at once. POST (`uploadImage`, `createPreset`, `createSignedUrl`) is retried only on a 429 with `Retry-After`, which the API's rate limiter sends before any handler runs, and, with `retryConnectionErrors`, on a connection never made (`isConnectFailure` in `lib/http.ts` reads the Node/undici error code from the cause chain; on runtimes that do not report it, a failed POST is not retried). Never on a 5xx or a timeout: those handlers can answer 500 after they stored the result. The body of every response that is retried is cancelled (`discard` in `lib/retries.ts`), or undici holds the socket until GC.
- **Upload Content-Type.** The API stores the part's Content-Type as the image's `mime_type`, so `lib/files.ts` must list every input format the API accepts (avif, heic, jxl, tiff, …). A `File` with an empty type gets one from its name, because FormData sends a typeless part as `application/octet-stream`.
- **`timeoutMs` applies per attempt.** `_do` gives each retry its own timeout (`withTimeout` in `lib/sdks.ts`); one signal shared across retries made every retry abort at once until `maxElapsedTime` (1 h). It does not use `AbortSignal.timeout`: a `Request` follows its signal through a weak reference, so with a custom fetcher that only waits for the abort event, GC could collect the whole attempt before the timeout fired and the call hung. The timer callback holds the attempt's `Request`. `_do` returns a `release` that clears every attempt's timer; `callOperation` calls it after reading the body, so the timeout covers the body read and does not keep a finished request (an upload's bytes) alive.
- **Upload sends the file name the API stores.** The API saves an upload at `${target_path}/${file part name}`; `target_path` is a folder. A plain `Blob` would be named `blob`, so `imagesUploadImage` rejects a Blob without a `name` and asks for `{ fileName, content }`.

### ESLint Configuration

Several rules are disabled for the code inherited from the generator:
- `@typescript-eslint/no-unused-vars`, `no-explicit-any`, `no-empty-object-type`, `no-namespace` — all off
- `no-constant-condition`, `no-useless-escape` — off

## Testing

The SDK uses **Vitest** for testing. Test infrastructure includes:

### Test Categories

- **Request contract tests** (`test/sdk/operations.test.ts`): one per operation. Each fakes only `fetch` and asserts the method, path, query and body/form fields the SDK sends, then parses a response shaped like the API's (optional keys omitted). Extend it when an operation changes.
- **Client behavior tests** (`test/sdk/client.test.ts`): credentials redaction, per-attempt timeouts, retries (Retry-After, no retry of a 429 without it, maxInterval cap, maxElapsedTime bound and cut, POST rules, cancelled bodies, abort during a backoff), connection errors, server URL and headers, HTTPClient hooks, path-segment checks, User-Agent version. Timer tests run on vitest's fake clock (`settle()` runs it until the call is done), so no test waits in real time; keep it that way.
- **Component Schema Tests** (`test/components/`): parse model types directly.
- **Integration Tests** (`test/integration/sdk-e2e.test.ts`): E2E tests against the live API (not run in CI)

`test/helpers.ts` has `sdkWith(fetcher)`, which returns an SDK whose `HTTPClient` records each request, and the upload response fixture shared by the operation and retry tests.

### Running Tests

```bash
npm test                                    # Run all tests (unit only in CI)
IMGSRC_API_KEY=xxx npm test                 # Run all tests including E2E
npm test -- test/integration/sdk-e2e.test.ts  # Run E2E tests only
```

E2E integration tests require a live API key and are skipped automatically when `IMGSRC_API_KEY` is not set (via `describe.skipIf`). They are not run in CI. Each API call takes about a second, so the suite runs its three independent groups (settings and usage, image lifecycle, preset lifecycle) concurrently, keeps the tests inside a group in order with `{ concurrent: false }`, and deletes what each group created in `afterAll`. A 403 on a Pro-only call is reported as a skipped test.

### Test Configuration

- **Config**: `vitest.config.ts` with globals enabled
- **Test Pattern**: `test/**/*.test.ts`
- **CI Matrix**: Node.js 20, 22, 24 on ubuntu-latest

## CD/Publishing

The SDK is published to npm automatically when a git tag is pushed.

### Release Process

```bash
# 1. Update the version in package.json and sdkVersion in src/lib/config.ts
#    (a test checks that they match)
# 2. Commit the version bump
# 3. Tag and push to trigger publish
git tag v0.4.0
git push origin v0.4.0
```

### Publish Workflow (`.github/workflows/publish.yml`)

1. Runs full test suite across Node.js 20, 22, 24
2. Validates git tag matches `package.json` version (fails if mismatch)
3. Publishes to npm with Trusted Publishing (OIDC, provenance attached automatically)
4. Creates a GitHub Release with auto-generated notes

**Requirements:**
- A Trusted Publisher on npmjs.com for `@img-src/sdk`: GitHub Actions, `img-src-io/sdk-typescript`, workflow `publish.yml`, with `npm publish` allowed. There is no `NPM_TOKEN`; npm write tokens expire within 90 days.
- npm >= 11.5.1 in the publish job (Node 24 bundles it), and no `registry-url` in `setup-node`, whose `.npmrc` expects `NODE_AUTH_TOKEN`
- Tag format: `v*` (e.g., `v0.4.0`)
- Tag version must match `package.json` version exactly

**Permissions:** `contents: write` (GitHub releases), `id-token: write` (npm provenance)

## Supported Runtimes

Node.js 20+, evergreen browsers, Bun 1+, Deno 1.39+. Requires Fetch API, Streams API, and async iterables. Consumers should target `es2020` or higher with `lib: ["es2020", "dom", "dom.iterable"]`.

## Pull Requests

Write PR titles and bodies in English. The body follows `.github/PULL_REQUEST_TEMPLATE.md`: Summary, Problem, Changes, Testing, Compatibility, Not covered, Follow-ups, Checklist. Drop sections that do not apply.
