import { db, DbClient } from "../db/db.js";
import {
  createPracticeSession,
  getUserExamHorizon,
  loadCandidateQuestions,
  loadCurriculumTopics,
  loadUserTopicStates,
} from "../db/session-repository.js";
import {
  computeHorizonUrgency,
  computeProgressiveChallengeFactor,
  computeTargetSecondsPerQuestion,
} from "../engine/horizon-and-challenge.js";
import { selectSessionQuestions } from "../engine/two-stage-selector.js";
import { PracticeMode } from "../engine/types.js";

export const JAMB_SIMULATION_SECONDS = 7200;

export interface StartSessionRequestBody {
  examId: string;
  practiceMode: PracticeMode;
  durationSeconds?: number;
  totalQuestions?: number;
  maxQuestionsPerTopic?: number;
  selectedNodeIds?: string[];
}

export interface StartSessionResponse {
  status: number;
  body:
    | {
        sessionId: string;
        practiceMode: PracticeMode;
        durationSeconds: number;
        startedAt: string;
        expiresAt: string;
        questionCount: number;
        questions: Array<{
          id: string;
          nodeId: string;
          difficulty: string;
          targetSeconds: number;
          prompt?: unknown;
          optionsJson?: unknown;
        }>;
      }
    | { error: string };
}

function clampPositiveInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.min(Math.max(Math.floor(value), min), max);
}

function resolveModeParameters(mode: PracticeMode, body: StartSessionRequestBody): {
  durationSeconds: number;
  totalQuestions: number;
  maxQuestionsPerTopic: number;
} {
  if (mode === "JAMB_SIMULATION") {
    return {
      durationSeconds: JAMB_SIMULATION_SECONDS,
      totalQuestions: 180, // 60 ENG + 3 x 40 other subjects
      maxQuestionsPerTopic: 180,
    };
  }

  if (mode === "QUICK_FIRE") {
    return {
      durationSeconds: clampPositiveInt(body.durationSeconds, 900, 60, 3600),
      totalQuestions: clampPositiveInt(body.totalQuestions, 20, 4, 40),
      maxQuestionsPerTopic: clampPositiveInt(body.maxQuestionsPerTopic, 5, 1, 10),
    };
  }

  // CAMPAIGN mode: self-selected depth
  return {
    durationSeconds: clampPositiveInt(body.durationSeconds, 1800, 60, 7200),
    totalQuestions: clampPositiveInt(body.totalQuestions, 25, 1, 100),
    maxQuestionsPerTopic: clampPositiveInt(body.maxQuestionsPerTopic, 15, 1, 50),
  };
}

export async function handleStartSession(
  rawBody: StartSessionRequestBody,
  verifiedUserId: string,
  client: DbClient = db,
  now: Date = new Date() // For unit tests only — never from HTTP body
): Promise<StartSessionResponse> {
  if (!verifiedUserId) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  if (!rawBody?.examId || !rawBody?.practiceMode) {
    return { status: 400, body: { error: "MISSING_REQUIRED_FIELDS" } };
  }

  if (!["QUICK_FIRE", "JAMB_SIMULATION", "CAMPAIGN"].includes(rawBody.practiceMode)) {
    return { status: 400, body: { error: "INVALID_PRACTICE_MODE" } };
  }

  if (Number.isNaN(now.getTime())) {
    return { status: 400, body: { error: "INVALID_TIMESTAMP" } };
  }

  const modeParams = resolveModeParameters(rawBody.practiceMode, rawBody);

  try {
    const [targetExamDate, topics, statesByNodeId, candidates] = await Promise.all([
      getUserExamHorizon(client, verifiedUserId),
      loadCurriculumTopics(client, rawBody.examId),
      loadUserTopicStates(client, verifiedUserId),
      loadCandidateQuestions(client, verifiedUserId, rawBody.examId),
    ]);

    const urgencyU = computeHorizonUrgency(targetExamDate, now);
    const topicById = new Map(topics.map((t) => [t.nodeId, t]));

    const selected = selectSessionQuestions(
      topics,
      statesByNodeId,
      candidates,
      {
        mode: rawBody.practiceMode,
        totalQuestions: modeParams.totalQuestions,
        maxQuestionsPerTopic: modeParams.maxQuestionsPerTopic,
        selectedNodeIds: rawBody.selectedNodeIds,
      },
      urgencyU,
      now
    );

    const startedAt = now;
    const expiresAt = new Date(startedAt.getTime() + modeParams.durationSeconds * 1000);

    const sessionId = await createPracticeSession(client, {
      userId: verifiedUserId,
      examId: rawBody.examId,
      practiceMode: rawBody.practiceMode,
      durationSeconds: modeParams.durationSeconds,
      startedAt,
      expiresAt,
    });

    const questionsWithPace = selected.map((q) => {
      const topic = topicById.get(q.nodeId);
      const state = statesByNodeId.get(q.nodeId);
      const cf = topic
        ? computeProgressiveChallengeFactor(
            state?.masteryScore ?? 0,
            state?.uniqueAttempted ?? 0,
            topic.totalQuestions,
            urgencyU
          )
        : 0.25;
      const targetSeconds = topic
        ? computeTargetSecondsPerQuestion(topic.startSeconds, topic.examSeconds, cf)
        : 40;

      return {
        id: q.id,
        nodeId: q.nodeId,
        difficulty: q.difficulty,
        targetSeconds,
        prompt: q.prompt,
        optionsJson: q.optionsJson,
      };
    });

    return {
      status: 201,
      body: {
        sessionId,
        practiceMode: rawBody.practiceMode,
        durationSeconds: modeParams.durationSeconds,
        startedAt: startedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        questionCount: questionsWithPace.length,
        questions: questionsWithPace,
      },
    };
  } catch (err) {
    console.error("handleStartSession error:", err);
    return { status: 500, body: { error: "INTERNAL_ERROR" } };
  }
}
