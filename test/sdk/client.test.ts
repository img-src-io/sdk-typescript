import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { inspect } from "node:util";
import { HTTPClient, Imgsrc } from "../../src/index.js";
import { API_KEY, json, sdkWith, uploaded } from "../helpers.js";
import { SDK_METADATA } from "../../src/lib/config.js";
import pkg from "../../package.json" with { type: "json" };
import { imagesDeleteImagePath } from "../../src/funcs/imagesDeleteImagePath.js";
import { imagesGetImage } from "../../src/funcs/imagesGetImage.js";
import { imagesUploadImage } from "../../src/funcs/imagesUploadImage.js";
import { presetsListPresets } from "../../src/funcs/presetsListPresets.js";
import { ErrorResponse } from "../../src/models/errors/errorresponse.js";
import {
  ConnectionError,
  InvalidRequestError,
  RequestAbortedError,
  RequestTimeoutError,
  UnexpectedClientError,
} from "../../src/models/errors/httpclienterrors.js";
import type { BackoffStrategy, RetryConfig } from "../../src/lib/retries.js";

// The shapes the API actually sends: optional keys are omitted, not null.
const notFound = {
  error: { code: "NOT_FOUND", message: "Image not found", status: 404 },
};
const unavailable = {
  error: { code: "UNAVAILABLE", message: "Try again", status: 503 },
};
const monthlyLimit = {
  error: { code: "LIMIT_EXCEEDED", message: "Monthly upload limit reached", status: 429 },
};
const listPage = {
  images: [
    {
      id: "img1",
      original_filename: "photo.png",
      size: 1024,
      uploaded_at: "2026-12-01T00:00:00.000Z",
      url: "/api/v1/images/img1",
      cdn_url: "https://img-src.io/i/john/photo.webp",
      paths: ["photo.png"],
      visibility: "public",
    },
  ],
  folders: [{ name: "blog", image_count: 2 }],
  total: 1,
  limit: 50,
  offset: 0,
  has_more: false,
};

describe("responses with omitted optional fields", () => {
  it("parses a list page whose optional keys are absent", async () => {
    const { sdk } = sdkWith(async () => json(200, listPage));
    const page = await sdk.images.listImages();
    const list = page.imageListResponse!;
    expect(list.images[0]!.id).toBe("img1");
    expect(list.images[0]!.sanitizedFilename).toBeUndefined();
    expect(list.images[0]!.activeSignedUrl).toBeUndefined();
    expect(list.pathFilter).toBeUndefined();
  });

  it("raises ErrorResponse for an API error without a path field", async () => {
    const { sdk } = sdkWith(async () => json(404, notFound));
    const err = await sdk.images.getImage("missing").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErrorResponse);
    expect((err as ErrorResponse).message).toBe("Image not found");
  });
});

describe("credentials", () => {
  it("sends the key, but keeps it out of results and errors", async () => {
    const { sdk, calls } = sdkWith(async (req) =>
      req.url.endsWith("/missing") ? json(404, notFound) : json(200, listPage),
    );
    const page = await sdk.images.listImages();
    const err = (await sdk.images
      .getImage("missing")
      .catch((e: unknown) => e)) as ErrorResponse;

    expect(calls[0]!.headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
    for (const value of [page, err]) {
      expect(inspect(value, { depth: 10 })).not.toContain(API_KEY);
    }
    const metaReq = err.httpMeta.request;
    expect(metaReq.headers.get("authorization")).toBeNull();
    expect(metaReq.method).toBe("GET");
    expect(metaReq.url).toBe("https://api.img-src.io/api/v1/images/missing");
  });

  it("keeps the key out of $inspect()'s request", async () => {
    const { sdk } = sdkWith(async () => json(200, { presets: [], total: 0 }));
    const [, call] = await presetsListPresets(sdk).$inspect();
    expect(call.status).toBe("complete");
    if (call.status === "complete") {
      expect(call.request.headers.get("authorization")).toBeNull();
    }
  });

  it("returns an error Result for a key a header cannot carry", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage), {
      bearerAuth: "imgsrc_abc\u2026",
    });
    const res = await presetsListPresets(sdk);
    expect(res.ok).toBe(false);
    expect(res.error).toBeInstanceOf(UnexpectedClientError);
    expect(calls).toHaveLength(0);
  });

  it("redacts credentials in debug logs", async () => {
    const lines: string[] = [];
    const record = (...args: unknown[]) => {
      lines.push(args.map((a) => String(a)).join(" "));
    };
    const { sdk } = sdkWith(
      async () =>
        new Response(JSON.stringify(listPage), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "set-cookie": "session=abc123",
          },
        }),
      { debugLogger: { log: record, group: record, groupEnd: () => {} } },
    );
    await sdk.images.listImages();
    const out = lines.join("\n");
    expect(out).not.toContain(API_KEY);
    expect(out).not.toContain("abc123");
    expect(out).toContain("authorization: [REDACTED]");
  });
});

