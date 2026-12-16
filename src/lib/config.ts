import { HTTPClient } from "./http.js";
import { Logger } from "./logger.js";
import { RetryConfig } from "./retries.js";

/**
 * Contains the list of servers available to the SDK
 */
export const ServerList = [
  /**
   * Production
   */
  "https://api.img-src.io",
] as const;

export type SDKOptions = {
  bearerAuth?: string | (() => Promise<string>) | undefined;

  httpClient?: HTTPClient;
  /**
   * Allows overriding the default server used by the SDK
   */
  serverIdx?: number | undefined;
  /**
   * Allows overriding the default server URL used by the SDK
   */
  serverURL?: string | undefined;
  /**
   * Allows overriding the default user agent used by the SDK
   */
  userAgent?: string | undefined;
  /**
   * Allows overriding the default retry config used by the SDK
   */
  retryConfig?: RetryConfig;
  timeoutMs?: number;
  debugLogger?: Logger;
};

export function serverURLFromOptions(options: SDKOptions): URL {
  if (options.serverURL) {
    return new URL(options.serverURL);
  }
  const serverIdx = options.serverIdx ?? 0;
  const serverURL = ServerList[serverIdx];
  if (serverURL === undefined) {
    throw new Error(`Invalid server index ${serverIdx}`);
  }
  return new URL(serverURL);
}

const sdkVersion = "0.4.0";

export const SDK_METADATA = {
  language: "typescript",
  sdkVersion,
  userAgent: `@img-src/sdk/${sdkVersion} (typescript)`,
} as const;
