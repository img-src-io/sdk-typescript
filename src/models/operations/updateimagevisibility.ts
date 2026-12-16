import * as components from "../components/index.js";

export type UpdateImageVisibilityResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Visibility updated
   */
  updateVisibilityResponse?: components.UpdateVisibilityResponse | undefined;
};
