import * as components from "../components/index.js";

export type CreateSignedUrlResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Signed URL created
   */
  signedUrlResponse?: components.SignedUrlResponse | undefined;
};
