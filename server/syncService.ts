/**
 * Folio Sync Service
 * Handles Google Drive and OneDrive two-way sync
 */
import { storage } from "./storage";
import type { Note, SyncToken } from "@shared/schema";

const FOLDER_NAME = "Folio Notes";

// ── Token refresh helpers ──────────────────────────────────────────────────

async function refreshGoogleToken(token: SyncToken): Promise<string> {
  if (!token.refreshToken) throw new Error("No refresh token");
  const clientId = process.env.GOOGLE_CLIENT_ID!;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: token.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json() as any;
  if (!data.access_token) throw new Error(`Google token refresh failed: ${JSON.stringify(data)}`);

  const expiresAt = new Date(Date.now() + data.expires_in * 1000);
  await storage.upsertSyncToken({
    ...token,
    accessToken: data.access_token,
    expiresAt,
  });
  return data.access_token;
}

async function refreshOneDriveToken(token: SyncToken): Promise<string> {
  if (!token.refreshToken) throw new Error("No refresh token");
  const clientId = process.env.MICROSOFT_CLIENT_ID!;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET!;

  const res = await fetch("https://login.microsoftonline.com/common/oauth2/v2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: token.refreshToken,
      grant_type: "refresh_token",
      scope: "Files.ReadWrite offline_access User.Read",
    }),
  });
  const data = await res.json() as any;
  if (!data.access_token) throw new Error(`OneDrive token refresh failed: ${JSON.stringify(data)}`);

  const expiresAt = new Date(Date.now() + data.expires_in * 1000);
  await storage.upsertSyncToken({
    ...token,
    accessToken: data.access_token,
    expiresAt,
  });
  return data.access_token;
}

async function getValidToken(provider: "google" | "onedrive"): Promise<string> {
  const token = await storage.getSyncToken(provider);
  if (!token) throw new Error(`${provider} not connected`);

  // Refresh if expired or within 5 min of expiry
  if (token.expiresAt && new Date(token.expiresAt).getTime() < Date.now() + 5 * 60 * 1000) {
    if (provider === "google") return refreshGoogleToken(token);
    return refreshOneDriveToken(token);
  }
  return token.accessToken;
}

// ── Note → file content ────────────────────────────────────────────────────

function noteToMarkdown(note: Note): string {
  const date = note.updatedAt ? new Date(note.updatedAt).toISOString() : new Date().toISOString();
  const plain = note.plainText || htmlToPlainText(note.content);
  return `# ${note.title}\n\n> Last updated: ${date}\n\n${plain}`;
}

function noteToJson(note: Note): string {
  return JSON.stringify({
    id: note.id,
    title: note.title,
    content: note.content,
    plainText: note.plainText,
    inkStrokes: note.inkStrokes,
    isPinned: note.isPinned,
    notebookId: note.notebookId,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    _folioVersion: 1,
  }, null, 2);
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<h[1-3][^>]*>(.*?)<\/h[1-3]>/gi, "\n$1\n")
    .replace(/<p[^>]*>(.*?)<\/p>/gi, "$1\n")
    .replace(/<li[^>]*>(.*?)<\/li>/gi, "• $1\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeFileName(title: string): string {
  return (title || "Untitled").replace(/[^a-zA-Z0-9 _\-]/g, "_").slice(0, 80).trim() || "Untitled";
}

// ── Google Drive ───────────────────────────────────────────────────────────

