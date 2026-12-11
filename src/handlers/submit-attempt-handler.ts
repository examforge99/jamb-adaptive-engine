import { db, DbClient } from "../db/db.js";
import { getActiveSessionForAttempt } from "../db/session-repository.js";
import { recordQuestionAttemptAndUpdateState } from "../db/attempt-repository.js";

export interface SubmitAttemptRequestBody {
  sessionId: string;
  userId: string;
  questionId: string;
  selectedOption: string;
  timeTakenSeconds: number;
  nowIso?: string;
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
  client: DbClient = db
): Promise<SubmitAttemptResponse> {
  if (
    !rawBody?.sessionId ||
    !rawBody?.userId ||
    !rawBody?.questionId ||
    typeof rawBody?.selectedOption !== "string" ||
    typeof rawBody?.timeTakenSeconds !== "number"
  ) {
    return {
      status: 400,
      body: { accepted: false, reason: "INVALID_ATTEMPT_PAYLOAD" },
    };
  }

  const now = rawBody.nowIso ? new Date(rawBody.nowIso) : new Date();
  if (Number.isNaN(now.getTime())) {
    return {
      status: 400,
      body: { accepted: false, reason: "INVALID_TIMESTAMP" },
    };
  }

  const sessionCheck = await getActiveSessionForAttempt(
    client,
    rawBody.sessionId,
    rawBody.userId,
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
      userId: rawBody.userId,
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
    return {
      status: 500,
      body: { accepted: false, reason: message },
    };
  }
}
