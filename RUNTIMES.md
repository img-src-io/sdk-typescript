# Supported JavaScript runtimes

The SDK needs ECMAScript 2020 or newer and these platform features:

- [Web Fetch API][web-fetch], including `FormData` and `File`
- [Web Streams API][web-streams], in particular `ReadableStream`
- [Async iterables][async-iter] through `Symbol.asyncIterator`

[web-fetch]: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API
[web-streams]: https://developer.mozilla.org/en-US/docs/Web/API/Streams_API
[async-iter]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols#the_async_iterator_and_async_iterable_protocols

Supported runtimes:

- Node.js 20 and later (CI tests 20, 22 and 24)
- Evergreen browsers: Chrome, Safari, Edge, Firefox
- Bun 1 and later
- Deno 1.39 and later

## Recommended TypeScript compiler options

These options give static types for async iterables, streams and the fetch
API ([`for await...of`][for-await-of], [`AbortSignal`][abort-signal],
[`Request`][request], [`Response`][response]):

[for-await-of]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/for-await...of
[abort-signal]: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal
[request]: https://developer.mozilla.org/en-US/docs/Web/API/Request
[response]: https://developer.mozilla.org/en-US/docs/Web/API/Response

```jsonc
{
  "compilerOptions": {
    "target": "es2020", // or higher
    "lib": ["es2020", "dom", "dom.iterable"]
  }
}
```
