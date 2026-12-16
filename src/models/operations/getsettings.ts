import * as components from "../components/index.js";

export type GetSettingsResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * User settings
   */
  settingsResponse?: components.SettingsResponse | undefined;
};
