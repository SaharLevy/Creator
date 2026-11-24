import { errorCodeSchema } from "@creator/shared";
import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import { DiskStorage } from "../storage/disk.js";
import { getStorage } from "../storage/index.js";
import { ForbiddenError } from "../utils/customErrors.js";
import { validate } from "../utils/validate.js";
import { validation } from "./validation.js";

/**
 * Dev only, and mounted only when `ENABLE_DEV_DOWNLOAD=true`: in production
 * this route does not exist. It stands in for R2's side of a presigned GET
 * (downloads, posters, the share page's video, and the gallery's template
 * previews, posters and hero images), so it calls `DiskStorage`
 * directly. The token in the URL authorizes it, as a presigned signature
 * does, so no session cookie is needed. `dotfiles: "allow"` because the
 * default root is `.storage`, which `sendFile` otherwise refuses; the path
 * comes from a signed key that `DiskStorage.pathOf` keeps inside the root.
 */
export const projectsDevRouter = Router();

projectsDevRouter.get(
  "/files/:token",
  validate(validation.fileFor, async (req, res) => {
    const storage = getStorage();
    const path = storage instanceof DiskStorage && (await storage.fileFor(req.params.token));
    if (!path) throw new ForbiddenError(errorCodeSchema.enum.forbidden);
    res.status(StatusCodes.OK).sendFile(path, { dotfiles: "allow" });
  })
);
