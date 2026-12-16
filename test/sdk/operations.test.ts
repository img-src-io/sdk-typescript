import { describe, expect, it } from "vitest";
import { imagesUploadImage } from "../../src/funcs/imagesUploadImage.js";
import { presetsListPresets } from "../../src/funcs/presetsListPresets.js";
import { usageGetUsage } from "../../src/funcs/usageGetUsage.js";
import { PlanStatus } from "../../src/models/components/usageresponse.js";
import type { UploadImageRequestBody } from "../../src/models/operations/uploadimage.js";
import {
  ErrorResponse,
  ImgsrcDefaultError,
  SDKValidationError,
} from "../../src/models/errors/index.js";
import { json, sdkWith } from "../helpers.js";

// Each test checks the request the SDK puts on the wire and parses a response
// shaped like the API's: optional keys omitted, never null.

const ID = "abcdef1234567890";

const links = { self: `/api/v1/images/${ID}`, delete: `/api/v1/images/${ID}` };
const formats = {
  webp: "https://img-src.io/i/john/blog/2024/photo.webp",
  avif: "https://img-src.io/i/john/blog/2024/photo.avif",
  jpeg: "https://img-src.io/i/john/blog/2024/photo.jpg",
  png: "https://img-src.io/i/john/blog/2024/photo.png",
  jxl: "https://img-src.io/i/john/blog/2024/photo.jxl",
};
// The upload response has no `dimensions`: the API does not send it.
const uploaded = {
  id: ID,
  hash: "f".repeat(64),
  url: "/john/blog/2024/photo.png",
  paths: ["blog/2024/photo.png"],
  is_new: true,
  size: 2048,
  format: "png",
  available_formats: formats,
  uploaded_at: "2026-12-01T00:00:00.000Z",
  visibility: "private",
  _links: links,
};
const preset = {
  id: "preset_abc123",
  name: "thumbnail",
  description: null,
  params: { w: 200, h: 200, fit: "cover" },
  created_at: 1764547200,
  updated_at: 1764547200,
  usage_count: 0,
};
const userSettings = {
  id: "user_1",
  username: "john",
  plan: "pro",
  delivery_formats: ["webp", "avif"],
  default_quality: 80,
  default_fit_mode: "cover",
  theme: "system",
  language: "en",
  created_at: 1764547200,
  updated_at: 1764547200,
  total_uploads: 3,
  storage_used_bytes: 6144,
};

function sent(calls: Request[], i = 0) {
  const req = calls[i]!;
  const url = new URL(req.url);
  return {
    req,
    method: req.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
  };
}

const bodyJSON = async (req: Request) => JSON.parse(await req.text());

