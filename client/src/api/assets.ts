import {
  type Asset,
  assetSchema,
  type ObjectIdString,
  type UploadUrlBody,
  uploadUrlResponseSchema,
} from "@creator/shared";
import { putFile, request, requestNoContent } from "../common/api";

/**
 * The `/api/assets` routes. A photo goes up in the server's three steps:
 * ask for a presigned URL, PUT the file to it, then confirm it landed.
 * The confirmed asset says whether the photo is usable.
 */
export async function upload(
  file: File,
  contentType: UploadUrlBody["contentType"]
): Promise<Asset> {
  const { assetId, uploadUrl } = await request("/api/assets/upload-url", uploadUrlResponseSchema, {
    method: "POST",
    data: { contentType },
  });
  await putFile(uploadUrl, file);
  return request(`/api/assets/${assetId}/confirm`, assetSchema, { method: "POST" });
}

export function deleteAsset(id: ObjectIdString): Promise<void> {
  return requestNoContent(`/api/assets/${id}`, { method: "DELETE" });
}