// A fetch that never answers until its request is aborted, like one on a dead
// connection.
const hang = (req: Request) =>
  new Promise<Response>((_, reject) => {
    req.signal.addEventListener("abort", () => reject(req.signal.reason));
  });

const backoff = (
  over: Partial<BackoffStrategy> = {},
): Extract<RetryConfig, { strategy: "backoff" }> => ({
  strategy: "backoff",
  backoff: {
    initialInterval: 10,
    maxInterval: 20,
    exponent: 1,
    maxElapsedTime: 2000,
    ...over,
  },
});

// Timer tests run on a fake clock, so waits cost no real time. `settle` runs
// the clock until `call` is done and returns its value (or its error) and the
// fake time it took.
async function settle<T>(call: Promise<T>) {
  const started = Date.now();
  const outcome = call.then(
    (value) => ({ value, error: undefined, ms: Date.now() - started }),
    (error: unknown) => ({ value: undefined, error, ms: Date.now() - started }),
  );
  await vi.runAllTimersAsync();
  return outcome;
}

describe("timeouts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives each retry attempt its own timeout", async () => {
    let attempts = 0;
    const { sdk } = sdkWith(
      (req) => (++attempts > 1 ? Promise.resolve(json(200, listPage)) : hang(req)),
      {
        timeoutMs: 50,
        retryConfig: { ...backoff(), retryConnectionErrors: true },
      },
    );
    const { value, ms } = await settle(sdk.images.listImages());
    expect(value!.imageListResponse!.total).toBe(1);
    expect(attempts).toBe(2);
    // The first attempt's 50 ms timeout plus at most 20 ms of backoff.
    expect(ms).toBeLessThanOrEqual(70);
  });

  it("still reports a timeout when every attempt times out", async () => {
    const { sdk } = sdkWith(hang, { timeoutMs: 30 });
    const { error, ms } = await settle(sdk.images.listImages());
    expect(error).toBeInstanceOf(RequestTimeoutError);
    expect(ms).toBe(30);
  });

  it("applies a per-call timeoutMs over the SDK's", async () => {
    const { sdk } = sdkWith(hang, { timeoutMs: 5000 });
    const { error, ms } = await settle(sdk.images.listImages(undefined, undefined, undefined, { timeoutMs: 40 }));
    expect(error).toBeInstanceOf(RequestTimeoutError);
    expect(ms).toBe(40);
  });

  it("reports a timeout while the body is still arriving", async () => {
    // Like real fetch, aborting the request errors the body stream.
    const { sdk } = sdkWith(
      async (req) =>
        new Response(
          new ReadableStream({
            start(c) {
              req.signal.addEventListener("abort", () => c.error(req.signal.reason));
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      { timeoutMs: 30 },
    );
    const { error } = await settle(sdk.images.listImages());
    expect(error).toBeInstanceOf(RequestTimeoutError);
  });

  it("stops the timer once the response is read", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage), {
      timeoutMs: 20,
    });
    await sdk.images.listImages();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60);
    expect(calls[0]!.signal.aborted).toBe(false);
  });

  it("lets a caller's signal replace the timeout", async () => {
    const { sdk } = sdkWith(
      () => new Promise((resolve) => setTimeout(() => resolve(json(200, listPage)), 100)),
      { timeoutMs: 10 },
    );
    const { value, ms } = await settle(
      sdk.images.listImages(undefined, undefined, undefined, {
        signal: new AbortController().signal,
      }),
    );
    expect(value!.imageListResponse!.total).toBe(1);
    expect(ms).toBe(100);
  });
});

