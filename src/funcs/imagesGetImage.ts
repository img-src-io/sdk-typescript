import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Get image metadata
 *
 * @remarks
 * Returns an image's metadata, CDN URLs and visibility.
 */
export function imagesGetImage(
  client: ImgsrcCore,
  id: string,
  options?: RequestOptions,
): APIPromise<Result<operations.GetImageResponse, APIError>> {
  return new APIPromise(callOperation<operations.GetImageResponse>(client, {
    method: "GET",
    path: "/api/v1/images/{id}",
    pathParams: { id },
    status: 200,
    result: { key: "metadataResponse", schema: components.MetadataResponse$inboundSchema },
  }, options));
}
