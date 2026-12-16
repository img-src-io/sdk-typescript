import { presetsCreatePreset } from "../funcs/presetsCreatePreset.js";
import { presetsDeletePreset } from "../funcs/presetsDeletePreset.js";
import { presetsGetPreset } from "../funcs/presetsGetPreset.js";
import { presetsListPresets } from "../funcs/presetsListPresets.js";
import { presetsUpdatePreset } from "../funcs/presetsUpdatePreset.js";
import { ClientSDK, RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import * as operations from "../models/operations/index.js";
import { unwrapAsync } from "../types/fp.js";

export class Presets extends ClientSDK {
  /**
   * List presets
   *
   * @remarks
   * Returns all transformation presets of the caller. Requires the Pro plan.
   */
  async listPresets(
    options?: RequestOptions,
  ): Promise<operations.ListPresetsResponse> {
    return unwrapAsync(presetsListPresets(this, options));
  }

  /**
   * Create preset
   *
   * @remarks
   * Creates a transformation preset. Requires the Pro plan.
   */
  async createPreset(
    request: components.CreatePresetRequest,
    options?: RequestOptions,
  ): Promise<operations.CreatePresetResponse> {
    return unwrapAsync(presetsCreatePreset(this, request, options));
  }

  /**
   * Get preset
   *
   * @remarks
   * Returns one preset by its ID. Requires the Pro plan.
   */
  async getPreset(
    id: string,
    options?: RequestOptions,
  ): Promise<operations.GetPresetResponse> {
    return unwrapAsync(presetsGetPreset(this, id, options));
  }

  /**
   * Update preset
   *
   * @remarks
   * Updates a preset by its ID. Fields left out keep their value. Requires the Pro plan.
   */
  async updatePreset(
    id: string,
    body?: components.UpdatePresetRequest | undefined,
    options?: RequestOptions,
  ): Promise<operations.UpdatePresetResponse> {
    return unwrapAsync(presetsUpdatePreset(this, id, body, options));
  }

  /**
   * Delete preset
   *
   * @remarks
   * Deletes a preset by its name (not its ID), the name used in `?p:name`
   * URLs. Requires the Pro plan.
   */
  async deletePreset(
    name: string,
    options?: RequestOptions,
  ): Promise<operations.DeletePresetResponse> {
    return unwrapAsync(presetsDeletePreset(this, name, options));
  }
}