describe("retries", () => {
  beforeEach(() => {
    // A whole second, so an HTTP-date Retry-After is exact.
    vi.useFakeTimers({ now: new Date("2026-12-01T00:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const rateLimited = (retryAfter: string) =>
    json(
      429,
      {
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Please try again later.",
          status: 429,
          retry_after: 1764547260,
        },
      },
      { "retry-after": retryAfter },
    );

  // Answers each attempt with the next response and records when it came.
  function scripted(...responses: (() => Response | Promise<Response>)[]) {
    const sentAt: number[] = [];
    const started = Date.now();
    const fetcher = async () => {
      sentAt.push(Date.now() - started);
      const next = responses[Math.min(sentAt.length, responses.length) - 1]!;
      return next();
    };
    return { fetcher, sentAt };
  }

  it("waits a 429's Retry-After seconds, then retries", async () => {
    const { fetcher, sentAt } = scripted(
      () => rateLimited("2"),
      () => json(200, listPage),
    );
    const { sdk } = sdkWith(fetcher, { retryConfig: { strategy: "backoff" } });
    const { value } = await settle(sdk.images.listImages());
    expect(value!.imageListResponse!.total).toBe(1);
    expect(sentAt).toEqual([0, 2000]);
  });

  it("accepts Retry-After as an HTTP date", async () => {
    const { fetcher, sentAt } = scripted(
      () => rateLimited(new Date(Date.now() + 3000).toUTCString()),
      () => json(200, listPage),
    );
    const { sdk } = sdkWith(fetcher, { retryConfig: { strategy: "backoff" } });
    await settle(sdk.images.listImages());
    expect(sentAt).toEqual([0, 3000]);
  });

  it("caps a long Retry-After at maxInterval", async () => {
    const { fetcher, sentAt } = scripted(
      () => rateLimited("30"),
      () => json(200, listPage),
    );
    const { sdk } = sdkWith(fetcher, {
      retryConfig: backoff({ maxInterval: 1000, maxElapsedTime: 60_000 }),
    });
    await settle(sdk.images.listImages());
    expect(sentAt).toEqual([0, 1000]);
  });

  it("raises the last 429 once its Retry-After outlasts maxElapsedTime", async () => {
    const { fetcher, sentAt } = scripted(() => rateLimited("1"));
    const { sdk } = sdkWith(fetcher, {
      retryConfig: backoff({ maxInterval: 60_000, maxElapsedTime: 2500 }),
    });
    const { error, ms } = await settle(sdk.images.listImages());
    // At 2000 ms only 500 ms are left, less than the 1 s it asks for.
    expect(sentAt).toEqual([0, 1000, 2000]);
    expect(ms).toBe(2000);
    expect(error).toBeInstanceOf(ErrorResponse);
    const err = error as ErrorResponse;
    expect(err.error.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(err.error.retryAfter).toBe(1764547260);
    expect(err.httpMeta.response.headers.get("retry-after")).toBe("1");
  });

  it("returns a 429 at once when its Retry-After is longer than maxElapsedTime", async () => {
    const { fetcher, sentAt } = scripted(
      () => rateLimited("3600"),
      () => json(200, listPage),
    );
    const { sdk } = sdkWith(fetcher, {
      retryConfig: backoff({ maxInterval: 1000, maxElapsedTime: 60_000 }),
    });
    const { error, ms } = await settle(sdk.images.listImages());
    expect((error as ErrorResponse).error.code).toBe("RATE_LIMIT_EXCEEDED");
    expect([sentAt, ms]).toEqual([[0], 0]);
  });

  it("cuts the last backoff wait to the time left in maxElapsedTime", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { fetcher, sentAt } = scripted(() => json(503, unavailable));
    const { sdk } = sdkWith(fetcher, {
      retryConfig: backoff({
        initialInterval: 1000,
        maxInterval: 60_000,
        exponent: 1,
        maxElapsedTime: 2500,
      }),
    });
    const { error, ms } = await settle(sdk.images.listImages());
    expect(error).toBeInstanceOf(ErrorResponse);
    // Waits of 0, 1000 and then 2000 ms, the last cut to the 1500 ms left.
    expect(sentAt).toEqual([0, 0, 1000, 2500]);
    expect(ms).toBe(2500);
  });

  it.each([
    ["a 404", () => json(404, notFound), undefined],
    ["a 429 left out of retryCodes", () => rateLimited("1"), ["503"]],
    // The monthly upload limit: waiting does not lift it, so no Retry-After.
    ["a 429 without Retry-After", () => json(429, monthlyLimit), undefined],
  ])("does not retry %s", async (_label, response, retryCodes) => {
    const { fetcher, sentAt } = scripted(response, () => json(200, listPage));
    const { sdk } = sdkWith(fetcher, { retryConfig: backoff() });
    const { error } = await settle(
      imagesGetImage(sdk, "img1", retryCodes ? { retryCodes } : undefined).then(
        (r) => (r.ok ? r.value : Promise.reject(r.error)),
      ),
    );
    expect(error).toBeInstanceOf(ErrorResponse);
    expect(sentAt).toEqual([0]);
  });

  it("retries only when a retry policy is set, per SDK or per call", async () => {
    const first = scripted(() => json(503, unavailable), () => json(200, listPage));
    const { sdk } = sdkWith(first.fetcher);
    const { error } = await settle(sdk.images.listImages());
    expect(error).toBeInstanceOf(ErrorResponse);
    expect(first.sentAt).toHaveLength(1);

    const second = scripted(() => json(503, unavailable), () => json(200, listPage));
    const { sdk: sdk2 } = sdkWith(second.fetcher);
    const { value } = await settle(
      sdk2.images.listImages(undefined, undefined, undefined, { retries: backoff() }),
    );
    expect(value!.imageListResponse!.total).toBe(1);
    expect(second.sentAt).toHaveLength(2);
  });

  it("sends the whole upload again on a retry", async () => {
    const { fetcher } = scripted(
      () => rateLimited("1"),
      () => json(201, uploaded),
    );
    const { sdk, calls } = sdkWith(fetcher, { retryConfig: backoff() });
    const { value } = await settle(
      imagesUploadImage(sdk, {
        file: { fileName: "photo.png", content: new Uint8Array([137, 80, 78, 71]) },
        targetPath: "blog",
      }),
    );
    expect(value!.ok).toBe(true);
    expect(calls).toHaveLength(2);
    for (const req of calls) {
      const form = await req.formData();
      const file = form.get("file") as File;
      expect([file.name, file.size, form.get("target_path")]).toEqual([
        "photo.png",
        4,
        "blog",
      ]);
    }
  });

  it("retries a connection error only with retryConnectionErrors", async () => {
    const dropped = () => Promise.reject(new TypeError("fetch failed"));
    const off = scripted(dropped, () => json(200, listPage));
    const { sdk } = sdkWith(off.fetcher, { retryConfig: backoff() });
    const { error } = await settle(sdk.images.listImages());
    expect(error).toBeInstanceOf(ConnectionError);
    expect(off.sentAt).toHaveLength(1);

    const on = scripted(dropped, () => json(200, listPage));
    const { sdk: sdk2 } = sdkWith(on.fetcher, {
      retryConfig: { ...backoff(), retryConnectionErrors: true },
    });
    const { value } = await settle(sdk2.images.listImages());
    expect(value!.imageListResponse!.total).toBe(1);
    expect(on.sentAt).toHaveLength(2);
  });

  // POST is not idempotent: a second upload after the API stored the first
  // fails as DUPLICATE_IMAGE, and a second signed URL is a second URL.
  const upload = (sdk: Imgsrc) =>
    imagesUploadImage(sdk, {
      file: { fileName: "photo.png", content: new Uint8Array([137, 80, 78, 71]) },
    });

  it.each([500, 502, 503, 504])("does not retry an upload on a %i", async (status) => {
    const { fetcher, sentAt } = scripted(
      () => json(status, unavailable),
      () => json(201, uploaded),
    );
    const { sdk } = sdkWith(fetcher, { retryConfig: backoff() });
    const { value } = await settle(upload(sdk));
    expect(value!.ok).toBe(false);
    expect(sentAt).toEqual([0]);
  });

  it("does not retry an upload whose connection failed after it was sent", async () => {
    const reset = () =>
      Promise.reject(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }),
        }),
      );
    const dropped = scripted(reset, () => json(201, uploaded));
    const { sdk } = sdkWith(dropped.fetcher, {
      retryConfig: { ...backoff(), retryConnectionErrors: true },
    });
    const first = await settle(upload(sdk));
    expect(first.value!.ok).toBe(false);
    expect(!first.value!.ok && first.value!.error).toBeInstanceOf(ConnectionError);
    expect(dropped.sentAt).toHaveLength(1);

    let attempts = 0;
    const { sdk: sdk2 } = sdkWith(
      (req) => (++attempts > 1 ? Promise.resolve(json(201, uploaded)) : hang(req)),
      { timeoutMs: 50, retryConfig: { ...backoff(), retryConnectionErrors: true } },
    );
    const timedOut = await settle(upload(sdk2));
    expect(!timedOut.value!.ok && timedOut.value!.error).toBeInstanceOf(RequestTimeoutError);
    expect(attempts).toBe(1);
  });

  // The shapes Node's fetch (undici) rejects with when no connection was made.
  it.each([
    ["refused", { code: "ECONNREFUSED" }],
    ["refused on every address", Object.assign(new AggregateError([]), { code: "ECONNREFUSED" })],
    ["a DNS failure", { code: "ENOTFOUND" }],
    ["a connect timeout", { code: "UND_ERR_CONNECT_TIMEOUT" }],
  ])("retries an upload whose connection was never made: %s", async (_label, cause) => {
    const refused = () =>
      scripted(
        () => Promise.reject(new TypeError("fetch failed", { cause })),
        () => json(201, uploaded),
      );
    const off = refused();
    const { sdk } = sdkWith(off.fetcher, { retryConfig: backoff() });
    expect((await settle(upload(sdk))).value!.ok).toBe(false);
    expect(off.sentAt).toHaveLength(1);

    const on = refused();
    const { sdk: sdk2 } = sdkWith(on.fetcher, {
      retryConfig: { ...backoff(), retryConnectionErrors: true },
    });
    const { value } = await settle(upload(sdk2));
    expect(value!.ok).toBe(true);
    expect(on.sentAt).toHaveLength(2);
  });

  // A response whose body is still on the wire, as fetch returns it: undici
  // frees the connection only once the body is read or cancelled.
  function onTheWire(res: Response) {
    const state = { cancelled: false };
    const bytes = res.arrayBuffer();
    const body = new ReadableStream<Uint8Array>(
      {
        async pull(c) {
          c.enqueue(new Uint8Array(await bytes));
          c.close();
        },
        cancel() {
          state.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const response = new Response(body, { status: res.status, headers: res.headers });
    return { response, state };
  }

  it("cancels the body of a response it retries, not of the one it returns", async () => {
    const retried = onTheWire(rateLimited("1"));
    const returned = onTheWire(json(200, listPage));
    const { fetcher } = scripted(() => retried.response, () => returned.response);
    const { sdk } = sdkWith(fetcher, { retryConfig: { strategy: "backoff" } });
    const { value } = await settle(sdk.images.listImages());
    expect(value!.imageListResponse!.total).toBe(1);
    expect(retried.state.cancelled).toBe(true);
    expect(returned.state.cancelled).toBe(false);
  });

  it("cancels the retried response's body when the caller aborts during the backoff", async () => {
    const retried = onTheWire(rateLimited("60"));
    const { fetcher } = scripted(() => retried.response);
    const { sdk } = sdkWith(fetcher, { retryConfig: { strategy: "backoff" } });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const { error } = await settle(
      sdk.images.listImages(undefined, undefined, undefined, {
        signal: controller.signal,
      }),
    );
    expect(error).toBeInstanceOf(RequestAbortedError);
    expect(retried.state.cancelled).toBe(true);
  });

  it("still retries when a custom fetcher's body cannot be cancelled", async () => {
    // node-fetch's body is a Node Readable, which has no cancel().
    const nodeStyle = json(503, unavailable);
    Object.defineProperty(nodeStyle, "body", { value: { pipe() {} } });
    const { fetcher, sentAt } = scripted(() => nodeStyle, () => json(200, listPage));
    const { sdk } = sdkWith(fetcher, { retryConfig: backoff() });
    const { value } = await settle(sdk.images.listImages());
    expect(value!.imageListResponse!.total).toBe(1);
    expect(sentAt).toHaveLength(2);
  });

  it("reads the last response's body when it gives up", async () => {
    const attempts = [onTheWire(rateLimited("1")), onTheWire(rateLimited("1"))];
    const { fetcher } = scripted(...attempts.map((a) => () => a.response));
    const { sdk } = sdkWith(fetcher, {
      retryConfig: backoff({ maxInterval: 60_000, maxElapsedTime: 1500 }),
    });
    const { error } = await settle(sdk.images.listImages());
    expect((error as ErrorResponse).error.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(attempts.map((a) => a.state.cancelled)).toEqual([true, false]);
  });

  it("stops waiting as soon as the caller aborts during a backoff", async () => {
    const { fetcher, sentAt } = scripted(() => rateLimited("60"));
    const { sdk } = sdkWith(fetcher, { retryConfig: { strategy: "backoff" } });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const { error, ms } = await settle(
      sdk.images.listImages(undefined, undefined, undefined, {
        signal: controller.signal,
      }),
    );
    expect(error).toBeInstanceOf(RequestAbortedError);
    expect(ms).toBe(100);
    expect(sentAt).toEqual([0]);
  });
});

describe("aborts and connection errors", () => {
  it("raises RequestAbortedError for an aborted signal", async () => {
    const { sdk } = sdkWith(async () => json(200, listPage));
    const controller = new AbortController();
    controller.abort();
    await expect(
      sdk.images.listImages(undefined, undefined, undefined, {
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(RequestAbortedError);
  });

  it("returns ConnectionError in a Result when fetch fails", async () => {
    const { sdk } = sdkWith(() => Promise.reject(new TypeError("fetch failed")));
    const res = await imagesGetImage(sdk, "img1");
    expect(res.ok).toBe(false);
    expect(res.error).toBeInstanceOf(ConnectionError);
  });
});

describe("server URL and headers", () => {
  it("keeps the base path of a custom serverURL", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage), {
      serverURL: "https://proxy.example.com/img-src/",
    });
    await sdk.images.listImages(5);
    expect(calls[0]!.url).toBe("https://proxy.example.com/img-src/api/v1/images?limit=5");
  });

  it("uses a per-call serverURL over the SDK's", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage));
    await sdk.images.listImages(undefined, undefined, undefined, {
      serverURL: "http://localhost:8787",
    });
    expect(calls[0]!.url).toBe("http://localhost:8787/api/v1/images");
  });

  it("refuses an invalid per-call serverURL before sending", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage));
    const res = await presetsListPresets(sdk, { serverURL: "not a url" });
    expect(res.error).toBeInstanceOf(InvalidRequestError);
    expect(calls).toHaveLength(0);
  });

  it("rejects an unknown serverIdx when the SDK is created", () => {
    expect(() => new Imgsrc({ serverIdx: 3 })).toThrow("Invalid server index 3");
  });

  it("sends a custom userAgent and per-call headers", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage), {
      userAgent: "my-app/1.0",
    });
    await sdk.images.listImages(undefined, undefined, undefined, {
      headers: { "x-request-id": "abc" },
    });
    expect(calls[0]!.headers.get("user-agent")).toBe("my-app/1.0");
    expect(calls[0]!.headers.get("x-request-id")).toBe("abc");
  });

  it.each([
    ["adds the Bearer scheme to a bare key", "imgsrc_k", "Bearer imgsrc_k"],
    ["keeps a key that already has it", "bearer imgsrc_k", "bearer imgsrc_k"],
    ["sends no header without a key", undefined, null],
  ])("%s", async (_label, bearerAuth, header) => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage), { bearerAuth });
    await sdk.images.listImages();
    expect(calls[0]!.headers.get("authorization")).toBe(header);
  });

  it("returns an error Result when the bearerAuth callback throws", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, listPage), {
      bearerAuth: () => Promise.reject(new Error("vault down")),
    });
    const res = await presetsListPresets(sdk);
    expect(res.error).toBeInstanceOf(UnexpectedClientError);
    expect((res.error as UnexpectedClientError).cause).toEqual(new Error("vault down"));
    expect(calls).toHaveLength(0);
  });
});

