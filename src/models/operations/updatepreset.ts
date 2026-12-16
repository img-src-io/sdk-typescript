import * as components from "../components/index.js";

export type UpdatePresetResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Preset updated
   */
  preset?: components.Preset | undefined;
};
