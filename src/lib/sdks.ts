import {
  ConnectionError,
  InvalidRequestError,
  RequestAbortedError,
  RequestTimeoutError,
  UnexpectedClientError,
} from "../models/errors/httpclienterrors.js";
import { ERR, OK, Result } from "../types/fp.js";
import { SDK_METADATA, SDKOptions, serverURLFromOptions } from "./config.js";
import {
  HTTPClient,
  isAbortError,
  isConnectionError,
  isCredentialHeader,
  isTimeoutError,
} from "./http.js";
import { Logger } from "./logger.js";
import { retry, RetryConfig } from "./retries.js";

export type RequestOptions = {
  /**
   * Sets a timeout, in milliseconds, on each HTTP attempt made by an SDK
   * method. If `signal` is set then it takes precedence over this option.
   */
  timeoutMs?: number;
  /**
   * Set or override a retry policy on HTTP calls.
   */
  retries?: RetryConfig;
  /**
   * Specifies the status codes which should be retried using the given retry policy.
   */
  retryCodes?: string[];
  /**
   * Overrides the base server URL that will be used by an operation.
   */
  serverURL?: string | URL;
  /**
   * @deprecated `fetchOptions` has been flattened into `RequestOptions`.
   *
   * Sets various request options on the `fetch` call made by an SDK method.
   *
   * @see {@link https://developer.mozilla.org/en-US/docs/Web/API/Request/Request#options|Request}
   */
  fetchOptions?: Omit<RequestInit, "method" | "body">;
} & Omit<RequestInit, "method" | "body">;

type RequestConfig = {
  method: string;
  path: string;
  baseURL?: string | URL | undefined;
  query?: URLSearchParams;
  body?: RequestInit["body"];
  headers?: HeadersInit;
};

const gt: unknown = typeof globalThis === "undefined" ? null : globalThis;
const webWorkerLike = typeof gt === "object"
  && gt != null
  && "importScripts" in gt
  && typeof gt["importScripts"] === "function";
const isBrowserLike = webWorkerLike
  || (typeof navigator !== "undefined" && "serviceWorker" in navigator)
  || (typeof window === "object" && typeof window.document !== "undefined");

export class ClientSDK {
  readonly #httpClient: HTTPClient;
  readonly #logger?: Logger | undefined;
  public readonly _baseURL: URL;
  public readonly _options: SDKOptions;