async function googleGetOrCreateFolder(accessToken: string): Promise<string> {
  const token = await storage.getSyncToken("google");

  // Use cached folder ID
  if (token?.folderId) {
    // Verify it still exists
    const check = await fetch(
      `https://www.googleapis.com/drive/v3/files/${token.folderId}?fields=id,trashed`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (check.ok) {
      const data = await check.json() as any;
      if (!data.trashed) return token.folderId;
    }
  }

  // Search for existing Folio folder
  const search = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false&fields=files(id,name)`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const searchData = await search.json() as any;
  if (searchData.files?.length > 0) {
    const folderId = searchData.files[0].id;
    if (token) await storage.upsertSyncToken({ ...token, folderId });
    return folderId;
  }

  // Create folder
  const create = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
  });
  const folder = await create.json() as any;
  if (token) await storage.upsertSyncToken({ ...token, folderId: folder.id });
  return folder.id;
}

async function googleUpsertFile(
  accessToken: string,
  folderId: string,
  fileName: string,
  content: string,
  mimeType: string,
  existingFileId?: string | null
): Promise<string> {
  const metadata = { name: fileName, parents: existingFileId ? undefined : [folderId] };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("file", new Blob([content], { type: mimeType }));

  if (existingFileId) {
    // Update existing file
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart&fields=id`,
      { method: "PATCH", headers: { Authorization: `Bearer ${accessToken}` }, body: form }
    );
    const data = await res.json() as any;
    return data.id || existingFileId;
  }

  // Create new file
  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
    { method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, body: form }
  );
  const data = await res.json() as any;
  return data.id;
}

async function googleListFolioFiles(accessToken: string, folderId: string) {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q='${folderId}' in parents and trashed=false&fields=files(id,name,modifiedTime)&pageSize=1000`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = await res.json() as any;
  return (data.files || []) as { id: string; name: string; modifiedTime: string }[];
}

async function googleReadFile(accessToken: string, fileId: string): Promise<string> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return res.text();
}

// ── OneDrive ───────────────────────────────────────────────────────────────

async function onedriveGetOrCreateFolder(accessToken: string): Promise<string> {
  const token = await storage.getSyncToken("onedrive");

  if (token?.folderId) {
    const check = await fetch(
      `https://graph.microsoft.com/v1.0/me/drive/items/${token.folderId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (check.ok) return token.folderId;
  }

  // Create or get folder in root
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/me/drive/root:/${FOLDER_NAME}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (res.ok) {
    const data = await res.json() as any;
    if (token) await storage.upsertSyncToken({ ...token, folderId: data.id });
    return data.id;
  }

  // Create it
  const create = await fetch("https://graph.microsoft.com/v1.0/me/drive/root/children", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: FOLDER_NAME,
      folder: {},
      "@microsoft.graph.conflictBehavior": "rename",
    }),
  });
  const folder = await create.json() as any;
  if (token) await storage.upsertSyncToken({ ...token, folderId: folder.id });
  return folder.id;
}

async function onedriveUpsertFile(
  accessToken: string,
  folderId: string,
  fileName: string,
  content: string,
  existingFileId?: string | null
): Promise<string> {
  // OneDrive uses PUT for simple upload, supports conflict replace
  const url = existingFileId
    ? `https://graph.microsoft.com/v1.0/me/drive/items/${existingFileId}/content`
    : `https://graph.microsoft.com/v1.0/me/drive/items/${folderId}:/${encodeURIComponent(fileName)}:/content`;

  const res = await fetch(url, {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "text/plain" },
    body: content,
  });
  const data = await res.json() as any;
  return data.id;
}

async function onedriveListFolioFiles(accessToken: string, folderId: string) {
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/me/drive/items/${folderId}/children?$select=id,name,lastModifiedDateTime&$top=1000`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = await res.json() as any;
  return (data.value || []) as { id: string; name: string; lastModifiedDateTime: string }[];
}

async function onedriveReadFile(accessToken: string, fileId: string): Promise<string> {
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/me/drive/items/${fileId}/content`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return res.text();
}

// ── Main sync operations ───────────────────────────────────────────────────

