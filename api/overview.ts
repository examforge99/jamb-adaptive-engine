import { handleGetOverview } from "../../src/handlers/overview-handler.js";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId") ?? "";
  const examId = url.searchParams.get("examId") ?? "";
  const nowIso = url.searchParams.get("nowIso") ?? undefined;

  const result = await handleGetOverview({ userId, examId, nowIso });
  return Response.json(result.body, { status: result.status });
}
