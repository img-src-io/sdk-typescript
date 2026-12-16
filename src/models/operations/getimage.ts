import * as components from "../components/index.js";

export type GetImageResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Image metadata
   */
  metadataResponse?: components.MetadataResponse | undefined;
};
