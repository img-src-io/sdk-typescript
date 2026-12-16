import type { HTTPMetadata } from "../models/components/httpmetadata.js";
import {
  APIError,
  ErrorResponse$inboundSchema,
  ImgsrcDefaultError,
  InvalidRequestError,
  RequestAbortedError,
  RequestTimeoutError,
  ResponseValidationError,
  UnexpectedClientError,
} from "../models/errors/index.js";
import { APICall } from "../types/async.js";
import { ERR, OK, Result } from "../types/fp.js";
import {
  isAbortError,
  isTimeoutError,
  matchContentType,
  requestWithoutCredentials,
} from "./http.js";
import { safeParse } from "./schemas.js";
import { ClientSDK, RequestOptions } from "./sdks.js";

type Schema<T> = { parse(raw: unknown): T };

// Every operation's response type is `{ httpMeta, <resultKey>?: Body }`.
type ResultKey<T> = Exclude<keyof T, "httpMeta"> & string;
type Body<T> = { [K in ResultKey<T>]: { key: K; schema: Schema<NonNullable<T[K]>> } }[ResultKey<T>];

/** @internal */
export type Operation<T extends { httpMeta: HTTPMetadata }> = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /**
   * Path template. `{name}` is one path segment, `{name*}` may span several
   * (split on `/`); each segment is percent-encoded.
   */
  path: string;
  pathParams?: Record<string, string>;
  /** Query parameters. `undefined` and `null` values are left out. */
  query?: Record<string, string | number | null | undefined>;
  /** JSON body: the caller's value, converted to the wire shape by `schema`. */
  json?: { schema: Schema<unknown>; value: unknown };
  /** Multipart body. */
  form?: FormData;
  /** The status of a successful response. */
  status: number;
  /** Where the parsed response body goes in `T`, and its schema. */
  result: Body<T>;
};

/**
 * Sends one API request and parses its response. Never throws: every failure
 * comes back as `Result.error`.
 *
 * @internal
 */
export async function callOperation<T extends { httpMeta: HTTPMetadata }>(
  client: ClientSDK,
  op: Operation<T>,
  options?: RequestOptions,
): Promise<[Result<T, APIError>, APICall]> {
  try {
    return await send(client, op, options);
  } catch (err) {
    // Building the request can still throw on odd input, e.g. a token with a
    // character a header cannot carry. A throw here would surface as an
    // unhandled rejection (see APIPromise), so it becomes an error Result.
    return [
      ERR(new UnexpectedClientError("Failed to build the request", { cause: err })),
      { status: "invalid" },
    ];
  }
}

async function send<T extends { httpMeta: HTTPMetadata }>(
  client: ClientSDK,
  op: Operation<T>,
  options?: RequestOptions,
): Promise<[Result<T, APIError>, APICall]> {
  const headers = new Headers({ Accept: "application/json" });
  let body: BodyInit | undefined = op.form;
  if (op.json) {
    const { schema, value } = op.json;
    const encoded = safeParse(
      value,
      (v) => JSON.stringify(schema.parse(v ?? {})),
      "Input validation failed",
    );
    if (!encoded.ok) {
      return [encoded, { status: "invalid" }];
    }
    body = encoded.value;
    headers.set("Content-Type", "application/json");
  }

  const path = buildPath(op.path, op.pathParams);
  if (!path.ok) {
    return [path, { status: "invalid" }];
  }

  let token: string | undefined;
  try {
    const auth = client._options.bearerAuth;
    token = typeof auth === "function" ? await auth() : auth;
  } catch (err) {
    return [
      ERR(new UnexpectedClientError("bearerAuth callback failed", { cause: err })),
      { status: "invalid" },
    ];
  }
  if (token) {
    headers.set(
      "Authorization",
      /^bearer /i.test(token) ? token : `Bearer ${token}`,
    );
  }

  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(op.query ?? {})) {
    if (v != null) {
      query.set(k, String(v));
    }
  }

  const requestRes = client._createRequest({
    method: op.method,
    baseURL: options?.serverURL,
    path: path.value,
    query,
    headers,
    body,
  }, options);
  if (!requestRes.ok) {
    return [requestRes, { status: "invalid" }];
  }
  const req = requestRes.value;
  // What callers see ($inspect, httpMeta) never carries the credentials.
  const shown = requestWithoutCredentials(req);

  // A caller's own signal replaces the timeout (see RequestOptions.timeoutMs).
  const hasSignal = !!(options?.signal ?? options?.fetchOptions?.signal);
  const timeoutMs = options?.timeoutMs || client._options.timeoutMs;
  const doResult = await client._do(req, {
    retryConfig: options?.retries
      || client._options.retryConfig
      || { strategy: "none" },
    retryCodes: options?.retryCodes || ["429", "500", "502", "503", "504"],
    timeoutMs: !hasSignal && timeoutMs && timeoutMs > 0 ? timeoutMs : undefined,
  });
  if (!doResult.ok) {
    return [doResult, { status: "request-error", request: shown }];
  }
  const { response, release } = doResult.value;
  const call: APICall = { status: "complete", request: shown, response };
  try {
    return [await parseResponse(op, response, shown), call];
  } finally {
    release();
  }
}