  constructor(options: SDKOptions = {}) {
    this._baseURL = serverURLFromOptions(options);
    this.#httpClient = options.httpClient || new HTTPClient();
    this._options = { ...options, httpClient: this.#httpClient };
    this.#logger = this._options.debugLogger;
  }

  public _createRequest(
    conf: RequestConfig,
    options?: RequestOptions,
  ): Result<Request, InvalidRequestError | UnexpectedClientError> {
    const base = conf.baseURL ?? this._baseURL;
    let reqURL: URL;
    try {
      reqURL = new URL(base);
    } catch (err) {
      return ERR(new InvalidRequestError("Invalid server URL", { cause: err }));
    }
    reqURL.pathname = reqURL.pathname.replace(/\/*$/, "/")
      + conf.path.replace(/^\/+/, "");
    const query = conf.query?.toString();
    if (query) {
      reqURL.search = `?${query}`;
    }

    const headers = new Headers(conf.headers);
    const userHeaders = new Headers(
      options?.headers ?? options?.fetchOptions?.headers,
    );
    for (const [k, v] of userHeaders) {
      headers.set(k, v);
    }

    // Only set user agent header in non-browser-like environments since CORS
    // policy disallows setting it in browsers e.g. Chrome throws an error.
    if (!isBrowserLike) {
      headers.set(
        "user-agent",
        this._options.userAgent ?? SDK_METADATA.userAgent,
      );
    }

    const fetchOptions: Omit<RequestInit, "method" | "body"> = {
      ...options?.fetchOptions,
      ...options,
    };
    let request: Request;
    try {
      request = new Request(reqURL, {
        ...fetchOptions,
        body: conf.body ?? null,
        headers,
        method: conf.method,
      });
    } catch (err) {
      return ERR(
        new UnexpectedClientError("Failed to create request", { cause: err }),
      );
    }
    return OK(request);
  }

  /**
   * Sends `request`, retrying per `retryConfig`. Each attempt gets its own
   * `timeoutMs` timer, which also covers reading the body; call `release`
   * once the body is read.
   */
  public async _do(
    request: Request,
    options: {
      retryConfig: RetryConfig;
      retryCodes: string[];
      timeoutMs?: number | undefined;
    },
  ): Promise<
    Result<
      { response: Response; release: () => void },
      | RequestAbortedError
      | RequestTimeoutError
      | ConnectionError
      | UnexpectedClientError
    >
  > {
    const timers: Timer[] = [];
    const release = () => timers.forEach((t) => clearTimeout(t));
    return retry(
      async () => {
        let req = request.clone();
        if (options.timeoutMs !== undefined) {
          const attempt = withTimeout(req, options.timeoutMs);
          req = attempt.request;
          timers.push(attempt.timer);
        }
        await logRequest(this.#logger, req).catch((e) =>
          this.#logger?.log("Failed to log request:", e)
        );

        const response = await this.#httpClient.request(req);

        await logResponse(this.#logger, response, req)
          .catch(e => this.#logger?.log("Failed to log response:", e));

        return response;
      },
      {
        config: options.retryConfig,
        statusCodes: options.retryCodes,
        // Follows the caller's signal; the per-attempt timeouts are not on it.
        signal: request.signal,
        // Every POST creates something (an image, a preset, a signed URL).
        // The one PATCH sets visibility to a value, so repeating it is safe.
        idempotent: request.method !== "POST",
      },
    ).then(
      (response) => OK({ response, release }),
      (err) => {
        release();
        switch (true) {
          case isAbortError(err):
            return ERR(
              new RequestAbortedError("Request aborted by client", {
                cause: err,
              }),
            );
          case isTimeoutError(err):
            return ERR(
              new RequestTimeoutError("Request timed out", { cause: err }),
            );
          case isConnectionError(err):
            return ERR(
              new ConnectionError("Unable to make request", { cause: err }),
            );
          default:
            return ERR(
              new UnexpectedClientError("Unexpected HTTP client error", {
                cause: err,
              }),
            );
        }
      },
    );
  }
}

type Timer = ReturnType<typeof setTimeout>;

// A copy of `req` that aborts after `ms`. Not AbortSignal.timeout(): a
// Request follows its signal only through a weak reference, so when nothing
// else held the attempt (a custom fetcher waiting on the abort event), the
// garbage collector could drop it before the timeout fired and the call never
// settled. The timer callback below holds the request until it fires or the
// caller clears it.
function withTimeout(
  req: Request,
  ms: number,
): { request: Request; timer: Timer } {
  const controller = new AbortController();
  const attempt = new Request(req, { signal: controller.signal });
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException(
        `${attempt.method} ${attempt.url} timed out after ${ms}ms`,
        "TimeoutError",
      ),
    );
  }, ms);
  // Like AbortSignal.timeout, don't keep a Node process alive for it.
  (timer as { unref?: () => void }).unref?.();
  return { request: attempt, timer };
}

// Debug logs often end up in shared places (CI output, log aggregators), so
// credential header values are never printed.
function logHeaders(logger: Logger, headers: Headers) {
  logger.group("Headers:");
  for (const [k, v] of headers.entries()) {
    logger.log(`${k}: ${isCredentialHeader(k) ? "[REDACTED]" : v}`);
  }
  logger.groupEnd();
}

async function logBody(logger: Logger, message: Request | Response) {
  const contentType = message.headers.get("content-type") ?? "";
  const ct = contentType.split(";")[0]?.trim() ?? "";
  logger.group("Body:");
  if (/^(application|text)\/([^+]+\+)*json$/.test(ct)) {
    logger.log(await message.clone().json());
  } else if (ct.startsWith("text/")) {
    logger.log(await message.clone().text());
  } else if (ct === "multipart/form-data") {
    for (const [k, v] of await message.clone().formData()) {
      logger.log(`${k}: ${v instanceof Blob ? "<Blob>" : v}`);
    }
  } else {
    logger.log(`<${contentType}>`);
  }
  logger.groupEnd();
}

async function logRequest(logger: Logger | undefined, req: Request) {
  if (!logger) {
    return;
  }
  logger.group(`> Request: ${req.method} ${req.url}`);
  logHeaders(logger, req.headers);
  await logBody(logger, req);
  logger.groupEnd();
}

async function logResponse(
  logger: Logger | undefined,
  res: Response,
  req: Request,
) {
  if (!logger) {
    return;
  }
  logger.group(`< Response: ${req.method} ${req.url}`);
  logger.log("Status Code:", res.status, res.statusText);
  logHeaders(logger, res.headers);
  await logBody(logger, res);
  logger.groupEnd();
}
