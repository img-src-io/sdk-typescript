import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Update user settings
 *
 * @remarks
 * Updates the caller's settings. Fields left out keep their value.
 */
export function settingsUpdateSettings(
  client: ImgsrcCore,
  request?: components.UpdateSettingsRequest | undefined,
  options?: RequestOptions,
): APIPromise<Result<operations.UpdateSettingsResponse, APIError>> {
  return new APIPromise(callOperation<operations.UpdateSettingsResponse>(client, {
    method: "PUT",
    path: "/api/v1/settings",
    json: { schema: components.UpdateSettingsRequest$outboundSchema, value: request },
    status: 200,
    result: { key: "settingsUpdateResponse", schema: components.SettingsUpdateResponse$inboundSchema },
  }, options));
}
