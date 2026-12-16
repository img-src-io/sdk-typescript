import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Get user settings
 *
 * @remarks
 * Returns the caller's settings.
 */
export function settingsGetSettings(
  client: ImgsrcCore,
  options?: RequestOptions,
): APIPromise<Result<operations.GetSettingsResponse, APIError>> {
  return new APIPromise(callOperation<operations.GetSettingsResponse>(client, {
    method: "GET",
    path: "/api/v1/settings",
    status: 200,
    result: { key: "settingsResponse", schema: components.SettingsResponse$inboundSchema },
  }, options));
}
