/** The base class for all HTTP error responses */
export class ImgsrcError extends Error {
  /** HTTP meta data */
  public readonly httpMeta: {
    response: Response;
    request: Request;
    body: string;
  };

  constructor(
    message: string,
    httpMeta: {
      response: Response;
      request: Request;
      body: string;
    },
  ) {
    super(message);
    this.httpMeta = httpMeta;

    this.name = "ImgsrcError";
  }
}
