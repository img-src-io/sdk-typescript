import { Imgsrc } from "../src/index.js";
import type { SDKOptions } from "../src/lib/config.js";
import { HTTPClient } from "../src/lib/http.js";

// Tests drive the real SDK end to end and fake only fetch.

export const API_KEY = "imgsrc_test_secret_key";

type FakeFetch = (req: Request) => Promise<Response>;

export function sdkWith(fetcher: FakeFetch, extra: Partial<SDKOptions> = {}) {
  const calls: Request[] = [];
  const httpClient = new HTTPClient({
    fetcher: (input) => {
      const req = input as Request;
      calls.push(req);
      // Like real fetch, refuse a request whose signal is already aborted.
      if (req.signal.aborted) return Promise.reject(req.signal.reason);
      return fetcher(req);
    },
  });
  const sdk = new Imgsrc({ bearerAuth: API_KEY, httpClient, ...extra });
  return { sdk, calls, httpClient };
}

export const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

// An upload response shaped like the API's (no `dimensions`, which the API
// does not send), shared by the operation and retry tests.
export const ID = "abcdef1234567890";

export const links = { self: `/api/v1/images/${ID}`, delete: `/api/v1/images/${ID}` };
export const formats = {
  webp: "https://img-src.io/i/john/blog/2024/photo.webp",
  avif: "https://img-src.io/i/john/blog/2024/photo.avif",
  jpeg: "https://img-src.io/i/john/blog/2024/photo.jpg",
  png: "https://img-src.io/i/john/blog/2024/photo.png",
  jxl: "https://img-src.io/i/john/blog/2024/photo.jxl",
};
export const uploaded = {
  id: ID,
  hash: "f".repeat(64),
  url: "/john/blog/2024/photo.png",
  paths: ["blog/2024/photo.png"],
  is_new: true,
  size: 2048,
  format: "png",
  available_formats: formats,
  uploaded_at: "2026-12-01T00:00:00.000Z",
  visibility: "private",
  _links: links,
};
