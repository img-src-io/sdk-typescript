import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Delete image path
 *
 * @remarks
 * Removes one path from an image. Removing the last path deletes the image.
 *
 * `filepath` may contain slashes for nested folders (`blog/2024/photo.png`);
 * each segment is percent-encoded on its own. `username` must be the
 * caller's own username.
 */
export function imagesDeleteImagePath(
  client: ImgsrcCore,
  username: string,
  filepath: string,
  options?: RequestOptions,
): APIPromise<Result<operations.DeleteImagePathResponse, APIError>> {
  return new APIPromise(callOperation<operations.DeleteImagePathResponse>(client, {
    method: "DELETE",
    path: "/api/v1/images/path/{username}/{filepath*}",
    pathParams: { username, filepath },
    status: 200,
    result: { key: "pathDeleteResponse", schema: components.PathDeleteResponse$inboundSchema },
  }, options));
}
