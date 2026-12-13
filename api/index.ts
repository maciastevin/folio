/**
 * Vercel Serverless Function entry point.
 * Wraps the Express app so Vercel can invoke it as a serverless handler.
 */
import "dotenv/config";
import express, { Response, NextFunction } from "express";
import type { Request } from "express";
import { registerRoutes } from "../server/routes";

const app = express();

app.use(
  express.json({
    limit: "5mb",
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: false }));

// Async bootstrap — Vercel will await the module top-level
let ready = false;
let readyPromise: Promise<void>;

async function bootstrap() {
  const http = await import("node:http");
  const server = http.createServer(app);
  await registerRoutes(server, app);

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";
    if (res.headersSent) return next(err);
    return res.status(status).json({ message });
  });

  ready = true;
}

readyPromise = bootstrap();

export default async function handler(req: Request, res: Response) {
  if (!ready) await readyPromise;
  app(req, res);
}
