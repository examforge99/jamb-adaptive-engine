import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../src/db/db.js";
import { handleGetOverview } from "../src/handlers/overview-handler.js";
import { ApiError, requireAuth } from "./_lib/auth.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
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

  const rawExamId = req.query.examId;
  const examId = Array.isArray(rawExamId) ? rawExamId[0] : rawExamId;

  if (!examId || typeof examId !== "string") {
    res.status(400).json({ error: "MISSING_EXAM_ID" });
    return;
  }

  // Ignore any client-supplied userId or nowIso query params
  const result = await handleGetOverview({ examId }, auth.user.id, db);
  res.status(result.status).json(result.body);
}
