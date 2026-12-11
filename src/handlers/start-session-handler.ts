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
  userId: string;
  examId: string;
  practiceMode: PracticeMode;
  durationSeconds?: number;
  totalQuestions?: number;
  maxQuestionsPerTopic?: number;
  selectedNodeIds?: string[];
  nowIso?: string;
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
      durationSeconds:
        body.durationSeconds && body.durationSeconds > 0 ? body.durationSeconds : 900,
      totalQuestions:
        body.totalQuestions && body.totalQuestions > 0 ? body.totalQuestions : 20, // 4 x 5
      maxQuestionsPerTopic:
        body.maxQuestionsPerTopic && body.maxQuestionsPerTopic > 0
          ? body.maxQuestionsPerTopic
          : 5,
    };
  }

  // CAMPAIGN mode: self-selected depth
  return {
    durationSeconds:
      body.durationSeconds && body.durationSeconds > 0 ? body.durationSeconds : 1800,
    totalQuestions:
      body.totalQuestions && body.totalQuestions > 0 ? body.totalQuestions : 25,
    maxQuestionsPerTopic:
      body.maxQuestionsPerTopic && body.maxQuestionsPerTopic > 0
        ? body.maxQuestionsPerTopic
        : 15,
  };
}

export async function handleStartSession(
  rawBody: StartSessionRequestBody,
  client: DbClient = db
): Promise<StartSessionResponse> {
  if (!rawBody?.userId || !rawBody?.examId || !rawBody?.practiceMode) {
    return { status: 400, body: { error: "MISSING_REQUIRED_FIELDS" } };
  }

  if (!["QUICK_FIRE", "JAMB_SIMULATION", "CAMPAIGN"].includes(rawBody.practiceMode)) {
    return { status: 400, body: { error: "INVALID_PRACTICE_MODE" } };
  }

  const now = rawBody.nowIso ? new Date(rawBody.nowIso) : new Date();
  if (Number.isNaN(now.getTime())) {
    return { status: 400, body: { error: "INVALID_TIMESTAMP" } };
  }

  const modeParams = resolveModeParameters(rawBody.practiceMode, rawBody);
  const [targetExamDate, topics, statesByNodeId, candidates] = await Promise.all([
    getUserExamHorizon(client, rawBody.userId),
    loadCurriculumTopics(client, rawBody.examId),
    loadUserTopicStates(client, rawBody.userId),
    loadCandidateQuestions(client, rawBody.userId, rawBody.examId),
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
    userId: rawBody.userId,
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
}
