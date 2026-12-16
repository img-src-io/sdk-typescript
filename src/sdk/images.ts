import { imagesCreateSignedUrl } from "../funcs/imagesCreateSignedUrl.js";
import { imagesDeleteImage } from "../funcs/imagesDeleteImage.js";
import { imagesDeleteImagePath } from "../funcs/imagesDeleteImagePath.js";
import { imagesGetImage } from "../funcs/imagesGetImage.js";
import { imagesListImages } from "../funcs/imagesListImages.js";
import { imagesSearchImages } from "../funcs/imagesSearchImages.js";
import { imagesUpdateImageVisibility } from "../funcs/imagesUpdateImageVisibility.js";
import { imagesUploadImage } from "../funcs/imagesUploadImage.js";
import { ClientSDK, RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import * as operations from "../models/operations/index.js";
import { unwrapAsync } from "../types/fp.js";
import { PageIterator, unwrapResultIterator } from "../types/operations.js";

export class Images extends ClientSDK {
  /**
   * Upload image
   *
   * @remarks
   * Uploads an image as `multipart/form-data`.
   *
   * The API stores the image at `{targetPath}/{file name}`, so `targetPath`
   * names a folder and the file name comes from `file`: a `File`'s own name, or
   * `fileName` when `file` is `{ fileName, content }`. A plain `Blob` has no
   * name and is rejected; wrap it as `{ fileName, content }`.
   */
  async uploadImage(
    request: operations.UploadImageRequestBody,
    options?: RequestOptions,
  ): Promise<operations.UploadImageResponse> {
    return unwrapAsync(imagesUploadImage(this, request, options));
  }

  /**
   * List images
   *
   * @remarks
   * Lists the images directly inside one folder, plus its subfolders, newest
   * first. `path` selects the folder (e.g. `"blog/2024"`); leave it out for the
   * top level. `limit` is 1-100 (API default 50).
   *
   * The result is also an async iterable over the pages, which stops when the
   * API reports `has_more: false`.
   */
  async listImages(
    limit?: number | undefined,
    offset?: number | null | undefined,
    path?: string | undefined,
    options?: RequestOptions,
  ): Promise<PageIterator<operations.ListImagesResponse, { offset: number }>> {
    return unwrapResultIterator(imagesListImages(this, limit, offset, path, options));
  }

  /**
   * Search images
   *
   * @remarks
   * Searches the caller's images by original filename (case-insensitive substring match).
   */
  async searchImages(
    q: string,
    limit?: number | undefined,
    options?: RequestOptions,
  ): Promise<operations.SearchImagesResponse> {
    return unwrapAsync(imagesSearchImages(this, q, limit, options));
  }

  /**
   * Get image metadata
   *
   * @remarks
   * Returns an image's metadata, CDN URLs and visibility.
   */
  async getImage(
    id: string,
    options?: RequestOptions,
  ): Promise<operations.GetImageResponse> {
    return unwrapAsync(imagesGetImage(this, id, options));
  }

  /**
   * Delete image
   *
   * @remarks
   * Deletes an image and all of its paths.
   */
  async deleteImage(
    id: string,
    options?: RequestOptions,
  ): Promise<operations.DeleteImageResponse> {
    return unwrapAsync(imagesDeleteImage(this, id, options));
  }

  /**
   * Create signed URL
   *
   * @remarks
   * Creates a time-limited signed URL for an image. Requires the Pro plan.
   *
   * Without `body`, the URL expires after the API default of 3600 seconds.
   */
  async createSignedUrl(
    id: string,
    body?: components.CreateSignedUrlRequest | undefined,
    options?: RequestOptions,
  ): Promise<operations.CreateSignedUrlResponse> {
    return unwrapAsync(imagesCreateSignedUrl(this, id, body, options));
  }

  /**
   * Update image visibility
   *
   * @remarks
   * Makes an image public or private. Requires the Pro plan. Private images are served only through signed URLs.
   */
  async updateImageVisibility(
    id: string,
    body: components.UpdateVisibilityRequest,
    options?: RequestOptions,
  ): Promise<operations.UpdateImageVisibilityResponse> {
    return unwrapAsync(imagesUpdateImageVisibility(this, id, body, options));
  }

  /**
   * Delete image path
   *
   * @remarks
   * Removes one path from an image. Removing the last path deletes the image.
   *
   * `filepath` may contain slashes for nested folders (`blog/2024/photo.png`);
   * each segment is percent-encoded on its own. `username` must be the
   * caller's own username.
   */
  async deleteImagePath(
    username: string,
    filepath: string,
    options?: RequestOptions,
  ): Promise<operations.DeleteImagePathResponse> {
    return unwrapAsync(imagesDeleteImagePath(this, username, filepath, options));
  }
}
