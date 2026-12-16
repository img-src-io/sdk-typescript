import * as components from "../components/index.js";

export type DeleteImagePathResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Path deleted
   */
  pathDeleteResponse?: components.PathDeleteResponse | undefined;
};
