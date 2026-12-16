# Standalone functions

Every method of the `Imgsrc` class is also a standalone function. A function
takes an `ImgsrcCore` client as its first argument and imports only the code
its operation needs, so a bundler drops every operation you don't call. Use
them when bundle size matters, as in browsers and serverless functions. The
class is otherwise the more convenient choice.

```typescript
import { ImgsrcCore } from "@img-src/sdk/core.js";
import { settingsGetSettings } from "@img-src/sdk/funcs/settingsGetSettings.js";

// Create one client and share it across the application.
const imgsrc = new ImgsrcCore({ bearerAuth: process.env["IMGSRC_API_KEY"] });

const res = await settingsGetSettings(imgsrc);
if (res.ok) {
  console.log(res.value.settingsResponse?.settings);
} else {
  console.log("settingsGetSettings failed:", res.error);
}
```

The README lists every function with its class method.

## Result types

A standalone function never throws for a known failure. It returns a
`Result<Value, APIError>`: `{ ok: true, value }` or `{ ok: false, error }`.
`APIError` (from `@img-src/sdk/models/errors`) is the union of the error
classes described in the README, so `res.error` has a precise type, where a
`catch` block would only see `unknown`.

Code can still throw on programming errors, such as a `TypeError` from a value
of the wrong type in plain JavaScript.

```typescript
import { imagesGetImage } from "@img-src/sdk/funcs/imagesGetImage.js";
import { ErrorResponse } from "@img-src/sdk/models/errors";

async function findImage(id: string) {
  const res = await imagesGetImage(imgsrc, id);
  if (!res.ok) {
    if (res.error instanceof ErrorResponse && res.error.error.code === "NOT_FOUND") {
      return null;
    }
    throw res.error;
  }
  return res.value.metadataResponse;
}
```
