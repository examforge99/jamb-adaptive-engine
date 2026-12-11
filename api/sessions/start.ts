import { handleStartSession, StartSessionRequestBody } from "../../src/handlers/start-session-handler.js";

export async function POST(request: Request): Promise<Response> {
  let payload: StartSessionRequestBody;
  try {
    payload = (await request.json()) as StartSessionRequestBody;
  } catch {
    return Response.json({ error: "INVALID_JSON_BODY" }, { status: 400 });
  }

  const result = await handleStartSession(payload);
  return Response.json(result.body, { status: result.status });
}
