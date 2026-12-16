import { randomBytes, randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Imgsrc } from "../../src/index.js";

/**
 * End-to-end integration tests for the full SDK.
 * Requires IMGSRC_API_KEY environment variable.
 *
 * Run: IMGSRC_API_KEY=<key> npm test -- test/integration/sdk-e2e.test.ts
 *
 * Each API call takes about a second, so the three independent groups below
 * (settings and usage, the image lifecycle, the preset lifecycle) run at the
 * same time. Tests inside a group run in order (`inOrder`), because each
 * builds on the one before. Each group deletes what it created in afterAll,
 * also when a test failed halfway.
 */

const API_KEY = process.env["IMGSRC_API_KEY"];

// Unique per run, so two runs on one account never touch each other's data.
const RUN_ID = randomUUID().slice(0, 8);

const inOrder = { concurrent: false };

const isForbidden = (err: unknown) =>
  (err as { httpMeta?: { response?: Response } })?.httpMeta?.response?.status === 403;

/** Build a unique 8x8 PNG with random pixel data (avoids content dedup). */
function makeUniquePng(): Uint8Array {
  const width = 8, height = 8;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB

  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowSize] = 0; // filter: none
    randomBytes(width * 3).copy(raw, y * rowSize + 1);
  }
  const deflated = deflateSync(raw, { level: 0 });

  function crc32(buf: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i]!;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, "ascii");
    const crcB = Buffer.alloc(4); crcB.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcB]);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflated),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe.skipIf(!API_KEY)("SDK E2E Integration", { concurrent: true }, () => {
  let sdk: Imgsrc;

  beforeAll(() => {
    sdk = new Imgsrc({
      bearerAuth: API_KEY,
      serverURL: process.env["IMGSRC_SERVER_URL"] || undefined,
    });
  });

  describe("settings and usage", () => {
    it("settings.getSettings()", inOrder, async () => {
      const res = await sdk.settings.getSettings();
      expect(res.httpMeta.response.status).toBe(200);
      const settings = res.settingsResponse!.settings;
      expect(settings.username).toBeTruthy();
      expect(settings.plan).toBeTruthy();
      expect(typeof settings.defaultQuality).toBe("number");
      console.log(`  [settings] user=${settings.username} plan=${settings.plan}`);
    });

    it("settings.updateSettings() - change theme and revert", inOrder, async () => {
      const current = (await sdk.settings.getSettings()).settingsResponse!.settings;
      const originalTheme = current.theme;
      const newTheme = originalTheme === "dark" ? "light" : "dark";

      try {
        const updated = await sdk.settings.updateSettings({ theme: newTheme });
        expect(updated.httpMeta.response.status).toBe(200);
        expect(updated.settingsUpdateResponse!.settings.theme).toBe(newTheme);
      } finally {
        // Revert even when the update's checks fail.
        const reverted = await sdk.settings.updateSettings({ theme: originalTheme });
        expect(reverted.settingsUpdateResponse!.settings.theme).toBe(originalTheme);
      }
      console.log(`  [settings] theme: ${originalTheme} -> ${newTheme} -> ${originalTheme}`);
    });

    it("usage.getUsage()", inOrder, async () => {
      const res = await sdk.usage.getUsage();
      expect(res.httpMeta.response.status).toBe(200);
      const usage = res.usageResponse!;
      expect(usage.plan).toBeTruthy();
      expect(usage.planName).toBeTruthy();
      expect(typeof usage.totalImages).toBe("number");
      expect(usage.credits).toBeDefined();
      expect(typeof usage.credits.storageBytes).toBe("number");
      expect(usage.currentPeriod).toBeDefined();
      expect(usage.planLimits).toBeDefined();
      console.log(
        `  [usage] plan=${usage.planName} images=${usage.totalImages} storage=${usage.storageUsedMb}MB`,
      );
    });
  });

  describe("image lifecycle", () => {
    const folder = `sdk-test-${RUN_ID}`;
    let uploadedImageId: string | undefined;

    afterAll(async () => {
      // Only set while the image still exists.
      if (uploadedImageId) {
        await sdk.images.deleteImage(uploadedImageId).catch((err: unknown) => {
          console.log(`  [cleanup] could not delete image ${uploadedImageId}: ${err}`);
        });
      }
    });

    it("images.uploadImage()", inOrder, async () => {
      const res = await sdk.images.uploadImage({
        file: {
          fileName: `sdk-test-${RUN_ID}.png`,
          content: makeUniquePng(),
        },
        // A folder: the API appends the file name.
        targetPath: folder,
      });
      // makeUniquePng() makes each upload new; a duplicate would be a 409.
      expect(res.httpMeta.response.status).toBe(201);
      const upload = res.uploadResponse!;
      uploadedImageId = upload.id;
      expect(upload.id).toBeTruthy();
      expect(upload.url).toBeTruthy();
      expect(upload.visibility).toBeTruthy();
      expect(upload.size).toBeGreaterThan(0);
      expect(upload.paths).toEqual([`${folder}/sdk-test-${RUN_ID}.png`]);
      console.log(
        `  [upload] id=${upload.id} size=${upload.size} visibility=${upload.visibility}`,
      );
    });

    it("images.listImages()", inOrder, async () => {
      // PageIterator: first page data is on the returned object itself
      const firstPage = await sdk.images.listImages(5, undefined, folder);
      expect(firstPage.httpMeta.response.status).toBe(200);
      const list = firstPage.imageListResponse!;
      expect(list.images.map((i) => i.id)).toContain(uploadedImageId);
      console.log(`  [list] total=${list.total} returned=${list.images.length}`);
    });

    it("images.searchImages()", inOrder, async () => {
      const res = await sdk.images.searchImages("sdk-test");
      expect(res.httpMeta.response.status).toBe(200);
      const search = res.searchResponse!;
      expect(search.results).toBeDefined();
      console.log(`  [search] query="sdk-test" results=${search.results.length}`);
    });

    it("images.getImage()", inOrder, async () => {
      expect(uploadedImageId).toBeTruthy();

      const res = await sdk.images.getImage(uploadedImageId!);
      expect(res.httpMeta.response.status).toBe(200);
      const meta = res.metadataResponse!;
      expect(meta.id).toBe(uploadedImageId);
      expect(meta.visibility).toBeTruthy();
      expect(meta.urls).toBeDefined();
      expect(meta.links).toBeDefined();
      console.log(`  [getImage] id=${meta.id} visibility=${meta.visibility}`);
    });

    it("images.updateImageVisibility()", inOrder, async (ctx) => {
      expect(uploadedImageId).toBeTruthy();

      try {
        const res = await sdk.images.updateImageVisibility(uploadedImageId!, {
          visibility: "private",
        });
        expect(res.httpMeta.response.status).toBe(200);
        const updated = res.updateVisibilityResponse!;
        expect(updated.visibility).toBe("private");
        console.log(`  [visibility] id=${updated.id} -> ${updated.visibility}`);

        // Revert to public
        const reverted = await sdk.images.updateImageVisibility(uploadedImageId!, {
          visibility: "public",
        });
        expect(reverted.updateVisibilityResponse!.visibility).toBe("public");
      } catch (err: unknown) {
        if (isForbidden(err)) ctx.skip("Pro plan required (403)");
        throw err;
      }
    });

    it("images.createSignedUrl()", inOrder, async (ctx) => {
      expect(uploadedImageId).toBeTruthy();

      try {
        const res = await sdk.images.createSignedUrl(uploadedImageId!, {
          expiresInSeconds: 300,
        });
        expect(res.httpMeta.response.status).toBe(200);
        const signed = res.signedUrlResponse!;
        expect(signed.signedUrl).toBeTruthy();
        expect(signed.expiresAt).toBeGreaterThan(0);
        console.log(`  [signedUrl] url=${signed.signedUrl.slice(0, 60)}...`);
      } catch (err: unknown) {
        if (isForbidden(err)) ctx.skip("Pro plan required (403)");
        throw err;
      }
    });

    it("images.deleteImage()", inOrder, async () => {
      expect(uploadedImageId).toBeTruthy();

      const res = await sdk.images.deleteImage(uploadedImageId!);
      expect(res.httpMeta.response.status).toBe(200);
      uploadedImageId = undefined;
      const deleted = res.deleteResponse!;
      expect(deleted.message).toBeTruthy();
      console.log(`  [delete] ${deleted.message}`);
    });
  });

  describe("presets (Pro plan)", () => {
    const presetName = `sdk-test-preset-${RUN_ID}`;
    let createdPresetId: string | undefined;
    // Only set while the preset still exists.
    let liveName: string | undefined;

    afterAll(async () => {
      if (liveName) {
        await sdk.presets.deletePreset(liveName).catch((err: unknown) => {
          console.log(`  [cleanup] could not delete preset ${liveName}: ${err}`);
        });
      }
    });

    it("presets.listPresets()", inOrder, async (ctx) => {
      try {
        const res = await sdk.presets.listPresets();
        expect(res.httpMeta.response.status).toBe(200);
        console.log("  [presets.list] OK");
      } catch (err: unknown) {
        if (isForbidden(err)) ctx.skip("Pro plan required (403)");
        throw err;
      }
    });

    it("presets.createPreset()", inOrder, async (ctx) => {
      try {
        const res = await sdk.presets.createPreset({
          name: presetName,
          description: "Created by SDK E2E test",
          params: { w: 200, h: 200, fit: "cover", q: 80 },
        });
        expect(res.httpMeta.response.status).toBe(201);
        liveName = presetName;
        createdPresetId = res.preset?.id;
        console.log(`  [presets.create] id=${createdPresetId} name=${presetName}`);
      } catch (err: unknown) {
        if (isForbidden(err)) ctx.skip("Pro plan required (403)");
        throw err;
      }
    });

    it("presets.getPreset()", inOrder, async (ctx) => {
      if (!createdPresetId) ctx.skip("no preset was created");
      const res = await sdk.presets.getPreset(createdPresetId!);
      expect(res.httpMeta.response.status).toBe(200);
      expect(res.preset!.name).toBe(presetName);
      console.log("  [presets.get] OK");
    });

    it("presets.updatePreset()", inOrder, async (ctx) => {
      if (!createdPresetId) ctx.skip("no preset was created");
      const res = await sdk.presets.updatePreset(createdPresetId!, {
        description: "Updated by SDK E2E test",
      });
      expect(res.httpMeta.response.status).toBe(200);
      console.log("  [presets.update] OK");
    });

    it("presets.deletePreset()", inOrder, async (ctx) => {
      if (!liveName) ctx.skip("no preset was created");
      // API expects preset name for deletion, not UUID
      const res = await sdk.presets.deletePreset(presetName);
      expect(res.httpMeta.response.status).toBe(200);
      liveName = undefined;
      console.log("  [presets.delete] OK");
    });
  });
});