describe("images.uploadImage", () => {
  it("sends file, target_path and visibility as multipart fields", async () => {
    const { sdk, calls } = sdkWith(async () => json(201, uploaded));
    const res = await sdk.images.uploadImage({
      file: { fileName: "photo.png", content: new Uint8Array([137, 80, 78, 71]) },
      targetPath: "blog/2024",
      visibility: "private",
    });

    const { method, path } = sent(calls);
    expect([method, path]).toEqual(["POST", "/api/v1/images"]);
    const form = await calls[0]!.formData();
    expect([...form.keys()].sort()).toEqual(["file", "target_path", "visibility"]);
    const file = form.get("file") as File;
    // The API stores the image at `${target_path}/${file name}`.
    expect(file.name).toBe("photo.png");
    expect(file.type).toBe("image/png");
    expect(file.size).toBe(4);
    expect(form.get("target_path")).toBe("blog/2024");
    expect(form.get("visibility")).toBe("private");

    const body = res.uploadResponse!;
    expect(body.paths).toEqual(["blog/2024/photo.png"]);
    expect(body.dimensions).toBeUndefined();
    expect(body.availableFormats.webp).toBe(formats.webp);
    expect(body.links.self).toBe(links.self);
    expect(body.uploadedAt).toBeInstanceOf(Date);
  });

  it("uses a File's own name and sends no optional fields", async () => {
    const { sdk, calls } = sdkWith(async () => json(201, uploaded));
    await sdk.images.uploadImage({
      file: new File([new Uint8Array([1, 2])], "cat.webp", { type: "image/webp" }),
    });
    const form = await calls[0]!.formData();
    expect([...form.keys()]).toEqual(["file"]);
    expect((form.get("file") as File).name).toBe("cat.webp");
  });

  it("reads a stream into the file part", async () => {
    const { sdk, calls } = sdkWith(async () => json(201, uploaded));
    const content = new Blob([new Uint8Array([1, 2, 3])]).stream();
    await sdk.images.uploadImage({ file: { fileName: "a.jpg", content } });
    const file = (await calls[0]!.formData()).get("file") as File;
    expect([file.name, file.type, file.size]).toEqual(["a.jpg", "image/jpeg", 3]);
  });

  it("leaves out target_path and visibility when they are null", async () => {
    const { sdk, calls } = sdkWith(async () => json(201, uploaded));
    await sdk.images.uploadImage({
      file: new File([new Uint8Array([1])], "a.png"),
      targetPath: null,
      visibility: null,
    } as unknown as UploadImageRequestBody);
    expect([...(await calls[0]!.formData()).keys()]).toEqual(["file"]);
  });

  it("reads a stream that is not a native ReadableStream", async () => {
    // e.g. a polyfill's or another realm's stream: instanceof fails.
    const { sdk, calls } = sdkWith(async () => json(201, uploaded));
    const native = new Blob([new Uint8Array([1, 2, 3, 4])]).stream();
    const content = { getReader: () => native.getReader() } as unknown as ReadableStream<Uint8Array>;
    await sdk.images.uploadImage({ file: { fileName: "a.png", content } });
    const file = (await calls[0]!.formData()).get("file") as File;
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("refuses content it cannot read instead of uploading its text", async () => {
    const { sdk, calls } = sdkWith(async () => json(201, uploaded));
    const res = await imagesUploadImage(sdk, {
      file: { fileName: "a.png", content: "not bytes" as unknown as Uint8Array },
    });
    expect(res.error).toBeInstanceOf(SDKValidationError);
    expect(calls).toHaveLength(0);
  });

  it("refuses a Blob without a name instead of uploading it as \"blob\"", async () => {
    const { sdk, calls } = sdkWith(async () => json(201, uploaded));
    const res = await imagesUploadImage(sdk, {
      file: new Blob([new Uint8Array([1])]) as File,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toBeInstanceOf(SDKValidationError);
    expect(calls).toHaveLength(0);
  });

  it("exposes the existing image on a 409", async () => {
    const { sdk } = sdkWith(async () =>
      json(409, {
        error: {
          code: "DUPLICATE_IMAGE",
          message: "Image with same content already exists",
          status: 409,
        },
        existing_image: { ...uploaded, is_new: false },
      }),
    );
    const err = (await sdk.images
      .uploadImage({ file: { fileName: "photo.png", content: new Uint8Array([1]) } })
      .catch((e: unknown) => e)) as ErrorResponse;
    expect(err).toBeInstanceOf(ErrorResponse);
    expect(err.error.code).toBe("DUPLICATE_IMAGE");
    expect(err.existingImage?.id).toBe(ID);
    expect(err.existingImage?.isNew).toBe(false);
  });
});

describe("images.listImages", () => {
  const page = (offset: number, count: number, hasMore: boolean) => ({
    images: Array.from({ length: count }, (_, i) => ({
      id: `img${offset + i}`.padEnd(16, "0"),
      original_filename: "photo.png",
      size: 10,
      uploaded_at: "2026-12-01T00:00:00.000Z",
      url: `/api/v1/images/img${offset + i}`,
      paths: ["blog/photo.png"],
      visibility: "public",
    })),
    folders: [{ name: "2024", image_count: 3 }],
    total: 5,
    limit: count,
    offset,
    has_more: hasMore,
    path_filter: "blog",
  });

  it("filters by folder with the `path` query parameter", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, page(20, 1, false)));
    const res = await sdk.images.listImages(10, 20, "blog");
    expect(sent(calls)).toMatchObject({
      method: "GET",
      path: "/api/v1/images",
      query: { limit: "10", offset: "20", path: "blog" },
    });
    expect(res.imageListResponse!.folders[0]!.imageCount).toBe(3);
    expect(res.imageListResponse!.pathFilter).toBe("blog");
  });

  it("leaves out parameters the caller did not set", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, page(0, 1, false)));
    await sdk.images.listImages();
    expect(sent(calls).query).toEqual({});
  });

  it("pages by offset while has_more is true", async () => {
    const pages = [page(0, 2, true), page(2, 2, true), page(4, 1, false)];
    const { sdk, calls } = sdkWith(async (req) => {
      const offset = Number(new URL(req.url).searchParams.get("offset") ?? 0);
      return json(200, pages[offset / 2]);
    });
    const seen: number[] = [];
    for await (const p of await sdk.images.listImages(2, undefined, "blog")) {
      seen.push(p.imageListResponse!.offset);
    }
    expect(seen).toEqual([0, 2, 4]);
    expect(calls.map((c) => sent([c]).query)).toEqual([
      { limit: "2", path: "blog" },
      { limit: "2", offset: "2", path: "blog" },
      { limit: "2", offset: "4", path: "blog" },
    ]);
  });

  it("stops on has_more: false even when the page is full", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, page(0, 2, false)));
    const res = await sdk.images.listImages(2);
    expect(res.next()).toBeNull();
    expect(calls).toHaveLength(1);
  });
});

