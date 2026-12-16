/**
 * Uploads ./photo.png into the folder "examples", then lists that folder.
 *
 * Run from the examples directory:
 *   npm run build && npx tsx uploadImage.example.ts
 */
import "dotenv/config";
import { openAsBlob } from "node:fs";
import { Imgsrc } from "@img-src/sdk";
import { ErrorResponse } from "@img-src/sdk/models/errors";

const imgsrc = new Imgsrc({ bearerAuth: process.env["IMGSRC_API_KEY"] });

async function main() {
  try {
    const { uploadResponse } = await imgsrc.images.uploadImage({
      // openAsBlob returns a Blob without a name, so pass the name here.
      // The API stores the image at "examples/photo.png".
      file: { fileName: "photo.png", content: await openAsBlob("./photo.png") },
      targetPath: "examples",
    });
    console.log("Uploaded:", uploadResponse?.paths, uploadResponse?.availableFormats.webp);
  } catch (err) {
    // 409: the same content (DUPLICATE_IMAGE) or file name (PATH_CONFLICT)
    // already exists.
    if (err instanceof ErrorResponse && err.existingImage) {
      console.log(`${err.error.code}: existing image ${err.existingImage.id}`);
    } else {
      throw err;
    }
  }

  const page = await imgsrc.images.listImages(20, undefined, "examples");
  for (const image of page.imageListResponse?.images ?? []) {
    console.log(image.id, image.paths, image.cdnUrl);
  }
}

main().catch(console.error);
