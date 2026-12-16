import * as components from "../components/index.js";

export type ListPresetsResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * List of presets
   */
  listPresetsResponse?: components.ListPresetsResponse | undefined;
};
