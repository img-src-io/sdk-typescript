import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Update image visibility
 *
 * @remarks
 * Makes an image public or private. Requires the Pro plan. Private images are served only through signed URLs.
 */
export function imagesUpdateImageVisibility(
  client: ImgsrcCore,
  id: string,
  body: components.UpdateVisibilityRequest,
  options?: RequestOptions,
): APIPromise<Result<operations.UpdateImageVisibilityResponse, APIError>> {
  return new APIPromise(callOperation<operations.UpdateImageVisibilityResponse>(client, {
    method: "PATCH",
    path: "/api/v1/images/{id}/visibility",
    pathParams: { id },
    json: { schema: components.UpdateVisibilityRequest$outboundSchema, value: body },
    status: 200,
    result: { key: "updateVisibilityResponse", schema: components.UpdateVisibilityResponse$inboundSchema },
  }, options));
}
