import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * List presets
 *
 * @remarks
 * Returns all transformation presets of the caller. Requires the Pro plan.
 */
export function presetsListPresets(
  client: ImgsrcCore,
  options?: RequestOptions,
): APIPromise<Result<operations.ListPresetsResponse, APIError>> {
  return new APIPromise(callOperation<operations.ListPresetsResponse>(client, {
    method: "GET",
    path: "/api/v1/settings/presets",
    status: 200,
    result: { key: "listPresetsResponse", schema: components.ListPresetsResponse$inboundSchema },
  }, options));
}
