import type { DbClient } from "./db.js";
import type { PracticeMode } from "../engine/types.js";
import {
  clampResponseSeconds,
  computeCoverageRatio,
  computeHorizonUrgency,
  computeProgressiveChallengeFactor,
  computeTargetSecondsPerQuestion,
} from "../engine/horizon-and-challenge.js";
import {
  classifyFluencyState,
  updateAvgSecondsEma,
  updateMasteryEma,
} from "../engine/mastery-and-fluency.js";

export interface PersistAttemptParams {
  userId: string;
  sessionId: string;
  practiceMode: PracticeMode;
  questionId: string;
  selectedOption: string;
  timeTakenSeconds: number;
  attemptedAt: Date;
}

export interface PersistAttemptResult {
  isCorrect: boolean;
  clampedSeconds: number;
  uniqueAttempted: number;
  coverage: number;
  masteryScore: number;
  avgSeconds: number;
  fluencyState: string;
}

export async function recordQuestionAttemptAndUpdateState(
  client: DbClient,
  params: PersistAttemptParams
): Promise<PersistAttemptResult> {
  const qRes = await client.query<{
    id: string;
    node_id: string;
    correct_option: string;
    start_seconds: number;
    exam_seconds: number;
    total_questions: string;
    target_exam_date: string | null;
  }>(
    `
    SELECT
      q.id,
      q.node_id,
      q.correct_option,
      n.start_seconds,
      n.exam_seconds,
      (
        SELECT COUNT(*)
        FROM jamb_engine.questions q2
        WHERE q2.node_id = n.id AND q2.is_active = TRUE
      ) AS total_questions,
      u.target_exam_date
    FROM jamb_engine.questions q
    JOIN jamb_engine.curriculum_nodes n ON n.id = q.node_id
    JOIN jamb_engine.users u ON u.id = $2
    WHERE q.id = $1
    `,
    [params.questionId, params.userId]
  );

  const qRow = qRes.rows[0];
  if (!qRow) {
    throw new Error("QUESTION_NOT_FOUND");
  }

  const isCorrect = params.selectedOption === qRow.correct_option;
  const clampedSeconds = clampResponseSeconds(params.timeTakenSeconds);

  // Append-only telemetry row in jamb_engine.question_attempts
  await client.query(
    `
    INSERT INTO jamb_engine.question_attempts
      (
        user_id,
        session_id,
        question_id,
        node_id,
        practice_mode,
        selected_option,
        is_correct,
        time_taken_seconds,
        attempted_at
      )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `,
    [
      params.userId,
      params.sessionId,
      qRow.id,
      qRow.node_id,
      params.practiceMode,
      params.selectedOption,
      isCorrect,
      clampedSeconds,
      params.attemptedAt.toISOString(),
    ]
  );

  const uniqueRes = await client.query<{ unique_q: string }>(
    `
    SELECT COUNT(DISTINCT question_id) AS unique_q
    FROM jamb_engine.question_attempts
    WHERE user_id = $1 AND node_id = $2
    `,
    [params.userId, qRow.node_id]
  );
  const uniqueAttempted = Number(uniqueRes.rows[0]?.unique_q ?? 1);
  const totalQuestions = Number(qRow.total_questions);

  const prevRes = await client.query<{
    mastery_score: string;
    avg_seconds: string;
    attempts_count: number;
  }>(
    `
    SELECT mastery_score, avg_seconds, attempts_count
    FROM jamb_engine.user_topic_states
    WHERE user_id = $1 AND node_id = $2
    FOR UPDATE
    `,
    [params.userId, qRow.node_id]
  );

  const prev = prevRes.rows[0];
  const prevMastery = prev ? Number(prev.mastery_score) : 0;
  const prevAvg = prev ? Number(prev.avg_seconds) : Number(qRow.start_seconds);
  const attemptsCount = (prev ? Number(prev.attempts_count) : 0) + 1;

  const urgencyU = computeHorizonUrgency(
    qRow.target_exam_date ? new Date(qRow.target_exam_date) : null,
    params.attemptedAt
  );
  const challengeFactor = computeProgressiveChallengeFactor(
    prevMastery,
    uniqueAttempted,
    totalQuestions,
    urgencyU
  );
  const targetSeconds = computeTargetSecondsPerQuestion(
    Number(qRow.start_seconds),
    Number(qRow.exam_seconds),
    challengeFactor
  );

  const masteryScore = updateMasteryEma(
    prevMastery,
    isCorrect,
    clampedSeconds,
    targetSeconds
  );
  const avgSeconds = updateAvgSecondsEma(prevAvg, clampedSeconds);
  const coverage = computeCoverageRatio(uniqueAttempted, totalQuestions);
  const fluencyState = classifyFluencyState(
    attemptsCount,
    masteryScore,
    avgSeconds,
    targetSeconds
  );

  await client.query(
    `
    INSERT INTO jamb_engine.user_topic_states
      (
        user_id,
        node_id,
        unique_attempted,
        coverage,
        mastery_score,
        avg_seconds,
        attempts_count,
        fluency_state,
        last_attempted_at,
        updated_at
      )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
    ON CONFLICT (user_id, node_id) DO UPDATE SET
      unique_attempted = EXCLUDED.unique_attempted,
      coverage = EXCLUDED.coverage,
      mastery_score = EXCLUDED.mastery_score,
      avg_seconds = EXCLUDED.avg_seconds,
      attempts_count = EXCLUDED.attempts_count,
      fluency_state = EXCLUDED.fluency_state,
      last_attempted_at = EXCLUDED.last_attempted_at,
      updated_at = EXCLUDED.updated_at
    `,
    [
      params.userId,
      qRow.node_id,
      uniqueAttempted,
      coverage,
      masteryScore,
      avgSeconds,
      attemptsCount,
      fluencyState,
      params.attemptedAt.toISOString(),
    ]
  );

  return {
    isCorrect,
    clampedSeconds,
    uniqueAttempted,
    coverage,
    masteryScore,
    avgSeconds,
    fluencyState,
  };
}
