import { ImgsrcCore } from "../core.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APICall, APIPromise } from "../types/async.js";
import { Result } from "../types/fp.js";
import {
  createPageIterator,
  haltIterator,
  PageIterator,
} from "../types/operations.js";

type ListImagesPage = PageIterator<
  Result<operations.ListImagesResponse, APIError>,
  { offset: number }
>;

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
export function imagesListImages(
  client: ImgsrcCore,
  limit?: number | undefined,
  offset?: number | null | undefined,
  path?: string | undefined,
  options?: RequestOptions,
): APIPromise<ListImagesPage> {
  return new APIPromise($do(client, limit, offset, path, options));
}

async function $do(
  client: ImgsrcCore,
  limit?: number | undefined,
  offset?: number | null | undefined,
  path?: string | undefined,
  options?: RequestOptions,
): Promise<[ListImagesPage, APICall]> {
  const [result, call] = await callOperation<operations.ListImagesResponse>(client, {
    method: "GET",
    path: "/api/v1/images",
    query: { limit, offset, path },
    status: 200,
    result: { key: "imageListResponse", schema: components.ImageListResponse$inboundSchema },
  }, options);
  if (!result.ok) {
    return [haltIterator(result), call];
  }

  const list = result.value.imageListResponse;
  if (!list?.hasMore || list.images.length === 0) {
    return [haltIterator(result), call];
  }
  const nextOffset = list.offset + list.images.length;
  const page = {
    ...result,
    next: () => imagesListImages(client, limit, nextOffset, path, options),
    "~next": { offset: nextOffset },
  };
  return [{ ...page, ...createPageIterator(page, (v) => !v.ok) }, call];
}