describe("HTTPClient hooks", () => {
  it("runs beforeRequest, response and requestError hooks until removed", async () => {
    let fail = false;
    const { sdk, calls, httpClient } = sdkWith(async () => {
      if (fail) throw new TypeError("fetch failed");
      return json(200, listPage);
    });
    const seen: string[] = [];
    const addHeader = (req: Request) => {
      const next = new Request(req);
      next.headers.set("x-trace", "t1");
      return next;
    };
    const onResponse = (res: Response) => {
      seen.push(`response ${res.status}`);
    };
    const onError = (err: unknown) => {
      seen.push(`error ${(err as Error).message}`);
    };
    httpClient
      .addHook("beforeRequest", addHeader)
      .addHook("response", onResponse)
      .addHook("requestError", onError);

    await sdk.images.listImages();
    fail = true;
    await sdk.images.listImages().catch(() => {});
    httpClient
      .removeHook("beforeRequest", addHeader)
      .removeHook("response", onResponse)
      .removeHook("requestError", onError);
    await sdk.images.listImages().catch(() => {});

    expect(seen).toEqual(["response 200", "error fetch failed"]);
    expect(calls.map((c) => c.headers.get("x-trace"))).toEqual(["t1", "t1", null]);
  });

  it("gives a clone the hooks registered so far, but not later ones", async () => {
    const seen: string[] = [];
    const parent = new HTTPClient({ fetcher: async () => json(200, listPage) });
    parent.addHook("response", () => {
      seen.push("parent");
    });
    const child = parent.clone();
    parent.addHook("response", () => {
      seen.push("parent-only");
    });
    await new Imgsrc({ bearerAuth: API_KEY, httpClient: child }).images.listImages();
    expect(seen).toEqual(["parent"]);
  });
});

