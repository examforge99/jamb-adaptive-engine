import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  handleSubmitAttempt,
  SubmitAttemptRequestBody,
} from "../../src/handlers/submit-attempt-handler.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  let payload: SubmitAttemptRequestBody;
  try {
    payload = req.body as SubmitAttemptRequestBody;
  } catch {
    res.status(400).json({ accepted: false, reason: "INVALID_JSON_BODY" });
    return;
  }

  const result = await handleSubmitAttempt(payload);
  res.status(result.status).json(result.body);
}