function buildPath(
  template: string,
  params: Record<string, string> = {},
): Result<string, InvalidRequestError> {
  // URL resolution drops "." and ".." segments and an empty segment collapses
  // the path, so such a parameter would send the request to another endpoint:
  // deleteImagePath("..", id) became DELETE /api/v1/images/{id}.
  let bad: string | undefined;
  const path = template.replace(/\{(\w+)(\*?)\}/g, (_, name: string, multi) => {
    const value = String(params[name] ?? "");
    const segments = multi ? value.split("/") : [value];
    if (segments.some((s) => s === "" || s === "." || s === "..")) {
      bad ??= name;
    }
    return segments.map(encodeURIComponent).join("/");
  });
  if (bad !== undefined) {
    return ERR(
      new InvalidRequestError(
        `Path parameter "${bad}" must not be empty or contain a "." or ".." segment`,
      ),
    );
  }
  return OK(path);
}

async function parseResponse<T extends { httpMeta: HTTPMetadata }>(
  op: Operation<T>,
  response: Response,
  request: Request,
): Promise<Result<T, APIError>> {
  let body: string;
  try {
    body = await response.text();
  } catch (err) {
    // The attempt's timeout and the caller's signal also cover the body.
    return ERR(
      isTimeoutError(err)
        ? new RequestTimeoutError("Request timed out", { cause: err })
        : isAbortError(err)
        ? new RequestAbortedError("Request aborted by client", { cause: err })
        : new UnexpectedClientError("Failed to read response body", { cause: err }),
    );
  }
  const httpMeta = { response, request, body };

  let raw: unknown;
  if (matchContentType(response, "application/json")) {
    try {
      raw = JSON.parse(body);
    } catch {
      raw = undefined;
    }
  }

  if (response.status === op.status && raw !== undefined) {
    try {
      const parsed = op.result.schema.parse(raw);
      return OK({ httpMeta: { response, request }, [op.result.key]: parsed } as T);
    } catch (err) {
      return ERR(
        new ResponseValidationError("Response validation failed", {
          cause: err,
          rawValue: raw,
          rawMessage: "Response validation failed",
          ...httpMeta,
        }),
      );
    }
  }

  if (response.status >= 400 && raw !== null && typeof raw === "object") {
    try {
      return ERR(ErrorResponse$inboundSchema.parse({
        ...raw,
        request$: request,
        response$: response,
        body$: body,
      }));
    } catch {
      // Not the API's error shape (e.g. a proxy's error page): report it as
      // an ImgsrcDefaultError below, with the raw body.
    }
  }

  return ERR(
    new ImgsrcDefaultError(
      response.status >= 400 ? "API error occurred" : "Unexpected Status or Content-Type",
      httpMeta,
    ),
  );
}
