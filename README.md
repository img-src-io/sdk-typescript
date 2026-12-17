# @img-src/sdk

TypeScript SDK for the [img-src](https://img-src.io) image API: upload images, organize them in folders, and serve them through the CDN in WebP, AVIF, JPEG, PNG or JXL with on-the-fly resizing.

[![NPM Version](https://img.shields.io/npm/v/%40img-src%2Fsdk?style=for-the-badge&color=3b5bdb&labelColor=eff6ff)](https://www.npmjs.com/package/@img-src/sdk)
[![License: MIT](https://img.shields.io/badge/LICENSE_//_MIT-3b5bdb?style=for-the-badge&labelColor=eff6ff)](https://opensource.org/licenses/MIT)

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Authentication](#authentication)
- [API reference](#api-reference)
- [Uploading files](#uploading-files)
- [Pagination](#pagination)
- [Standalone functions](#standalone-functions)
- [Errors](#errors)
- [Retries and timeouts](#retries-and-timeouts)
- [Server URL, HTTP client and debugging](#server-url-http-client-and-debugging)

## Installation

```bash
npm add @img-src/sdk
# or: pnpm add @img-src/sdk / bun add @img-src/sdk / yarn add @img-src/sdk
```

The package ships ES modules and CommonJS. It runs on Node.js 20+, Bun, Deno and evergreen browsers; see [RUNTIMES.md](RUNTIMES.md).

## Quick start

```typescript
import { openAsBlob } from "node:fs";
import { Imgsrc } from "@img-src/sdk";

const imgsrc = new Imgsrc({ bearerAuth: process.env["IMGSRC_API_KEY"] });

// Stored at blog/2024/photo.jpg: targetPath is a folder, and the API
// appends the file name.
const { uploadResponse } = await imgsrc.images.uploadImage({
  file: { fileName: "photo.jpg", content: await openAsBlob("./photo.jpg") },
  targetPath: "blog/2024",
});
console.log(uploadResponse?.availableFormats.webp);
// https://img-src.io/i/<username>/blog/2024/photo.webp
// Add ?w=800&h=600&fit=cover&q=85 to resize on the fly.

// List the images in that folder.
const page = await imgsrc.images.listImages(20, undefined, "blog/2024");
console.log(page.imageListResponse?.images.map((image) => image.paths));
```

Every method resolves to an object with `httpMeta` (the `Request` and `Response`) and the parsed body under a named key, such as `uploadResponse` or `imageListResponse`. Field names are camelCase versions of the API's snake_case fields.

## Authentication

Create an API key with the `imgsrc_` prefix at https://img-src.io/settings and pass it as `bearerAuth`. It can also be a function that returns a promise of the key; the SDK calls it once per method call.

```typescript
const imgsrc = new Imgsrc({ bearerAuth: async () => loadKeyFromVault() });
```

An API key has the `read` scope, the `write` scope or both. Reads (GET, and `createSignedUrl`) need `read`; uploads, updates and deletes need `write`. A key without the needed scope gets a 403.

## API reference

Arguments are positional, with an optional `RequestOptions` last. "Pro" marks operations that need the Pro plan; on the free plan they fail with 403.

### `imgsrc.images`

| Method | HTTP | Arguments | Result key |
| --- | --- | --- | --- |
| `uploadImage` | `POST /api/v1/images` | `{ file, targetPath?, visibility? }` (see [Uploading files](#uploading-files)) | `uploadResponse` |
| `listImages` | `GET /api/v1/images` | `limit?` (1-100, default 50), `offset?`, `path?` (folder, e.g. `"blog/2024"`) | `imageListResponse` |
| `searchImages` | `GET /api/v1/images/search` | `q` (1-100 chars, matched against the original file name), `limit?` (1-100, default 20) | `searchResponse` |
| `getImage` | `GET /api/v1/images/{id}` | `id` | `metadataResponse` |
| `deleteImage` | `DELETE /api/v1/images/{id}` | `id`: deletes the image and all of its paths | `deleteResponse` |
| `createSignedUrl` (Pro) | `POST /api/v1/images/{id}/signed-url` | `id`, `{ expiresInSeconds? }` (60-604800, default 3600) | `signedUrlResponse` |
| `updateImageVisibility` (Pro to make private) | `PATCH /api/v1/images/{id}/visibility` | `id`, `{ visibility: "public" \| "private" }` | `updateVisibilityResponse` |
| `deleteImagePath` | `DELETE /api/v1/images/path/{username}/{filepath}` | `username` (your own), `filepath` (e.g. `"blog/2024/photo.jpg"`). Removes one path; removing the last one deletes the image | `pathDeleteResponse` |

`listImages` returns the images directly inside `path` plus its subfolders (`folders`, with an image count each). Private images are served only through signed URLs; `listImages` includes an image's current signed URL as `activeSignedUrl`.

### `imgsrc.presets` (Pro)

A preset is a named set of transformation parameters, used in CDN URLs as `?p:name`.

| Method | HTTP | Arguments | Result key |
| --- | --- | --- | --- |
| `listPresets` | `GET /api/v1/settings/presets` | | `listPresetsResponse` |
| `createPreset` | `POST /api/v1/settings/presets` | `{ name, description?, params }` | `preset` |
| `getPreset` | `GET /api/v1/settings/presets/{id}` | `id` | `preset` |
| `updatePreset` | `PUT /api/v1/settings/presets/{id}` | `id`, `{ name?, description?, params? }` (`description: null` clears it) | `preset` |
| `deletePreset` | `DELETE /api/v1/settings/presets/{name}` | `name`: the preset's **name**, not its ID | `deletePresetResponse` |

### `imgsrc.settings` and `imgsrc.usage`

| Method | HTTP | Arguments | Result key |
| --- | --- | --- | --- |
| `settings.getSettings` | `GET /api/v1/settings` | | `settingsResponse` |
| `settings.updateSettings` | `PUT /api/v1/settings` | `{ deliveryFormats?, defaultQuality?, defaultFitMode?, defaultMaxWidth?, defaultMaxHeight?, theme?, language? }` (`null` clears a max width or height) | `settingsUpdateResponse` |
| `usage.getUsage` | `GET /api/v1/usage` | | `usageResponse` |

`getUsage` reports the plan, its limits (`null` means unlimited), and the uploads, API requests and transformations of the current billing period. `planStatus` is `active`, `cancelled`, `expired` or `none` (free plan). Bandwidth is not tracked yet and always reads 0.

## Uploading files

`uploadImage` sends `multipart/form-data` with the fields `file`, `target_path` and `visibility`.

- `file` is a `File`, whose own name is used, or `{ fileName, content }` with `content` as a `Blob`, `ReadableStream`, `ArrayBuffer` or `Uint8Array`. A plain `Blob` (such as Node's `openAsBlob()` result) has no name, so wrap it as `{ fileName, content }`; the SDK refuses a nameless `Blob` instead of uploading it as `blob`.
- `targetPath` is a folder. The API stores the image at `${targetPath}/${fileName}`; without `targetPath` it goes to the top level.
- `visibility` is `"public"` (default) or `"private"` (Pro).

The API detects the format from the file's bytes and accepts files from 100 bytes to 5 MB. It stores the file part's type as the image's `mime_type`, so the SDK sends a `File`'s own type and otherwise picks one from the extension of the file name (for example `.avif`, `.heic`, `.jxl`, `.tiff`). Uploading content you already uploaded, or a file name that already exists in the folder, fails with 409; the error's `existingImage` holds the image that is already there:

```typescript
import { ErrorResponse } from "@img-src/sdk/models/errors";

try {
  await imgsrc.images.uploadImage({ file, targetPath: "blog/2024" });
} catch (err) {
  if (err instanceof ErrorResponse && err.existingImage) {
    console.log(err.error.code, err.existingImage.id); // DUPLICATE_IMAGE or PATH_CONFLICT
  }
}
```

## Pagination

`listImages` returns the first page, which is also an async iterable over all pages. Iteration stops when the API reports `has_more: false`.

```typescript
const pages = await imgsrc.images.listImages(50, undefined, "blog");
for await (const page of pages) {
  for (const image of page.imageListResponse?.images ?? []) {
    console.log(image.id, image.paths);
  }
}
```

## Standalone functions

Every method is also a standalone function that takes an `ImgsrcCore` client and returns a `Result` instead of throwing. Bundlers can then drop the operations you don't use. See [FUNCTIONS.md](FUNCTIONS.md).

| Class method | Standalone function |
| --- | --- |
| `images.uploadImage`, `listImages`, `searchImages`, `getImage`, `deleteImage`, `createSignedUrl`, `updateImageVisibility`, `deleteImagePath` | `imagesUploadImage`, `imagesListImages`, `imagesSearchImages`, `imagesGetImage`, `imagesDeleteImage`, `imagesCreateSignedUrl`, `imagesUpdateImageVisibility`, `imagesDeleteImagePath` |
| `presets.listPresets`, `createPreset`, `getPreset`, `updatePreset`, `deletePreset` | `presetsListPresets`, `presetsCreatePreset`, `presetsGetPreset`, `presetsUpdatePreset`, `presetsDeletePreset` |
| `settings.getSettings`, `updateSettings` | `settingsGetSettings`, `settingsUpdateSettings` |
| `usage.getUsage` | `usageGetUsage` |

```typescript
import { ImgsrcCore } from "@img-src/sdk/core.js";
import { imagesGetImage } from "@img-src/sdk/funcs/imagesGetImage.js";

const core = new ImgsrcCore({ bearerAuth: process.env["IMGSRC_API_KEY"] });
const res = await imagesGetImage(core, "abcdef1234567890");
if (res.ok) {
  console.log(res.value.metadataResponse?.urls.webp);
} else {
  console.error(res.error); // typed as APIError
}
```

## Errors

Class methods throw; standalone functions return the same errors as `Result.error` (type `APIError` from `@img-src/sdk/models/errors`).

| Error | When |
| --- | --- |
| `ErrorResponse` | The API answered with its error shape `{ error: { code, message, status } }`, for any 4xx or 5xx status. `error.code` is a string such as `NOT_FOUND`, `FORBIDDEN`, `PRO_REQUIRED`, `VALIDATION_ERROR`, `RATE_LIMIT_EXCEEDED` or `DUPLICATE_IMAGE`. A `VALIDATION_ERROR` lists the failed fields in `error.details`; a `RATE_LIMIT_EXCEEDED` carries `error.retryAfter` (Unix seconds); a 409 from upload carries `existingImage`. |
| `ImgsrcDefaultError` | Any other non-success response, such as a proxy's HTML error page. Its message includes the status and body. |
| `ResponseValidationError` | A success response did not match the expected shape. `error.pretty()` explains what differed. |
| `SDKValidationError` | An argument was invalid, so no request was sent. |
| `ConnectionError`, `RequestTimeoutError`, `RequestAbortedError`, `InvalidRequestError`, `UnexpectedClientError` | The request could not be made or did not finish. |

All HTTP errors extend `ImgsrcError` and expose `httpMeta.request`, `httpMeta.response` and `httpMeta.body`. `httpMeta.request` is a copy without the `Authorization` header, so logging it does not leak the key.

```typescript
import * as errors from "@img-src/sdk/models/errors";

try {
  await imgsrc.images.getImage("abcdef1234567890");
} catch (err) {
  if (err instanceof errors.ErrorResponse) {
    console.log(err.httpMeta.response.status, err.error.code, err.error.message);
  }
}
```

### Rate limits

The free plan allows 100 requests per minute and Pro 500. Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`, readable from `httpMeta.response.headers`. Past the limit the API answers 429 with a `Retry-After` header, which the retry policy below honors.

## Retries and timeouts

Retries are off by default. Turn them on for the client or for one call; the SDK then retries responses with status 429, 500, 502, 503 or 504 (`retryCodes` changes the list) and, with `retryConnectionErrors`, network errors and timeouts. Some answers are never retried:

- A 429 without a `Retry-After` header comes back at once, because it gives no time to wait for. The monthly upload limit (`LIMIT_EXCEEDED`) answers this way and does not lift by waiting. The limit of 30 signed URLs per minute (`RATE_LIMITED`) also sends no `Retry-After`; retry it yourself after a minute. A browser shows a cross-origin response's `Retry-After` only when the server exposes it through CORS, which the API does not do yet, so in a browser no 429 is retried.
- Calls that create something (`uploadImage`, `createPreset`, `createSignedUrl`, all POST) are retried only when the API cannot have acted on them: a 429 with `Retry-After`, which the rate limiter sends before the request reaches the operation, and, with `retryConnectionErrors`, a connection that was never made (refused, DNS failure, connect timeout). A 5xx, a timeout or a connection dropped after sending comes back at once, because the API may already have stored the image, preset or URL. The SDK can tell these apart only on Node.js, whose fetch reports why it failed; on other runtimes a failed POST is not retried.

```typescript
const imgsrc = new Imgsrc({
  bearerAuth: process.env["IMGSRC_API_KEY"],
  timeoutMs: 10_000, // per attempt
  retryConfig: {
    strategy: "backoff",
    backoff: { initialInterval: 500, maxInterval: 30_000, exponent: 1.5, maxElapsedTime: 120_000 },
    retryConnectionErrors: true,
  },
});

// Per call: options are the last argument.
await imgsrc.usage.getUsage({ retries: { strategy: "none" }, timeoutMs: 2_000 });
```

`timeoutMs` applies to each attempt. Passing your own `signal` in the options replaces it. Between attempts the SDK waits for the `Retry-After` header, capped at `maxInterval`; without one it backs off exponentially. No wait runs past `maxElapsedTime`: a `Retry-After` longer than the time left returns the 429 at once, and the last backoff wait is cut to the time left. Aborting your `signal` during a wait ends the call at once with `RequestAbortedError`. When `maxElapsedTime` is up, the last error response is returned.

## Server URL, HTTP client and debugging

`serverURL` overrides the default `https://api.img-src.io`, for the client or for one call.

`httpClient` takes an `HTTPClient`, which wraps `fetch`. Give it a `fetcher` to use another HTTP library or to fake responses in tests, and add hooks around each request:

```typescript
import { Imgsrc } from "@img-src/sdk";
import { HTTPClient } from "@img-src/sdk/lib/http.js";

const httpClient = new HTTPClient({ fetcher: (request) => fetch(request) });
httpClient.addHook("beforeRequest", (request) => {
  request.headers.set("x-request-source", "my-app");
});
httpClient.addHook("requestError", (error, request) => {
  console.error(`${request.method} ${request.url} failed:`, error);
});

const imgsrc = new Imgsrc({ bearerAuth: process.env["IMGSRC_API_KEY"], httpClient });
```

`debugLogger: console` logs every request and response. Credential headers print as `[REDACTED]`, but bodies and URLs are logged as they are, so keep it out of production.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report API problems and request new endpoints in this repository's issues.

## License

MIT
