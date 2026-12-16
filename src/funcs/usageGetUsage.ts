import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";

/**
 * Get usage statistics
 *
 * @remarks
 * Returns the caller's plan, limits and usage in the current billing period.
 */
export function usageGetUsage(
  client: ImgsrcCore,
  options?: RequestOptions,
): APIPromise<Result<operations.GetUsageResponse, APIError>> {
  return new APIPromise(callOperation<operations.GetUsageResponse>(client, {
    method: "GET",
    path: "/api/v1/usage",
    status: 200,
    result: { key: "usageResponse", schema: components.UsageResponse$inboundSchema },
  }, options));
}