export async function pushNotesToProvider(provider: "google" | "onedrive"): Promise<{ pushed: number; errors: string[] }> {
  const accessToken = await getValidToken(provider);
  const notes = await storage.getAllNotes();
  const errors: string[] = [];
  let pushed = 0;

  const folderId = provider === "google"
    ? await googleGetOrCreateFolder(accessToken)
    : await onedriveGetOrCreateFolder(accessToken);

  for (const note of notes) {
    try {
      const safeName = safeFileName(note.title);
      const mdContent = noteToMarkdown(note);
      const jsonContent = noteToJson(note);

      let mdFileId: string | null = null;
      let jsonFileId: string | null = null;

      if (provider === "google") {
        mdFileId = await googleUpsertFile(accessToken, folderId, `${safeName}.md`, mdContent, "text/markdown", note.googleFileId);
        jsonFileId = await googleUpsertFile(accessToken, folderId, `${safeName}.json`, jsonContent, "application/json", null);
      } else {
        mdFileId = await onedriveUpsertFile(accessToken, folderId, `${safeName}.md`, mdContent, note.onedriveFileId);
        jsonFileId = await onedriveUpsertFile(accessToken, folderId, `${safeName}.json`, jsonContent, null);
      }

      await storage.updateNote(note.id, {
        ...(provider === "google" ? { googleFileId: mdFileId } : { onedriveFileId: mdFileId }),
        syncStatus: "synced",
        syncedAt: new Date(),
      });

      pushed++;
    } catch (err: any) {
      errors.push(`Note "${note.title}": ${err.message}`);
      await storage.updateNote(note.id, { syncStatus: "error" });
    }
  }

  // Update last sync time
  const token = await storage.getSyncToken(provider);
  if (token) await storage.upsertSyncToken({ ...token, lastSyncAt: new Date() });

  return { pushed, errors };
}

export async function pullNotesFromProvider(provider: "google" | "onedrive"): Promise<{ imported: number; updated: number; errors: string[] }> {
  const accessToken = await getValidToken(provider);
  const errors: string[] = [];
  let imported = 0;
  let updated = 0;

  const folderId = provider === "google"
    ? await googleGetOrCreateFolder(accessToken)
    : await onedriveGetOrCreateFolder(accessToken);

  const cloudFiles = provider === "google"
    ? await googleListFolioFiles(accessToken, folderId)
    : await onedriveListFolioFiles(accessToken, folderId);

  // Only process .json files (full fidelity)
  const jsonFiles = cloudFiles.filter((f) => f.name.endsWith(".json"));

  for (const file of jsonFiles) {
    try {
      const rawContent = provider === "google"
        ? await googleReadFile(accessToken, file.id)
        : await onedriveReadFile(accessToken, file.id);

      const cloudNote = JSON.parse(rawContent) as any;
      if (cloudNote._folioVersion !== 1) continue;

      const cloudUpdatedAt = cloudNote.updatedAt ? new Date(cloudNote.updatedAt).getTime() : 0;

      // Find existing local note by cloud file ID or title match
      const allLocal = await storage.getAllNotes();
      const localMatch = allLocal.find((n) =>
        (provider === "google" && n.googleFileId === file.id) ||
        (provider === "onedrive" && n.onedriveFileId === file.id) ||
        n.title === cloudNote.title
      );

      if (localMatch) {
        const localUpdatedAt = localMatch.updatedAt ? new Date(localMatch.updatedAt).getTime() : 0;
        // Conflict resolution: cloud wins if newer
        if (cloudUpdatedAt > localUpdatedAt) {
          await storage.updateNote(localMatch.id, {
            title: cloudNote.title,
            content: cloudNote.content,
            plainText: cloudNote.plainText,
            inkStrokes: cloudNote.inkStrokes || "[]",
            syncStatus: "synced",
            syncedAt: new Date(),
            ...(provider === "google" ? { googleFileId: file.id } : { onedriveFileId: file.id }),
          });
          updated++;
        }
      } else {
        // Import as new note
        await storage.createNote({
          title: cloudNote.title || "Untitled",
          content: cloudNote.content || "",
          plainText: cloudNote.plainText || "",
          inkStrokes: cloudNote.inkStrokes || "[]",
          isPinned: cloudNote.isPinned || false,
          notebookId: null,
          syncStatus: "synced",
          syncedAt: new Date(),
          ...(provider === "google" ? { googleFileId: file.id } : { onedriveFileId: file.id }),
        });
        imported++;
      }
    } catch (err: any) {
      errors.push(`File "${file.name}": ${err.message}`);
    }
  }

  const token = await storage.getSyncToken(provider);
  if (token) await storage.upsertSyncToken({ ...token, lastSyncAt: new Date() });

  return { imported, updated, errors };
}

export async function syncProvider(provider: "google" | "onedrive") {
  const pull = await pullNotesFromProvider(provider);
  const push = await pushNotesToProvider(provider);
  return { pull, push };
}
