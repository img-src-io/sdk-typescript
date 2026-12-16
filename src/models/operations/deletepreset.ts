import * as components from "../components/index.js";

export type DeletePresetResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Preset deleted
   */
  deletePresetResponse?: components.DeletePresetResponse | undefined;
};
