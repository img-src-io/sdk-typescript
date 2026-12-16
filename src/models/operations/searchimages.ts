import * as components from "../components/index.js";

export type SearchImagesResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Search results
   */
  searchResponse?: components.SearchResponse | undefined;
};
