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
