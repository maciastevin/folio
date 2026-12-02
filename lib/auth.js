import { verifyToken, createClerkClient } from "@clerk/backend";

const secretKey = process.env.CLERK_SECRET_KEY;
const clerk = createClerkClient({ secretKey });
const emailCache = new Map();

// Reads the signed-in user from the Authorization header. Throws if the token is missing or invalid.
export async function getUser(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new Error("missing token");

  const payload = await verifyToken(token, { secretKey });
  const id = payload.sub;

  let email = emailCache.get(id);
  if (email === undefined) {
    const u = await clerk.users.getUser(id);
    const primary = (u.emailAddresses || []).find((e) => e.id === u.primaryEmailAddressId);
    email = (primary?.emailAddress || "").toLowerCase();
    emailCache.set(id, email);
  }
  return { id, email };
}
