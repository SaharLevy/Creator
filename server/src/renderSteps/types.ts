import type { HydratedDocument, InferSchemaType } from "mongoose";
import type { RENDER_STEP_STATUSES, renderStepSchema } from "./model.js";

export type RenderStepDoc = HydratedDocument<InferSchemaType<typeof renderStepSchema>>;
export type RenderStepData = InferSchemaType<typeof renderStepSchema>;
export type RenderStepStatus = (typeof RENDER_STEP_STATUSES)[number];
