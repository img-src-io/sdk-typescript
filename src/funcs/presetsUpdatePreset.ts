import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Update preset
 *
 * @remarks
 * Updates a preset by its ID. Fields left out keep their value. Requires the Pro plan.
 */
export function presetsUpdatePreset(
  client: ImgsrcCore,
  id: string,
  body?: components.UpdatePresetRequest | undefined,
  options?: RequestOptions,
): APIPromise<Result<operations.UpdatePresetResponse, APIError>> {
  return new APIPromise(callOperation<operations.UpdatePresetResponse>(client, {
    method: "PUT",
    path: "/api/v1/settings/presets/{id}",
    pathParams: { id },
    json: { schema: components.UpdatePresetRequest$outboundSchema, value: body },
    status: 200,
    result: { key: "preset", schema: components.Preset$inboundSchema },
  }, options));
}
