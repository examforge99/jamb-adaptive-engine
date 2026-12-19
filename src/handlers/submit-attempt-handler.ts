import { db, DbClient } from "../db/db.js";
import { getActiveSessionForAttempt } from "../db/session-repository.js";
import { recordQuestionAttemptAndUpdateState } from "../db/attempt-repository.js";

export interface SubmitAttemptRequestBody {
  sessionId: string;
  questionId: string;
  selectedOption: string;
  timeTakenSeconds: number;
}

export interface SubmitAttemptResponse {
  status: number;
  body:
    | {
        accepted: true;
        isCorrect: boolean;
        clampedSeconds: number;
        topicState: {
          uniqueAttempted: number;
          coverage: number;
          masteryScore: number;
          avgSeconds: number;
          fluencyState: string;
        };
      }
    | {
        accepted: false;
        reason: string;
      };
}

export async function handleSubmitAttempt(
  rawBody: SubmitAttemptRequestBody,
  verifiedUserId: string,
  client: DbClient = db,
  now: Date = new Date() // For unit tests only — never from HTTP body
): Promise<SubmitAttemptResponse> {
  if (!verifiedUserId) {
    return {
      status: 401,
      body: { accepted: false, reason: "UNAUTHORIZED" },
    };
  }

  if (
    !rawBody?.sessionId ||
    !rawBody?.questionId ||
    typeof rawBody?.selectedOption !== "string" ||
    !rawBody.selectedOption.trim() ||
    typeof rawBody?.timeTakenSeconds !== "number" ||
    !Number.isFinite(rawBody.timeTakenSeconds)
  ) {
    return {
      status: 400,
      body: { accepted: false, reason: "INVALID_ATTEMPT_PAYLOAD" },
    };
  }

  if (Number.isNaN(now.getTime())) {
    return {
      status: 400,
      body: { accepted: false, reason: "INVALID_TIMESTAMP" },
    };
  }

  const sessionCheck = await getActiveSessionForAttempt(
    client,
    rawBody.sessionId,
    verifiedUserId,
    now
  );

  if (!sessionCheck.ok) {
    const httpStatus = sessionCheck.reason === "SESSION_NOT_FOUND" ? 404 : 409;
    return {
      status: httpStatus,
      body: { accepted: false, reason: sessionCheck.reason },
    };
  }

  try {
    const persisted = await recordQuestionAttemptAndUpdateState(client, {
      userId: verifiedUserId,
      sessionId: sessionCheck.session.id,
      practiceMode: sessionCheck.session.practice_mode,
      questionId: rawBody.questionId,
      selectedOption: rawBody.selectedOption,
      timeTakenSeconds: rawBody.timeTakenSeconds,
      attemptedAt: now,
    });

    return {
      status: 200,
      body: {
        accepted: true,
        isCorrect: persisted.isCorrect,
        clampedSeconds: persisted.clampedSeconds,
        topicState: {
          uniqueAttempted: persisted.uniqueAttempted,
          coverage: persisted.coverage,
          masteryScore: persisted.masteryScore,
          avgSeconds: persisted.avgSeconds,
          fluencyState: persisted.fluencyState,
        },
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "INTERNAL_ERROR";
    if (message === "QUESTION_NOT_FOUND") {
      return {
        status: 404,
        body: { accepted: false, reason: "QUESTION_NOT_FOUND" },
      };
    }
    console.error("handleSubmitAttempt error:", err);
    return {
      status: 500,
      body: { accepted: false, reason: "INTERNAL_ERROR" },
    };
  }
}