describe("other image operations", () => {
  it("searchImages sends q and limit", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, { results: [], total: 0, query: "cat" }),
    );
    const res = await sdk.images.searchImages("cat", 5);
    expect(sent(calls)).toMatchObject({
      method: "GET",
      path: "/api/v1/images/search",
      query: { q: "cat", limit: "5" },
    });
    expect(res.searchResponse!.query).toBe("cat");
  });

  it("getImage parses metadata without the optional dimensions", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, {
        id: ID,
        metadata: {
          hash: "f".repeat(64),
          original_filename: "photo.png",
          size: 2048,
          uploaded_at: "2026-12-01T00:00:00.000Z",
          mime_type: "image/png",
        },
        urls: { original: formats.png, ...formats },
        visibility: "public",
        _links: links,
      }),
    );
    const res = await sdk.images.getImage(ID);
    expect(sent(calls)).toMatchObject({ method: "GET", path: `/api/v1/images/${ID}` });
    const meta = res.metadataResponse!;
    expect(meta.metadata.width).toBeUndefined();
    expect(meta.urls.jxl).toBe(formats.jxl);
    expect(meta.links.delete).toBe(links.delete);
  });

  it("deleteImage sends DELETE /images/{id}", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, {
        success: true,
        message: "Image deleted",
        deleted_paths: ["blog/2024/photo.png"],
        deleted_at: "2026-12-01T00:00:00.000Z",
      }),
    );
    const res = await sdk.images.deleteImage(ID);
    expect(sent(calls)).toMatchObject({ method: "DELETE", path: `/api/v1/images/${ID}` });
    expect(res.deleteResponse!.deletedPaths).toEqual(["blog/2024/photo.png"]);
  });

  it("createSignedUrl sends a JSON body even without options", async () => {
    // An empty body with Content-Type: application/json fails the API's JSON
    // validator, so the SDK always sends a body, with the 3600 s default.
    const signed = {
      signed_url: `${formats.png}?sig=abc`,
      expires_at: 1764550800,
      expires_in_seconds: 3600,
    };
    const { sdk, calls } = sdkWith(async () => json(200, signed));
    const res = await sdk.images.createSignedUrl(ID);
    await sdk.images.createSignedUrl(ID, { expiresInSeconds: 600 });

    expect(sent(calls)).toMatchObject({
      method: "POST",
      path: `/api/v1/images/${ID}/signed-url`,
    });
    expect(calls[0]!.headers.get("content-type")).toBe("application/json");
    expect(await bodyJSON(calls[0]!)).toEqual({ expires_in_seconds: 3600 });
    expect(await bodyJSON(calls[1]!)).toEqual({ expires_in_seconds: 600 });
    expect(res.signedUrlResponse!.expiresInSeconds).toBe(3600);
  });

  it("updateImageVisibility sends PATCH with the visibility", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, { id: ID, visibility: "private", message: "Visibility updated to private" }),
    );
    const res = await sdk.images.updateImageVisibility(ID, { visibility: "private" });
    expect(sent(calls)).toMatchObject({
      method: "PATCH",
      path: `/api/v1/images/${ID}/visibility`,
    });
    expect(await bodyJSON(calls[0]!)).toEqual({ visibility: "private" });
    expect(res.updateVisibilityResponse!.visibility).toBe("private");
  });

  it("deleteImagePath keeps the slashes of a nested path", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, {
        success: true,
        message: "Path deleted",
        remaining_paths: [],
        image_deleted: true,
        deleted_at: "2026-12-01T00:00:00.000Z",
      }),
    );
    const res = await sdk.images.deleteImagePath("john", "blog/2024/photo.png");
    expect(sent(calls)).toMatchObject({
      method: "DELETE",
      path: "/api/v1/images/path/john/blog/2024/photo.png",
    });
    expect(res.pathDeleteResponse!.imageDeleted).toBe(true);
  });
});

