import * as z from "zod/v4-mini";
import { safeParse } from "../../lib/schemas.js";
import { Result as SafeParseResult } from "../../types/fp.js";
import { SDKValidationError } from "../errors/sdkvalidationerror.js";
import { UserSettings, UserSettings$inboundSchema } from "./usersettings.js";

export type SettingsResponse = {
  settings: UserSettings;
};

/** @internal */
export const SettingsResponse$inboundSchema: z.ZodMiniType<
  SettingsResponse,
  unknown
> = z.object({
  settings: UserSettings$inboundSchema,
});

export function settingsResponseFromJSON(
  jsonString: string,
): SafeParseResult<SettingsResponse, SDKValidationError> {
  return safeParse(
    jsonString,
    (x) => SettingsResponse$inboundSchema.parse(JSON.parse(x)),
    `Failed to parse 'SettingsResponse' from JSON`,
  );
}
