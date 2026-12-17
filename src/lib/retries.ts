import { isConnectFailure, isConnectionError, isTimeoutError } from "./http.js";

export type BackoffStrategy = {
  initialInterval: number;
  maxInterval: number;
  exponent: number;
  maxElapsedTime: number;
};

const defaultBackoff: BackoffStrategy = {
  initialInterval: 500,
  maxInterval: 60000,
  exponent: 1.5,
  maxElapsedTime: 3600000,
};

export type RetryConfig =
  | { strategy: "none" }
  | {
      strategy: "backoff";
      backoff?: BackoffStrategy;
      retryConnectionErrors?: boolean;
    };

/**
 * PermanentError is an error that is not recoverable. Throwing this error will
 * cause a retry loop to terminate.
 */
export class PermanentError extends Error {
  /** The underlying cause of the error. */
  override readonly cause: unknown;

  constructor(message: string, options?: { cause?: unknown }) {
    let msg = message;
    if (options?.cause) {
      msg += `: ${options.cause}`;
    }

    super(msg, options);
    this.name = "PermanentError";
    // In older runtimes, the cause field would not have been assigned through
    // the super() call.
    if (typeof this.cause === "undefined") {
      this.cause = options?.cause;
    }

    Object.setPrototypeOf(this, PermanentError.prototype);
  }
}

/**
 * TemporaryError is an error is used to signal that an HTTP request can be
 * retried as part of a retry loop. If retry attempts are exhausted and this
 * error is thrown, the response will be returned to the caller.
 */
export class TemporaryError extends Error {
  response: Response;

  constructor(message: string, response: Response) {
    super(message);
    this.response = response;
    this.name = "TemporaryError";

    Object.setPrototypeOf(this, TemporaryError.prototype);
  }
}

export async function retry(
  fetchFn: () => Promise<Response>,
  options: {
    config: RetryConfig;
    statusCodes: string[];
    /** Ends the wait between attempts: the retry rejects with its reason. */
    signal?: AbortSignal | undefined;
    /**
     * False for a request that must not run twice (POST). It is then retried
     * only when the API cannot have acted on it: a connection that was never
     * made, or a 429 from the rate limiter, which answers before any handler.
     */
    idempotent?: boolean | undefined;
  },
): Promise<Response> {
  switch (options.config.strategy) {
    case "backoff":
      return retryBackoff(
        wrapFetcher(fetchFn, {
          statusCodes: options.statusCodes,
          retryConnectionErrors: !!options.config.retryConnectionErrors,
          idempotent: options.idempotent ?? true,
        }),
        options.config.backoff ?? defaultBackoff,
        options.signal,
      );
    default:
      return await fetchFn();
  }
}

function wrapFetcher(
  fn: () => Promise<Response>,
  options: {
    statusCodes: string[];
    retryConnectionErrors: boolean;
    idempotent: boolean;
  },
): () => Promise<Response> {
  return async () => {
    try {
      const res = await fn();
      if (isRetryableResponse(res, options.statusCodes, options.idempotent)) {
        throw new TemporaryError(
          "Response failed with retryable status code",
          res,
        );
      }

      return res;
    } catch (err: unknown) {
      if (err instanceof TemporaryError) {
        throw err;
      }

      // A timeout or a reset may come after the server got the request, so
      // only a connection that was never made is safe to repeat for a POST.
      const retryable = options.idempotent
        ? isTimeoutError(err) || isConnectionError(err)
        : isConnectFailure(err);
      if (options.retryConnectionErrors && retryable) {
        throw err;
      }

      throw new PermanentError("Permanent error", { cause: err });
    }
  };
}

const codeRangeRE = new RegExp("^[0-9]xx$", "i");

function isRetryableResponse(
  res: Response,
  statusCodes: string[],
  idempotent: boolean,
): boolean {
  const actual = `${res.status}`;
  // Only the rate limiter's 429 says when to come back, and it answers before
  // any handler runs. A 429 without Retry-After gives no time to wait for:
  // the monthly upload limit (LIMIT_EXCEEDED) does not lift by waiting, and
  // the signed URL limit (RATE_LIMITED) does not say when it resets.
  const rateLimited = res.status === 429 && res.headers.has("retry-after");
  if (res.status === 429 && !rateLimited) {
    return false;
  }
  // A 5xx does not prove the API stored nothing: an upload can fail after
  // its row is written, and a gateway error can come after the handler ran.
  if (!idempotent && !rateLimited) {
    return false;
  }

  return statusCodes.some((code) => {
    if (!codeRangeRE.test(code)) {
      return code === actual;
    }

    const expectFamily = code.charAt(0);
    if (!expectFamily) {
      throw new Error("Invalid status code range");
    }

    const actualFamily = actual.charAt(0);
    if (!actualFamily) {
      throw new Error(`Invalid response status code: ${actual}`);
    }

    return actualFamily === expectFamily;
  });
}

async function retryBackoff(
  fn: () => Promise<Response>,
  strategy: BackoffStrategy,
  signal?: AbortSignal,
): Promise<Response> {
  const { maxElapsedTime, initialInterval, exponent, maxInterval } = strategy;

  const start = Date.now();
  let x = 0;

  while (true) {
    try {
      const res = await fn();
      return res;
    } catch (err: unknown) {
      if (err instanceof PermanentError) {
        throw err.cause;
      }
      // No wait runs past maxElapsedTime: a Retry-After that would is not
      // waited for at all, and a backoff wait is cut to the time left.
      const left = maxElapsedTime - (Date.now() - start);
      let retryInterval = 0;
      if (err instanceof TemporaryError) {
        retryInterval = retryIntervalFromResponse(err.response);
        if (left <= 0 || retryInterval > left) {
          return err.response;
        }
        discard(err.response);
      } else if (left <= 0) {
        throw err;
      }

      if (retryInterval <= 0) {
        retryInterval =
          initialInterval * Math.pow(x, exponent) + Math.random() * 1000;
      }

      const d = Math.min(retryInterval, maxInterval, left);

      await delay(d, signal);
      x++;
    }
  }
}

// A retried response is never read, but its body still holds the connection:
// undici frees it only once the body is read or cancelled, and otherwise not
// until garbage collection. Not awaited: a custom fetcher's stream may never
// settle its cancel, and a body a hook already locked rejects it. A custom
// fetcher's body may also not be a web stream at all (node-fetch's is a Node
// Readable), so it is cancelled only when it can be.
function discard(res: Response) {
  const body: unknown = res.body;
  if (body == null || typeof (body as { cancel?: unknown }).cancel !== "function") {
    return;
  }
  try {
    (body as ReadableStream).cancel().catch(() => {});
  } catch {
    // Nothing to free that the garbage collector will not.
  }
}

function retryIntervalFromResponse(res: Response): number {
  const retryVal = res.headers.get("retry-after") || "";
  if (!retryVal) {
    return 0;
  }

  const parsedNumber = Number(retryVal);
  if (Number.isInteger(parsedNumber)) {
    return parsedNumber * 1000;
  }

  const parsedDate = Date.parse(retryVal);
  if (Number.isInteger(parsedDate)) {
    const deltaMS = parsedDate - Date.now();
    return deltaMS > 0 ? Math.ceil(deltaMS) : 0;
  }

  return 0;
}

// A caller who aborts during the wait (up to maxInterval, or a Retry-After)
// gets the abort now, not when the next attempt starts.
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
