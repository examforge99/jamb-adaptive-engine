import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../../src/db/db.js";
import {
  handleStartSession,
  type StartSessionRequestBody,
} from "../../src/handlers/start-session-handler.js";
import { ApiError, requireAuth } from "../_lib/auth.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
    return;
  }

  let auth;
  try {
    auth = await requireAuth(req.headers.authorization);
  } catch (err) {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.code, message: err.message });
      return;
    }
    res.status(401).json({ error: "UNAUTHORIZED" });
    return;
  }

  const rawBody = req.body as
    | (StartSessionRequestBody & { userId?: string; nowIso?: string })
    | undefined;

  if (!rawBody || typeof rawBody !== "object") {
    res.status(400).json({ error: "INVALID_JSON_BODY" });
    return;
  }

  // Strip any client-supplied userId or nowIso so they can never be spoofed
  const { userId: _ignoredUserId, nowIso: _ignoredNowIso, ...payload } = rawBody;

  const result = await handleStartSession(payload, auth.user.id, db);
  res.status(result.status).json(result.body);
}