describe("path parameters", () => {
  it.each([
    ["deleteImagePath username '..'", (s: Imgsrc) => s.images.deleteImagePath("..", "abc")],
    ["deleteImagePath filepath '.'", (s: Imgsrc) => s.images.deleteImagePath("john", ".")],
    ["getImage ''", (s: Imgsrc) => s.images.getImage("")],
    ["deletePreset '..'", (s: Imgsrc) => s.presets.deletePreset("..")],
    ["deleteImagePath filepath with a leading '/'", (s: Imgsrc) => s.images.deleteImagePath("john", "/a.png")],
    ["deleteImagePath filepath with a trailing '/'", (s: Imgsrc) => s.images.deleteImagePath("john", "blog/")],
    ["deleteImagePath filepath with '//'", (s: Imgsrc) => s.images.deleteImagePath("john", "blog//a.png")],
  ])("rejects a dot or empty segment: %s", async (_label, call) => {
    const { sdk, calls } = sdkWith(async () => json(200, {}));
    await expect(call(sdk)).rejects.toBeInstanceOf(InvalidRequestError);
    expect(calls).toHaveLength(0);
  });

  it("returns an error Result from standalone functions instead of rejecting", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, {}));
    const result = await imagesDeleteImagePath(sdk, "..", "abc");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(InvalidRequestError);
    expect(calls).toHaveLength(0);
  });

  it("rejects a dot segment inside a nested filepath", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, {}));
    await expect(
      sdk.images.deleteImagePath("john", "blog/../a.png"),
    ).rejects.toBeInstanceOf(InvalidRequestError);
    expect(calls).toHaveLength(0);
  });

  it("encodes characters inside a segment, but not the slashes between", async () => {
    const { sdk, calls } = sdkWith(async () => json(404, {}));
    await sdk.images.deleteImagePath("john", "blog/a b#1?.png").catch(() => {});
    expect(new URL(calls[0]!.url).pathname).toBe(
      "/api/v1/images/path/john/blog/a%20b%231%3F.png",
    );
  });
});

describe("SDK metadata", () => {
  it("reports the package version in the User-Agent", () => {
    expect(SDK_METADATA.sdkVersion).toBe(pkg.version);
    expect(SDK_METADATA.userAgent).toBe(`@img-src/sdk/${pkg.version} (typescript)`);
  });
});
