import {
  handleSubmitAttempt,
  SubmitAttemptRequestBody,
} from "../../src/handlers/submit-attempt-handler.js";

export async function POST(request: Request): Promise<Response> {
  let payload: SubmitAttemptRequestBody;
  try {
    payload = (await request.json()) as SubmitAttemptRequestBody;
  } catch {
    return Response.json({ accepted: false, reason: "INVALID_JSON_BODY" }, { status: 400 });
  }

  const result = await handleSubmitAttempt(payload);
  return Response.json(result.body, { status: result.status });
}
