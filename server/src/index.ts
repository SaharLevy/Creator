import { createApp } from "./app.js";
import { connectDB } from "./config/db.js";

/** HTTP entrypoint. The worker is `worker.ts` — same codebase, same Managers. */
const port = Number(process.env.PORT ?? 4000);
await connectDB();
createApp().listen(port, () => console.log(`Server listening on ${port}`));