describe("presets", () => {
  it("listPresets", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, { presets: [preset], total: 1 }));
    const res = await sdk.presets.listPresets();
    expect(sent(calls)).toMatchObject({ method: "GET", path: "/api/v1/settings/presets" });
    expect(res.listPresetsResponse!.presets[0]!.description).toBeNull();
  });

  it("createPreset sends name, description and params", async () => {
    const { sdk, calls } = sdkWith(async () => json(201, preset));
    const res = await sdk.presets.createPreset({
      name: "thumbnail",
      description: "Square thumbnail",
      params: { w: 200, h: 200, fit: "cover" },
    });
    expect(sent(calls)).toMatchObject({ method: "POST", path: "/api/v1/settings/presets" });
    expect(await bodyJSON(calls[0]!)).toEqual({
      name: "thumbnail",
      description: "Square thumbnail",
      params: { w: 200, h: 200, fit: "cover" },
    });
    expect(res.preset!.usageCount).toBe(0);
  });

  it("getPreset and updatePreset address the preset by ID", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, preset));
    await sdk.presets.getPreset("preset_abc123");
    await sdk.presets.updatePreset("preset_abc123", { description: null });
    expect(sent(calls, 0)).toMatchObject({
      method: "GET",
      path: "/api/v1/settings/presets/preset_abc123",
    });
    expect(sent(calls, 1)).toMatchObject({
      method: "PUT",
      path: "/api/v1/settings/presets/preset_abc123",
    });
    expect(await bodyJSON(calls[1]!)).toEqual({ description: null });
  });

  it("deletePreset addresses the preset by name", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, { success: true, message: "Preset has been deleted" }),
    );
    const res = await sdk.presets.deletePreset("thumbnail");
    expect(sent(calls)).toMatchObject({
      method: "DELETE",
      path: "/api/v1/settings/presets/thumbnail",
    });
    expect(res.deletePresetResponse!.success).toBe(true);
  });
});

