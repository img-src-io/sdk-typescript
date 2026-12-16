import * as components from "../components/index.js";

export type GetPresetResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Preset details
   */
  preset?: components.Preset | undefined;
};
