import * as z from "zod/v4-mini";
import * as types from "../../types/primitives.js";
import * as components from "../components/index.js";
import { ImgsrcError } from "./imgsrcerror.js";

export type ErrorResponseData = {
  error: components.ErrorDetail;
  /**
   * The image that already exists, sent with a 409 from upload
   * (`DUPLICATE_IMAGE` or `PATH_CONFLICT`)
   */
  existingImage?: components.UploadResponse | undefined;
};

/**
 * An error response from the API: `{ "error": { code, message, status } }`.
 * Every non-2xx JSON response of that shape is raised as this class.
 */
export class ErrorResponse extends ImgsrcError {
  error: components.ErrorDetail;
  /**
   * The image that already exists, set on a 409 from upload
   * (`DUPLICATE_IMAGE` or `PATH_CONFLICT`)
   */
  existingImage?: components.UploadResponse | undefined;

  /** The original data that was passed to this error instance. */
  data$: ErrorResponseData;

  constructor(
    err: ErrorResponseData,
    httpMeta: { response: Response; request: Request; body: string },
  ) {
    const message = err.error?.message
      || `API error occurred: ${JSON.stringify(err)}`;
    super(message, httpMeta);
    this.data$ = err;
    this.error = err.error;
    if (err.existingImage !== undefined) {
      this.existingImage = err.existingImage;
    }

    this.name = "ErrorResponse";
  }
}

/** @internal */
export const ErrorResponse$inboundSchema: z.ZodMiniType<
  ErrorResponse,
  unknown
> = z.pipe(
  z.object({
    error: components.ErrorDetail$inboundSchema,
    existing_image: types.optional(components.UploadResponse$inboundSchema),
    request$: z.custom<Request>(x => x instanceof Request),
    response$: z.custom<Response>(x => x instanceof Response),
    body$: z.string(),
  }),
  z.transform((v) => {
    return new ErrorResponse(
      { error: v.error, existingImage: v.existing_image },
      { request: v.request$, response: v.response$, body: v.body$ },
    );
  }),
);
