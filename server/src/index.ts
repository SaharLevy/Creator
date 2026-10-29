import { createApp } from "./app.js";
import { connectDB } from "./config/db.js";
import { sessionSecret } from "./utils/auth.js";

/** HTTP entrypoint. The worker is `worker.ts` — same codebase, same Managers. */
const port = Number(process.env.PORT ?? 4000);
sessionSecret();
await connectDB();
createApp().listen(port, () => console.log(`Server listening on ${port}`));
