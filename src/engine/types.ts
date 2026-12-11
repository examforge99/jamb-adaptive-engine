export type PracticeMode = "QUICK_FIRE" | "JAMB_SIMULATION" | "CAMPAIGN";
export type Difficulty = "EASY" | "MEDIUM" | "HARD";
export type SessionStatus = "ACTIVE" | "SUBMITTED" | "EXPIRED";
export type FluencyState =
  | "FLUENT"
  | "ACCURATE_SLOW"
  | "RUSHING"
  | "CONCEPTUAL_GAP"
  | "DEVELOPING";

export interface CurriculumTopic {
  nodeId: string;
  subjectCode: string;
  code: string;
  title: string;
  syllabusOrder: number;
  totalQuestions: number;
  startSeconds: number;
  examSeconds: number;
  normalizedWeight: number;
}

export interface LearnerTopicState {
  nodeId: string;
  uniqueAttempted: number;
  masteryScore: number;
  avgSeconds: number;
  attemptsCount: number;
  fluencyState: FluencyState;
  lastAttemptedAt: Date | null;
}

export interface CandidateQuestion {
  id: string;
  nodeId: string;
  prompt?: string;
  optionsJson?: unknown;
  correctOption?: string;
  difficulty: Difficulty;
  attemptsOnQuestion: number;
  lastIsCorrect: boolean | null;
  lastAttemptedAt: Date | null;
}
