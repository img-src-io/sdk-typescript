import * as components from "../components/index.js";

export type GetUsageResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Usage statistics
   */
  usageResponse?: components.UsageResponse | undefined;
};
