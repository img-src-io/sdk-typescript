import * as z from "zod/v4-mini";
import { remap as remap$ } from "../../lib/primitives.js";
import { safeParse } from "../../lib/schemas.js";
import { Result as SafeParseResult } from "../../types/fp.js";
import * as types from "../../types/primitives.js";
import { SDKValidationError } from "../errors/sdkvalidationerror.js";

/**
 * One failed field check, listed in `details` of a `VALIDATION_ERROR`.
 */
export type ValidationIssue = {
  /**
   * Dotted path of the field that failed (e.g. "expires_in_seconds")
   */
  path: string;
  message: string;
  code: string;
};

/** @internal */
export const ValidationIssue$inboundSchema: z.ZodMiniType<
  ValidationIssue,
  unknown
> = z.object({
  path: types.string(),
  message: types.string(),
  code: types.string(),
});

export type ErrorDetail = {
  /**
   * Error code (e.g., NOT_FOUND, UNAUTHORIZED, VALIDATION_ERROR)
   */
  code: string;
  /**
   * Human-readable error message
   */
  message: string;
  /**
   * HTTP status code
   */
  status: number;
  /**
   * Request path (optional)
   */
  path?: string | undefined;
  /**
   * The failed field checks, sent with code `VALIDATION_ERROR`
   */
  details?: Array<ValidationIssue> | undefined;
  /**
   * Unix timestamp (seconds) when the rate limit window resets, sent with
   * code `RATE_LIMIT_EXCEEDED`
   */
  retryAfter?: number | undefined;
};

/** @internal */
export const ErrorDetail$inboundSchema: z.ZodMiniType<ErrorDetail, unknown> = z
  .pipe(
    z.object({
      code: types.string(),
      message: types.string(),
      status: types.number(),
      path: types.optional(types.string()),
      details: types.optional(z.array(ValidationIssue$inboundSchema)),
      retry_after: types.optional(types.number()),
    }),
    z.transform((v) => remap$(v, { "retry_after": "retryAfter" })),
  );

export function errorDetailFromJSON(
  jsonString: string,
): SafeParseResult<ErrorDetail, SDKValidationError> {
  return safeParse(
    jsonString,
    (x) => ErrorDetail$inboundSchema.parse(JSON.parse(x)),
    `Failed to parse 'ErrorDetail' from JSON`,
  );
}
