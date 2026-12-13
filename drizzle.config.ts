import { defineConfig } from "drizzle-kit";

// Tables are created automatically when the server starts (server/db.ts).
// This config is only needed for drizzle-kit tooling such as `npm run db:push`.
export default defineConfig({
  out: "./migrations",
  schema: "./shared/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
