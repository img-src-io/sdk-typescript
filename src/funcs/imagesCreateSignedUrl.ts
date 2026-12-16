import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Create signed URL
 *
 * @remarks
 * Creates a time-limited signed URL for an image. Requires the Pro plan.
 *
 * Without `body`, the URL expires after the API default of 3600 seconds.
 */
export function imagesCreateSignedUrl(
  client: ImgsrcCore,
  id: string,
  body?: components.CreateSignedUrlRequest | undefined,
  options?: RequestOptions,
): APIPromise<Result<operations.CreateSignedUrlResponse, APIError>> {
  return new APIPromise(callOperation<operations.CreateSignedUrlResponse>(client, {
    method: "POST",
    path: "/api/v1/images/{id}/signed-url",
    pathParams: { id },
    json: { schema: components.CreateSignedUrlRequest$outboundSchema, value: body },
    status: 200,
    result: { key: "signedUrlResponse", schema: components.SignedUrlResponse$inboundSchema },
  }, options));
}
