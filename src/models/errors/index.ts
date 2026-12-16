import type { ErrorResponse } from "./errorresponse.js";
import type {
  ConnectionError,
  InvalidRequestError,
  RequestAbortedError,
  RequestTimeoutError,
  UnexpectedClientError,
} from "./httpclienterrors.js";
import type { ImgsrcError } from "./imgsrcerror.js";
import type { ResponseValidationError } from "./responsevalidationerror.js";
import type { SDKValidationError } from "./sdkvalidationerror.js";

export * from "./errorresponse.js";
export * from "./httpclienterrors.js";
export * from "./imgsrcdefaulterror.js";
export * from "./imgsrcerror.js";
export * from "./responsevalidationerror.js";
export * from "./sdkvalidationerror.js";

/**
 * Every error a standalone function can return in `Result.error`.
 */
export type APIError =
  | ErrorResponse
  | ImgsrcError
  | ResponseValidationError
  | ConnectionError
  | RequestAbortedError
  | RequestTimeoutError
  | InvalidRequestError
  | UnexpectedClientError
  | SDKValidationError;
