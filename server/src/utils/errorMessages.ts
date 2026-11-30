import type { ErrorCode } from "@creator/shared";

/**
 * The human text for every error code. Keyed by the shared enum, so adding a
 * code without a message is a compile error. Errors are thrown by code alone
 * (`new NotFoundError(errorCodeSchema.enum.character_not_found)`); anything
 * specific to one occurrence (which field, how many photos) goes in
 * `details`, never in the message.
 */
export const errorMessages: Record<ErrorCode, string> = {
  internal: "Something went wrong",
  validation_failed: "Validation failed",
  unauthorized: "Not signed in",
  forbidden: "Not allowed",
  rate_limited: "Too many requests",
  insufficient_credits: "Not enough credits",
  bad_signature: "Bad signature",
  asset_not_found: "Photo not found",
  character_not_found: "Character not found",
  project_not_found: "Project not found",
  template_not_found: "Template not found",
  render_job_not_found: "Render job not found",
  render_step_not_found: "Render step not found",
  consent_outdated: "The consent text has changed; please accept it again",
  not_enough_photos: "Not enough usable photos",
  sheet_in_progress: "A sheet is already being generated",
  character_has_sheet: "This character already has a sheet; make a new character for other photos",
  field_required: "A required field is missing",
  field_too_long: "A field is too long",
  character_not_ready: "A character's sheet is not ready",
  render_in_progress: "A render is already in progress",
  email_taken: "Email already registered",
  bad_credentials: "Wrong email or password",
  asset_in_use: "A character uses this photo",
  upload_missing: "The photo has not finished uploading",
  project_rendered: "The video is already made; its answers can't be edited here",
  export_not_ready: "The video is not ready yet",
  field_unknown: "This template has no such field",
  diegetic_change: "That text is part of the video; changing it needs a new render",
  pack_not_found: "Credit pack not found",
};
