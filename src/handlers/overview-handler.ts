import { db, DbClient } from "../db/db.js";
import {
  getUserExamHorizon,
  loadCurriculumTopics,
  loadUserTopicStates,
} from "../db/session-repository.js";
import {
  computeDailyWidthPace,
  computeDifficultyMix,
  computeHorizonUrgency,
  computeProgressiveChallengeFactor,
  computeTargetSecondsPerQuestion,
  FULL_BANK_COVERAGE_TARGET,
} from "../engine/horizon-and-challenge.js";
import { rankTopicsDeterministically } from "../engine/topic-ranker.js";

export interface OverviewQueryParams {
  examId: string;
}

export interface TopicOverviewItem {
  nodeId: string;
  subjectCode: string;
  code: string;
  title: string;
  priorityScore: number;
  coverage: number;
  coverageTarget: number;
  masteryScore: number;
  effectiveMastery: number;
  decay: number;
  advanceThreshold: number;
  readyToAdvanceWidth: boolean;
  avgSeconds: number;
  targetSeconds: number;
  fluencyState: string;
  difficultyMix: {
    EASY: number;
    MEDIUM: number;
    HARD: number;
  };
}

export interface OverviewResponse {
  status: number;
  body:
    | {
        userId: string;
        examId: string;
        daysUntilExam: number | null;
        horizonUrgency: number;
        dailyWidthPaceQuestions: number | null;
        topics: TopicOverviewItem[];
      }
    | { error: string };
}

export async function handleGetOverview(
  params: OverviewQueryParams,
  verifiedUserId: string,
  client: DbClient = db,
  now: Date = new Date() // For unit tests only — never from query string
): Promise<OverviewResponse> {
  if (!verifiedUserId) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  if (!params?.examId) {
    return { status: 400, body: { error: "MISSING_EXAM_ID" } };
  }

  if (Number.isNaN(now.getTime())) {
    return { status: 400, body: { error: "INVALID_TIMESTAMP" } };
  }

  try {
    const [targetExamDate, topics, statesByNodeId] = await Promise.all([
      getUserExamHorizon(client, verifiedUserId),
      loadCurriculumTopics(client, params.examId),
      loadUserTopicStates(client, verifiedUserId),
    ]);

    const urgencyU = computeHorizonUrgency(targetExamDate, now);
    const ranked = rankTopicsDeterministically(topics, statesByNodeId, urgencyU, now);

    let remainingWidthQuestions = 0;
    const topicItems: TopicOverviewItem[] = ranked.map((entry) => {
      const state = statesByNodeId.get(entry.topic.nodeId);
      const targetBankCount = Math.ceil(entry.topic.totalQuestions * FULL_BANK_COVERAGE_TARGET);
      const remainingForTopic = Math.max(0, targetBankCount - (state?.uniqueAttempted ?? 0));
      if (!entry.readyToAdvanceWidth) {
        remainingWidthQuestions += remainingForTopic;
      }

      const cf = computeProgressiveChallengeFactor(
        state?.masteryScore ?? 0,
        state?.uniqueAttempted ?? 0,
        entry.topic.totalQuestions,
        urgencyU
      );
      const targetSeconds = computeTargetSecondsPerQuestion(
        entry.topic.startSeconds,
        entry.topic.examSeconds,
        cf
      );
      const difficultyMix = computeDifficultyMix(cf);

      return {
        nodeId: entry.topic.nodeId,
        subjectCode: entry.topic.subjectCode,
        code: entry.topic.code,
        title: entry.topic.title,
        priorityScore: entry.score,
        coverage: entry.coverage,
        coverageTarget: FULL_BANK_COVERAGE_TARGET,
        masteryScore: state?.masteryScore ?? 0,
        effectiveMastery: entry.effectiveMastery,
        decay: entry.decay,
        advanceThreshold: entry.advanceThreshold,
        readyToAdvanceWidth: entry.readyToAdvanceWidth,
        avgSeconds: state?.avgSeconds ?? entry.topic.startSeconds,
        targetSeconds,
        fluencyState: state?.fluencyState ?? "DEVELOPING",
        difficultyMix,
      };
    });

    const daysUntilExam =
      targetExamDate === null
        ? null
        : Math.max(0, Math.ceil((targetExamDate.getTime() - now.getTime()) / 86_400_000));

    const dailyWidthPaceQuestions = computeDailyWidthPace(
      remainingWidthQuestions,
      targetExamDate,
      now
    );

    return {
      status: 200,
      body: {
        userId: verifiedUserId,
        examId: params.examId,
        daysUntilExam,
        horizonUrgency: urgencyU,
        dailyWidthPaceQuestions,
        topics: topicItems,
      },
    };
  } catch (err) {
    console.error("handleGetOverview error:", err);
    return { status: 500, body: { error: "INTERNAL_ERROR" } };
  }
}
