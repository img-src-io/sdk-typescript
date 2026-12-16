import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Search images
 *
 * @remarks
 * Searches the caller's images by original filename (case-insensitive substring match).
 */
export function imagesSearchImages(
  client: ImgsrcCore,
  q: string,
  limit?: number | undefined,
  options?: RequestOptions,
): APIPromise<Result<operations.SearchImagesResponse, APIError>> {
  return new APIPromise(callOperation<operations.SearchImagesResponse>(client, {
    method: "GET",
    path: "/api/v1/images/search",
    query: { q, limit },
    status: 200,
    result: { key: "searchResponse", schema: components.SearchResponse$inboundSchema },
  }, options));
}
