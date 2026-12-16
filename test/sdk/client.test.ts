import { describe, it, expect } from "vitest";
import { inspect } from "node:util";
import { Imgsrc } from "../../src/index.js";
import { SDK_METADATA } from "../../src/lib/config.js";
import pkg from "../../package.json" with { type: "json" };
import { HTTPClient } from "../../src/lib/http.js";
import { ImgsrcCore } from "../../src/core.js";
import { imagesDeleteImagePath } from "../../src/funcs/imagesDeleteImagePath.js";
import { ErrorResponse } from "../../src/models/errors/errorresponse.js";
import {
  InvalidRequestError,
  RequestTimeoutError,
} from "../../src/models/errors/httpclienterrors.js";

// These tests drive the real SDK end to end and fake only fetch.

const API_KEY = "imgsrc_test_secret_key";

type Fetcher = (req: Request) => Promise<Response>;

function sdkWith(fetcher: Fetcher, extra: Record<string, unknown> = {}) {
  const calls: Request[] = [];
  const sdk = new Imgsrc({
    bearerAuth: API_KEY,
    httpClient: new HTTPClient({
      fetcher: (input) => {
        const req = input as Request;
        calls.push(req);
        // Like real fetch, refuse a request whose signal is already aborted.
        if (req.signal.aborted) return Promise.reject(req.signal.reason);
        return fetcher(req);
      },
    }),
    ...extra,
  });
  return { sdk, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

// The shapes the API actually sends: optional keys are omitted, not null.
const notFound = {
  error: { code: "NOT_FOUND", message: "Image not found", status: 404 },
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

describe("timeouts with retries", () => {
  it("gives each retry attempt its own timeout", async () => {
    let attempts = 0;
    const { sdk } = sdkWith(
      (req) => {
        attempts++;
        if (attempts > 1) return Promise.resolve(json(200, listPage));
        // First attempt hangs until the timeout aborts it.
        return new Promise((_, reject) => {
          req.signal.addEventListener("abort", () => {
            reject(req.signal.reason);
          });
        });
      },
      {
        timeoutMs: 50,
        retryConfig: {
          strategy: "backoff",
          backoff: {
            initialInterval: 10,
            maxInterval: 20,
            exponent: 1,
            maxElapsedTime: 2000,
          },
          retryConnectionErrors: true,
        },
      },
    );
    const started = Date.now();
    const page = await sdk.images.listImages();
    expect(page.imageListResponse!.total).toBe(1);
    expect(attempts).toBe(2);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("still reports a timeout when every attempt times out", async () => {
    const { sdk } = sdkWith(
      (req) =>
        new Promise((_, reject) => {
          req.signal.addEventListener("abort", () => {
            reject(req.signal.reason);
          });
        }),
      { timeoutMs: 30 },
    );
    await expect(sdk.images.listImages()).rejects.toBeInstanceOf(
      RequestTimeoutError,
    );
  });
});

describe("path parameters", () => {
  it.each([
    ["deleteImagePath username '..'", (s: Imgsrc) => s.images.deleteImagePath("..", "abc")],
    ["deleteImagePath filepath '.'", (s: Imgsrc) => s.images.deleteImagePath("john", ".")],
    ["getImage ''", (s: Imgsrc) => s.images.getImage("")],
    ["deletePreset '..'", (s: Imgsrc) => s.presets.deletePreset("..")],
  ])("rejects a dot or empty segment: %s", async (_label, call) => {
    const { sdk, calls } = sdkWith(async () => json(200, {}));
    await expect(call(sdk)).rejects.toBeInstanceOf(InvalidRequestError);
    expect(calls).toHaveLength(0);
  });

  it("returns an error Result from standalone functions instead of rejecting", async () => {
    const core = new ImgsrcCore({ bearerAuth: API_KEY });
    const result = await imagesDeleteImagePath(core, "..", "abc");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeInstanceOf(InvalidRequestError);
  });

  it("still encodes slashes and dots inside a segment", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, { success: true, message: "deleted", deleted_at: "2026-12-01T00:00:00Z" }),
    );
    await sdk.images.deleteImagePath("john", "blog/../a.png").catch(() => {});
    expect(new URL(calls[0]!.url).pathname).toBe(
      "/api/v1/images/path/john/blog%2F..%2Fa.png",
    );
  });
});

describe("SDK metadata", () => {
  it("reports the package version in the User-Agent", () => {
    expect(SDK_METADATA.sdkVersion).toBe(pkg.version);
    expect(SDK_METADATA.userAgent).toContain(` ${pkg.version} `);
  });
});
