import * as components from "../components/index.js";
import { Visibility } from "../components/visibility.js";

export type FileT = {
  /**
   * File name sent to the API, which keeps it as the last path segment
   * (e.g. "photo.png"). It also sets the part's Content-Type.
   */
  fileName: string;
  content: ReadableStream<Uint8Array> | Blob | ArrayBuffer | Uint8Array;
};

export type UploadImageRequestBody = {
  /**
   * Image to upload: a `File` (its name is used) or `{ fileName, content }`
   */
  file: FileT | File;
  /**
   * Folder to upload into (e.g. "blog/2024"). The API appends the file's
   * own name, so the image is stored at `blog/2024/photo.png`.
   */
  targetPath?: string | undefined;
  /**
   * `private` requires the Pro plan. The API default is `public`.
   */
  visibility?: Visibility | undefined;
};

export type UploadImageResponse = {
  httpMeta: components.HTTPMetadata;
  /**
   * Image uploaded successfully
   */
  uploadResponse?: components.UploadResponse | undefined;
};
