import { ImgsrcCore } from "../core.js";
import { getContentTypeFromFileName } from "../lib/files.js";
import { callOperation } from "../lib/operation.js";
import { RequestOptions } from "../lib/sdks.js";
import * as components from "../models/components/index.js";
import { APIError, SDKValidationError } from "../models/errors/index.js";
import * as operations from "../models/operations/index.js";
import { APICall, APIPromise } from "../types/async.js";
import { isBlobLike } from "../types/blobs.js";
import { ERR, Result } from "../types/fp.js";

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
export function imagesUploadImage(
  client: ImgsrcCore,
  request: operations.UploadImageRequestBody,
  options?: RequestOptions,
): APIPromise<Result<operations.UploadImageResponse, APIError>> {
  return new APIPromise($do(client, request, options));
}

async function $do(
  client: ImgsrcCore,
  request: operations.UploadImageRequestBody,
  options?: RequestOptions,
): Promise<[Result<operations.UploadImageResponse, APIError>, APICall]> {
  let form: FormData;
  try {
    form = await uploadForm(request);
  } catch (err) {
    return [
      ERR(new SDKValidationError("Input validation failed", err, request)),
      { status: "invalid" },
    ];
  }

  return callOperation<operations.UploadImageResponse>(client, {
    method: "POST",
    path: "/api/v1/images",
    form,
    status: 201,
    result: { key: "uploadResponse", schema: components.UploadResponse$inboundSchema },
  }, options);
}

async function uploadForm(
  request: operations.UploadImageRequestBody,
): Promise<FormData> {
  const file = request?.file;
  let blob: Blob;
  let fileName: string;
  if (isBlobLike(file)) {
    const name = (file as { name?: unknown }).name;
    if (typeof name !== "string" || !name) {
      throw new Error(
        "file: a Blob without a name would be stored as \"blob\"; "
          + "pass a File or { fileName, content }",
      );
    }
    // FormData sends a typeless Blob as application/octet-stream, which the
    // API would store as the image's mime_type.
    const type = file.type || getContentTypeFromFileName(name);
    blob = type && type !== file.type ? file.slice(0, file.size, type) : file;
    fileName = name;
  } else if (file != null && typeof file.fileName === "string" && file.fileName) {
    fileName = file.fileName;
    blob = new Blob([await toBlobPart(file.content)], {
      type: getContentTypeFromFileName(fileName) || "application/octet-stream",
    });
  } else {
    throw new Error("file: expected a File or { fileName, content }");
  }

  const form = new FormData();
  form.append("file", blob, fileName);
  // null means "not set" here, as in query parameters; FormData would
  // otherwise send the text "null" and store the image under a "null" folder.
  if (request.targetPath != null) {
    form.append("target_path", request.targetPath);
  }
  if (request.visibility != null) {
    form.append("visibility", request.visibility);
  }
  return form;
}

// FormData takes a Blob, so a stream is read into memory first. The checks
// are structural where they can be: a polyfill's or another realm's stream
// fails `instanceof ReadableStream`, and new Blob() would turn it into the
// text "[object ReadableStream]".
async function toBlobPart(content: unknown): Promise<BlobPart> {
  if (
    content instanceof Blob
    || content instanceof ArrayBuffer
    || ArrayBuffer.isView(content)
  ) {
    return content as BlobPart;
  }
  if (typeof (content as ReadableStream | null)?.getReader === "function") {
    const reader = (content as ReadableStream<Uint8Array>).getReader();
    const chunks: BlobPart[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks);
      chunks.push(value as BlobPart);
    }
  }
  if (isBlobLike(content)) {
    return content.arrayBuffer();
  }
  throw new Error(
    "file.content: expected a ReadableStream, Blob, ArrayBuffer or Uint8Array",
  );
}
