import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Delete image
 *
 * @remarks
 * Deletes an image and all of its paths.
 */
export function imagesDeleteImage(
  client: ImgsrcCore,
  id: string,
  options?: RequestOptions,
): APIPromise<Result<operations.DeleteImageResponse, APIError>> {
  return new APIPromise(callOperation<operations.DeleteImageResponse>(client, {
    method: "DELETE",
    path: "/api/v1/images/{id}",
    pathParams: { id },
    status: 200,
    result: { key: "deleteResponse", schema: components.DeleteResponse$inboundSchema },
  }, options));
}
