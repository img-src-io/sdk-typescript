import * as components from "../components/index.js";

export type UpdateSettingsResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Updated user settings
   */
  settingsUpdateResponse?: components.SettingsUpdateResponse | undefined;
};
