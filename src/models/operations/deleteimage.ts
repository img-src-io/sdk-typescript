import * as components from "../components/index.js";

export type DeleteImageResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Image deleted
   */
  deleteResponse?: components.DeleteResponse | undefined;
};
