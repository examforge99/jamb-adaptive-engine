import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../../src/db/db.js";
import {
  handleSubmitAttempt,
  type SubmitAttemptRequestBody,
} from "../../src/handlers/submit-attempt-handler.js";
import { ApiError, requireAuth } from "../_lib/auth.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ accepted: false, reason: "METHOD_NOT_ALLOWED" });
    return;
  }

  let auth;
  try {
    auth = await requireAuth(req.headers.authorization);
  } catch (err) {
    if (err instanceof ApiError) {
      res.status(err.status).json({ accepted: false, reason: err.code });
      return;
    }
    res.status(401).json({ accepted: false, reason: "UNAUTHORIZED" });
    return;
  }

  const rawBody = req.body as
    | (SubmitAttemptRequestBody & { userId?: string; nowIso?: string })
    | undefined;

  if (!rawBody || typeof rawBody !== "object") {
    res.status(400).json({ accepted: false, reason: "INVALID_JSON_BODY" });
    return;
  }

  // Strip any client-supplied userId or nowIso so they can never be spoofed
  const { userId: _ignoredUserId, nowIso: _ignoredNowIso, ...payload } = rawBody;

  const result = await handleSubmitAttempt(payload, auth.user.id, db);
  res.status(result.status).json(result.body);
}
