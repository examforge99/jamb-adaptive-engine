import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleGetOverview } from "../src/handlers/overview-handler.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = (req.query.userId as string) ?? "";
  const examId = (req.query.examId as string) ?? "";
  const nowIso = (req.query.nowIso as string) ?? undefined;

  const result = await handleGetOverview({ userId, examId, nowIso });
  res.status(result.status).json(result.body);
}
