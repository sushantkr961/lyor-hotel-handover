/** pnpm db:seed — load the 3:45 pm starting records (same as the Reset button). */
import { config } from "dotenv";
config({ path: process.env.DOTENV_PATH ?? ".env.local" });

const { resetDemo } = await import("../src/lib/server/handover-service.ts");
const { closeDb } = await import("../src/lib/db/client.ts");
const state = await resetDemo();
console.log(`Seeded. Version ${state.version}. Client list: ${state.result.clientList.join(", ")}`);
await closeDb();
