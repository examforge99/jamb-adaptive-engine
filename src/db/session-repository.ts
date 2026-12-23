import type { DbClient } from "./db.js";
import type {
  CandidateQuestion,
  CurriculumTopic,
  Difficulty,
  FluencyState,
  LearnerTopicState,
  PracticeMode,
  SessionStatus,
} from "../engine/types.js";

export interface SessionRow {
  id: string;
  user_id: string;
  exam_id: string;
  practice_mode: PracticeMode;
  duration_seconds: number;
  started_at: string;
  expires_at: string;
  submitted_at: string | null;
  status: SessionStatus;
}

export async function getUserExamHorizon(
  client: DbClient,
  userId: string
): Promise<Date | null> {
  const res = await client.query<{ target_exam_date: string | null }>(
    `
    SELECT target_exam_date
    FROM jamb_engine.users
    WHERE id = $1
    `,
    [userId]
  );
  const raw = res.rows[0]?.target_exam_date;
  return raw ? new Date(raw) : null;
}

export async function loadCurriculumTopics(
  client: DbClient,
  examId: string
): Promise<CurriculumTopic[]> {
  const res = await client.query<{
    node_id: string;
    subject_code: string;
    code: string;
    title: string;
    syllabus_order: number;
    start_seconds: number;
    exam_seconds: number;
    normalized_weight: string;
    total_questions: string;
  }>(
    `
    SELECT
      n.id AS node_id,
      n.subject_code,
      n.code,
      n.title,
      n.syllabus_order,
      n.start_seconds,
      n.exam_seconds,
      COALESCE(w.normalized_weight, 0.05) AS normalized_weight,
      COUNT(q.id) FILTER (WHERE q.is_active = TRUE) AS total_questions
    FROM jamb_engine.curriculum_nodes n
    LEFT JOIN jamb_engine.exam_topic_weights w
      ON w.exam_id = n.exam_id AND w.node_id = n.id
    LEFT JOIN jamb_engine.questions q
      ON q.node_id = n.id
    WHERE n.exam_id = $1
    GROUP BY n.id, w.normalized_weight
    `,
    [examId]
  );

  return res.rows.map((r) => ({
    nodeId: r.node_id,
    subjectCode: r.subject_code,
    code: r.code,
    title: r.title,
    syllabusOrder: Number(r.syllabus_order),
    startSeconds: Number(r.start_seconds),
    examSeconds: Number(r.exam_seconds),
    normalizedWeight: Number(r.normalized_weight),
    totalQuestions: Number(r.total_questions),
  }));
}

export async function loadUserTopicStates(
  client: DbClient,
  userId: string
): Promise<Map<string, LearnerTopicState>> {
  const res = await client.query<{
    node_id: string;
    unique_attempted: number;
    mastery_score: string;
    avg_seconds: string;
    attempts_count: number;
    fluency_state: FluencyState;
    last_attempted_at: string | null;
  }>(
    `
    SELECT
      node_id,
      unique_attempted,
      mastery_score,
      avg_seconds,
      attempts_count,
      fluency_state,
      last_attempted_at
    FROM jamb_engine.user_topic_states
    WHERE user_id = $1
    `,
    [userId]
  );

  const map = new Map<string, LearnerTopicState>();
  for (const row of res.rows) {
    map.set(row.node_id, {
      nodeId: row.node_id,
      uniqueAttempted: Number(row.unique_attempted),
      masteryScore: Number(row.mastery_score),
      avgSeconds: Number(row.avg_seconds),
      attemptsCount: Number(row.attempts_count),
      fluencyState: row.fluency_state,
      lastAttemptedAt: row.last_attempted_at ? new Date(row.last_attempted_at) : null,
    });
  }
  return map;
}

export async function loadCandidateQuestions(
  client: DbClient,
  userId: string,
  examId: string
): Promise<CandidateQuestion[]> {
  const res = await client.query<{
    id: string;
    node_id: string;
    prompt: string;
    options_json: unknown;
    correct_option: string;
    difficulty: Difficulty;
    attempts_on_q: string;
    last_is_correct: boolean | null;
    last_attempted_at: string | null;
  }>(
    `
    SELECT
      q.id,
      q.node_id,
      q.prompt,
      q.options_json,
      q.correct_option,
      q.difficulty,
      COUNT(qa.id) AS attempts_on_q,
      (ARRAY_AGG(qa.is_correct ORDER BY qa.attempted_at DESC))[1] AS last_is_correct,
      MAX(qa.attempted_at) AS last_attempted_at
    FROM jamb_engine.questions q
    JOIN jamb_engine.curriculum_nodes n ON n.id = q.node_id
    LEFT JOIN jamb_engine.question_attempts qa
      ON qa.question_id = q.id AND qa.user_id = $1
    WHERE n.exam_id = $2 AND q.is_active = TRUE
    GROUP BY q.id
    `,
    [userId, examId]
  );

  return res.rows.map((c) => ({
    id: c.id,
    nodeId: c.node_id,
    prompt: c.prompt,
    optionsJson: c.options_json,
    correctOption: c.correct_option,
    difficulty: c.difficulty,
    attemptsOnQuestion: Number(c.attempts_on_q),
    lastIsCorrect: c.last_is_correct,
    lastAttemptedAt: c.last_attempted_at ? new Date(c.last_attempted_at) : null,
  }));
}

export async function createPracticeSession(
  client: DbClient,
  params: {
    userId: string;
    examId: string;
    practiceMode: PracticeMode;
    durationSeconds: number;
    startedAt: Date;
    expiresAt: Date;
  }
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `
    INSERT INTO jamb_engine.practice_sessions
      (user_id, exam_id, practice_mode, duration_seconds, started_at, expires_at, status)
    VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
    RETURNING id
    `,
    [
      params.userId,
      params.examId,
      params.practiceMode,
      params.durationSeconds,
      params.startedAt.toISOString(),
      params.expiresAt.toISOString(),
    ]
  );
  return res.rows[0].id;
}

export async function getActiveSessionForAttempt(
  client: DbClient,
  sessionId: string,
  userId: string,
  now: Date
): Promise<{ ok: true; session: SessionRow } | { ok: false; reason: string }> {
  const res = await client.query<SessionRow>(
    `
    SELECT
      id,
      user_id,
      exam_id,
      practice_mode,
      duration_seconds,
      started_at,
      expires_at,
      submitted_at,
      status
    FROM jamb_engine.practice_sessions
    WHERE id = $1 AND user_id = $2
    FOR UPDATE
    `,
    [sessionId, userId]
  );

  const session = res.rows[0];
  if (!session) {
    return { ok: false, reason: "SESSION_NOT_FOUND" };
  }

  const isExpired = now.getTime() > new Date(session.expires_at).getTime();
  if (session.status !== "ACTIVE" || isExpired) {
    if (isExpired && session.status === "ACTIVE") {
      await client.query(
        `
        UPDATE jamb_engine.practice_sessions
        SET status = 'EXPIRED'
        WHERE id = $1
        `,
        [session.id]
      );
    }
    return { ok: false, reason: "SESSION_CLOSED_OR_EXPIRED" };
  }

  return { ok: true, session };
}
