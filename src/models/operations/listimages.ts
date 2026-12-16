import * as components from "../components/index.js";

export type ListImagesResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * List of images
   */
  imageListResponse?: components.ImageListResponse | undefined;
};
