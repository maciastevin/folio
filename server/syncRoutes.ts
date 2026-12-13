/**
 * Folio Sync Routes
 * OAuth flows + sync trigger endpoints
 */
import type { Express } from "express";
import { storage } from "./storage";
import { syncProvider, pushNotesToProvider, pullNotesFromProvider } from "./syncService";
import type { SyncProvider } from "@shared/schema";

function getRedirectBase(req: any): string {
  const proto = req.headers["x-forwarded-proto"] || req.protocol;
  const host = req.headers["x-forwarded-host"] || req.get("host");
  return `${proto}://${host}`;
}

export function registerSyncRoutes(app: Express) {

  // ── Status ─────────────────────────────────────────────────────────────
  app.get("/api/sync/status", async (_req, res) => {
    const tokens = await storage.getAllSyncTokens();
    const providers = ["google", "onedrive"].map((p) => {
      const token = tokens.find((t) => t.provider === p);
      return {
        provider: p,
        connected: !!token,
        email: token?.email ?? null,
        lastSyncAt: token?.lastSyncAt ?? null,
      };
    });
    res.json({ providers });
  });

  // ── Google OAuth ────────────────────────────────────────────────────────
  app.get("/api/sync/connect/google", (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return res.status(503).json({ error: "Google OAuth not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your environment." });
    }
    const redirectUri = `${getRedirectBase(req)}/api/sync/callback/google`;
    const scope = "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email";
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", scope);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    res.redirect(url.toString());
  });

  app.get("/api/sync/callback/google", async (req, res) => {
    const { code, error } = req.query;
    if (error || !code) {
      return res.redirect("/#/sync?error=google_denied");
    }
    try {
      const clientId = process.env.GOOGLE_CLIENT_ID!;
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;
      const redirectUri = `${getRedirectBase(req)}/api/sync/callback/google`;

      // Exchange code for tokens
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: code as string,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      const tokenData = await tokenRes.json() as any;
      if (!tokenData.access_token) throw new Error(JSON.stringify(tokenData));

      // Get user email
      const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const userData = await userRes.json() as any;

      await storage.upsertSyncToken({
        provider: "google",
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? null,
        expiresAt: tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null,
        email: userData.email ?? null,
        folderId: null,
        lastSyncAt: null,
      });

      res.redirect("/#/sync?connected=google");
    } catch (err: any) {
      console.error("Google OAuth callback error:", err);
      res.redirect(`/#/sync?error=google_failed`);
    }
  });

  // ── Microsoft OneDrive OAuth ────────────────────────────────────────────
  app.get("/api/sync/connect/onedrive", (req, res) => {
    const clientId = process.env.MICROSOFT_CLIENT_ID;
    if (!clientId) {
      return res.status(503).json({ error: "Microsoft OAuth not configured. Add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET to your environment." });
    }
    const redirectUri = `${getRedirectBase(req)}/api/sync/callback/onedrive`;
    const scope = "Files.ReadWrite offline_access User.Read";
    const url = new URL("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", scope);
    url.searchParams.set("response_mode", "query");
    res.redirect(url.toString());
  });

  app.get("/api/sync/callback/onedrive", async (req, res) => {
    const { code, error } = req.query;
    if (error || !code) {
      return res.redirect("/#/sync?error=onedrive_denied");
    }
    try {
      const clientId = process.env.MICROSOFT_CLIENT_ID!;
      const clientSecret = process.env.MICROSOFT_CLIENT_SECRET!;
      const redirectUri = `${getRedirectBase(req)}/api/sync/callback/onedrive`;

      const tokenRes = await fetch("https://login.microsoftonline.com/common/oauth2/v2.0/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: code as string,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          scope: "Files.ReadWrite offline_access User.Read",
        }),
      });
      const tokenData = await tokenRes.json() as any;
      if (!tokenData.access_token) throw new Error(JSON.stringify(tokenData));

      // Get user info
      const userRes = await fetch("https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const userData = await userRes.json() as any;

      await storage.upsertSyncToken({
        provider: "onedrive",
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? null,
        expiresAt: tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null,
        email: userData.mail || userData.userPrincipalName || null,
        folderId: null,
        lastSyncAt: null,
      });

      res.redirect("/#/sync?connected=onedrive");
    } catch (err: any) {
      console.error("OneDrive OAuth callback error:", err);
      res.redirect(`/#/sync?error=onedrive_failed`);
    }
  });

  // ── Sync triggers ────────────────────────────────────────────────────────
  app.post("/api/sync/push/:provider", async (req, res) => {
    const provider = req.params.provider as SyncProvider;
    if (!["google", "onedrive"].includes(provider)) return res.status(400).json({ error: "Invalid provider" });
    try {
      const result = await pushNotesToProvider(provider);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/sync/pull/:provider", async (req, res) => {
    const provider = req.params.provider as SyncProvider;
    if (!["google", "onedrive"].includes(provider)) return res.status(400).json({ error: "Invalid provider" });
    try {
      const result = await pullNotesFromProvider(provider);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/sync/sync/:provider", async (req, res) => {
    const provider = req.params.provider as SyncProvider;
    if (!["google", "onedrive"].includes(provider)) return res.status(400).json({ error: "Invalid provider" });
    try {
      const result = await syncProvider(provider);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/sync/disconnect/:provider", async (req, res) => {
    const provider = req.params.provider;
    await storage.deleteSyncToken(provider);
    // Clear cloud IDs from notes for this provider
    const notes = await storage.getAllNotes();
    for (const note of notes) {
      if (provider === "google" && note.googleFileId) {
        await storage.updateNote(note.id, { googleFileId: null, syncStatus: "local" });
      } else if (provider === "onedrive" && note.onedriveFileId) {
        await storage.updateNote(note.id, { onedriveFileId: null, syncStatus: "local" });
      }
    }
    res.json({ ok: true });
  });
}
