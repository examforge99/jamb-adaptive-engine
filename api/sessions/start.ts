import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  handleStartSession,
  StartSessionRequestBody,
} from "../../src/handlers/start-session-handler.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  let payload: StartSessionRequestBody;
  try {
    payload = req.body as StartSessionRequestBody;
  } catch {
    res.status(400).json({ error: "INVALID_JSON_BODY" });
    return;
  }

  const result = await handleStartSession(payload);
  res.status(result.status).json(result.body);
}