describe("settings and usage", () => {
  it("getSettings parses settings without the optional fields", async () => {
    const { sdk, calls } = sdkWith(async () => json(200, { settings: userSettings }));
    const res = await sdk.settings.getSettings();
    expect(sent(calls)).toMatchObject({ method: "GET", path: "/api/v1/settings" });
    expect(res.settingsResponse!.settings.email).toBeUndefined();
    expect(res.settingsResponse!.settings.defaultMaxWidth).toBeUndefined();
  });

  it("updateSettings sends snake_case fields, null clears a limit", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, { settings: userSettings, message: "Settings updated" }),
    );
    const res = await sdk.settings.updateSettings({
      defaultQuality: 85,
      defaultMaxWidth: null,
    });
    expect(sent(calls)).toMatchObject({ method: "PUT", path: "/api/v1/settings" });
    expect(await bodyJSON(calls[0]!)).toEqual({
      default_quality: 85,
      default_max_width: null,
    });
    expect(res.settingsUpdateResponse!.message).toBe("Settings updated");
  });

  it("getUsage parses plan_status `cancelled`", async () => {
    const { sdk, calls } = sdkWith(async () =>
      json(200, {
        plan: "pro",
        plan_name: "Pro",
        plan_status: "cancelled",
        subscription_ends_at: 1767225600,
        plan_limits: {
          max_uploads_per_month: null,
          max_storage_bytes: 10737418240,
          max_bandwidth_per_month: null,
          max_api_requests_per_month: null,
          max_transformations_per_month: 50000,
        },
        total_images: 3,
        storage_used_bytes: 6144,
        storage_used_mb: 0.01,
        storage_used_gb: 0,
        current_period: {
          period: "2026-12",
          period_start: 1764547200,
          period_end: 1767225600,
          uploads: 3,
          bandwidth_bytes: 0,
          api_requests: 12,
          transformations: 4,
        },
        credits: { storage_bytes: 0, api_requests: 0, transformations: 0 },
      }),
    );
    const res = await usageGetUsage(sdk);
    expect(sent(calls)).toMatchObject({ method: "GET", path: "/api/v1/usage" });
    expect(res.ok).toBe(true);
    const usage = res.value!.usageResponse!;
    expect(usage.planStatus).toBe(PlanStatus.Cancelled);
    expect(usage.subscriptionEndsAt).toBe(1767225600);
    expect(usage.planLimits.maxUploadsPerMonth).toBeNull();
  });
});

describe("error responses", () => {
  const errorFor = async (response: Response) => {
    const { sdk } = sdkWith(async () => response);
    return sdk.images.getImage(ID).catch((e: unknown) => e);
  };

  it("raises every API error status as ErrorResponse, 403 included", async () => {
    const err = await errorFor(
      json(403, {
        error: { code: "PRO_REQUIRED", message: "Presets are a Pro feature.", status: 403 },
      }),
    );
    expect(err).toBeInstanceOf(ErrorResponse);
    expect((err as ErrorResponse).error.code).toBe("PRO_REQUIRED");
  });

  it("carries retry_after and the rate-limit headers of a 429", async () => {
    const err = (await errorFor(
      json(
        429,
        {
          error: {
            code: "RATE_LIMIT_EXCEEDED",
            message: "Too many requests. Please try again later.",
            status: 429,
            retry_after: 1764547260,
          },
        },
        {
          "x-ratelimit-limit": "100",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1764547260",
        },
      ),
    )) as ErrorResponse;
    expect(err).toBeInstanceOf(ErrorResponse);
    expect(err.error.retryAfter).toBe(1764547260);
    expect(err.httpMeta.response.headers.get("x-ratelimit-remaining")).toBe("0");
  });

  it("carries the field details of a VALIDATION_ERROR", async () => {
    const err = (await errorFor(
      json(400, {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          status: 400,
          details: [{ path: "id", message: "Too small", code: "too_small" }],
        },
      }),
    )) as ErrorResponse;
    expect(err.error.details).toEqual([
      { path: "id", message: "Too small", code: "too_small" },
    ]);
  });

  it("reports a non-JSON error page as ImgsrcDefaultError", async () => {
    const err = await errorFor(
      new Response("<html>Bad gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      }),
    );
    expect(err).toBeInstanceOf(ImgsrcDefaultError);
    expect((err as ImgsrcDefaultError).httpMeta.response.status).toBe(502);
  });

  it("returns an error, not a throw, for a broken JSON body", async () => {
    const { sdk } = sdkWith(async () =>
      new Response("{not json", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const res = await usageGetUsage(sdk);
    expect(res.ok).toBe(false);
    expect(res.error).toBeInstanceOf(ImgsrcDefaultError);
  });
});

describe("authorization", () => {
  it("resolves an async bearerAuth for each call", async () => {
    let n = 0;
    const { sdk, calls } = sdkWith(
      async () => json(200, { presets: [], total: 0 }),
      { bearerAuth: async () => `imgsrc_${++n}` },
    );
    await presetsListPresets(sdk);
    await presetsListPresets(sdk);
    expect(calls.map((c) => c.headers.get("authorization"))).toEqual([
      "Bearer imgsrc_1",
      "Bearer imgsrc_2",
    ]);
  });
});
