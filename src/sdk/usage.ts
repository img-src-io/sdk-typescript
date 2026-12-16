import { usageGetUsage } from "../funcs/usageGetUsage.js";
import { ClientSDK, RequestOptions } from "../lib/sdks.js";
import * as operations from "../models/operations/index.js";
import { unwrapAsync } from "../types/fp.js";

export class Usage extends ClientSDK {
  /**
   * Get usage statistics
   *
   * @remarks
   * Returns the caller's plan, limits and usage in the current billing period.
   */
  async getUsage(
    options?: RequestOptions,
  ): Promise<operations.GetUsageResponse> {
    return unwrapAsync(usageGetUsage(this, options));
  }
}
