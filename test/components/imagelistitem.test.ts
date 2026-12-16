import { describe, it, expect } from "vitest";
import { imageListItemFromJSON } from "../../src/models/components/imagelistitem.js";
import { presetFromJSON } from "../../src/models/components/preset.js";

describe("ImageListItem", () => {
  const baseItem = {
    id: "img123",
    original_filename: "photo.png",
    sanitized_filename: "photo.png",
    size: 102400,
    uploaded_at: "2024-06-01T12:00:00Z",
    url: "/api/v1/images/img123",
    cdn_url: "https://cdn.img-src.io/john/photo.png",
    paths: ["/john/photo.png"],
    visibility: "private",
    active_signed_url: null,
  };

  it("parses with visibility and optional fields", () => {
    const result = imageListItemFromJSON(JSON.stringify(baseItem));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.id).toBe("img123");
      expect(result.value.originalFilename).toBe("photo.png");
      expect(result.value.visibility).toBe("private");
      expect(result.value.uploadedAt).toBeInstanceOf(Date);
      expect(result.value.activeSignedUrl).toBeUndefined();
    }
  });

  it("treats null active_signed_url as undefined", () => {
    const result = imageListItemFromJSON(JSON.stringify(baseItem));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.activeSignedUrl).toBeUndefined();
    }
  });

  it("works with active_signed_url field present", () => {
    const withSignedUrl = {
      ...baseItem,
      active_signed_url: {
        signed_url: "https://example.com/signed?token=xyz",
        expires_at: 1700000000,
      },
    };
    const result = imageListItemFromJSON(JSON.stringify(withSignedUrl));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.activeSignedUrl).toBeDefined();
      expect(result.value.activeSignedUrl!.signedUrl).toBe(
        "https://example.com/signed?token=xyz"
      );
      expect(result.value.activeSignedUrl!.expiresAt).toBe(1700000000);
    }
  });

  it("parses when optional keys are omitted, as the API sends them", () => {
    const {
      sanitized_filename: _s,
      cdn_url: _c,
      active_signed_url: _a,
      ...omitted
    } = baseItem;
    const result = imageListItemFromJSON(JSON.stringify(omitted));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.sanitizedFilename).toBeUndefined();
      expect(result.value.cdnUrl).toBeUndefined();
      expect(result.value.activeSignedUrl).toBeUndefined();
    }
  });

  it("still rejects an omitted required key", () => {
    const { id: _id, ...withoutId } = baseItem;
    expect(imageListItemFromJSON(JSON.stringify(withoutId)).ok).toBe(false);
  });
});

describe("nullable fields", () => {
  const preset = {
    id: "p1",
    name: "thumb",
    params: { w: 200 },
    created_at: 1,
    updated_at: 2,
    usage_count: 0,
  };

  it("maps an omitted nullable key to null", () => {
    const result = presetFromJSON(JSON.stringify(preset));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.description).toBeNull();
  });

  it("keeps null and string values", () => {
    for (const description of [null, "small"]) {
      const result = presetFromJSON(JSON.stringify({ ...preset, description }));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.description).toBe(description);
    }
  });
});
