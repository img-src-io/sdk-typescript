import * as components from "../components/index.js";

export type CreatePresetResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Preset created
   */
  preset?: components.Preset | undefined;
};
