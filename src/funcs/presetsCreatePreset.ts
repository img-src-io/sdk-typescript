import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Create preset
 *
 * @remarks
 * Creates a transformation preset. Requires the Pro plan.
 */
export function presetsCreatePreset(
  client: ImgsrcCore,
  request: components.CreatePresetRequest,
  options?: RequestOptions,
): APIPromise<Result<operations.CreatePresetResponse, APIError>> {
  return new APIPromise(callOperation<operations.CreatePresetResponse>(client, {
    method: "POST",
    path: "/api/v1/settings/presets",
    json: { schema: components.CreatePresetRequest$outboundSchema, value: request },
    status: 201,
    result: { key: "preset", schema: components.Preset$inboundSchema },
  }, options));
}
