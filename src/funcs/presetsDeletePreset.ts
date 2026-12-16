import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Delete preset
 *
 * @remarks
 * Deletes a preset by its name (not its ID), the name used in `?p:name`
 * URLs. Requires the Pro plan.
 */
export function presetsDeletePreset(
  client: ImgsrcCore,
  name: string,
  options?: RequestOptions,
): APIPromise<Result<operations.DeletePresetResponse, APIError>> {
  return new APIPromise(callOperation<operations.DeletePresetResponse>(client, {
    method: "DELETE",
    path: "/api/v1/settings/presets/{name}",
    pathParams: { name },
    status: 200,
    result: { key: "deletePresetResponse", schema: components.DeletePresetResponse$inboundSchema },
  }, options));
}
