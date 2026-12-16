import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Get preset
 *
 * @remarks
 * Returns one preset by its ID. Requires the Pro plan.
 */
export function presetsGetPreset(
  client: ImgsrcCore,
  id: string,
  options?: RequestOptions,
): APIPromise<Result<operations.GetPresetResponse, APIError>> {
  return new APIPromise(callOperation<operations.GetPresetResponse>(client, {
    method: "GET",
    path: "/api/v1/settings/presets/{id}",
    pathParams: { id },
    status: 200,
    result: { key: "preset", schema: components.Preset$inboundSchema },
  }, options));
}
