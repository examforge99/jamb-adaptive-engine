import { Difficulty } from "./types.js";

export const FULL_BANK_COVERAGE_TARGET = 0.8;
export const MIN_ATTEMPT_SECONDS = 1;
export const MAX_ATTEMPT_SECONDS = 300;

export interface DifficultyMix {
  EASY: number;
  MEDIUM: number;
  HARD: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clampResponseSeconds(rawSeconds: number): number {
  if (!Number.isFinite(rawSeconds)) return 40;
  return Math.round(clamp(rawSeconds, MIN_ATTEMPT_SECONDS, MAX_ATTEMPT_SECONDS));
}

export function computeDaysUntilExam(
  targetExamDate: Date | null,
  now: Date = new Date()
): number | null {
  if (!targetExamDate) return null;
  const diffDays = Math.ceil((targetExamDate.getTime() - now.getTime()) / 86_400_000);
  return Math.max(0, diffDays);
}

export function computeHorizonUrgency(
  targetExamDate: Date | null,
  now: Date = new Date(),
  fullHorizonDays = 180
): number {
  const daysLeft = computeDaysUntilExam(targetExamDate, now);
  if (daysLeft === null) return 0.25;
  if (fullHorizonDays <= 0) return 1;
  return clamp(1 - daysLeft / Math.max(1, fullHorizonDays), 0, 1);
}

export function computeCoverageRatio(uniqueAttempted: number, totalQuestions: number): number {
  if (totalQuestions <= 0) return 1;
  return clamp(Math.max(0, uniqueAttempted) / totalQuestions, 0, 1);
}

/**
 * Progressive challenge factor in [0, 1] combining mastery M_i,
 * coverage depth progress toward 80%, and exam horizon urgency u.
 */
export function computeProgressiveChallengeFactor(
  masteryScore: number,
  uniqueAttempted: number,
  totalQuestions: number,
  urgencyU: number
): number {
  const m = clamp(masteryScore, 0, 1);
  const u = clamp(urgencyU, 0, 1);
  const coverage = computeCoverageRatio(uniqueAttempted, totalQuestions);
  const coverageProgress = clamp(coverage / FULL_BANK_COVERAGE_TARGET, 0, 1);

  return Number(clamp(0.45 * m + 0.25 * coverageProgress + 0.3 * u, 0, 1).toFixed(4));
}

export function computeTargetSecondsPerQuestion(
  startSeconds: number,
  examSeconds: number,
  challengeFactor: number
): number {
  const safeStart = Math.max(examSeconds, clampResponseSeconds(startSeconds));
  const safeExam = clamp(examSeconds, 5, 300);
  const cf = clamp(challengeFactor, 0, 1);
  return Number((safeStart - (safeStart - safeExam) * cf).toFixed(2));
}

export function computeDifficultyMix(challengeFactor: number): DifficultyMix {
  const cf = clamp(challengeFactor, 0, 1);
  const hard = clamp(((cf - 0.25) / 0.75) * 0.5, 0, 0.5);
  const easy = clamp((1 - cf / 0.85) * 0.65, 0.1, 0.65);
  const medium = clamp(1 - hard - easy, 0, 1);
  const sum = easy + medium + hard;

  return {
    EASY: Number((easy / sum).toFixed(4)),
    MEDIUM: Number((medium / sum).toFixed(4)),
    HARD: Number((hard / sum).toFixed(4)),
  };
}

export function difficultyAlignmentBonus(
  difficulty: Difficulty,
  mix: DifficultyMix,
  slotIndex: number,
  totalSlots: number
): number {
  const ratio = totalSlots > 0 ? slotIndex / totalSlots : 0;
  let desired: Difficulty = "MEDIUM";
  if (ratio < mix.EASY) desired = "EASY";
  else if (ratio < mix.EASY + mix.MEDIUM) desired = "MEDIUM";
  else desired = "HARD";

  if (difficulty === desired) return 0.2;
  if (desired === "MEDIUM" || difficulty === "MEDIUM") return 0.08;
  return 0;
}

export function computeDailyWidthPace(
  remainingWidthQuestions: number,
  targetExamDate: Date | null,
  now: Date = new Date()
): number | null {
  const daysLeft = computeDaysUntilExam(targetExamDate, now);
  if (daysLeft === null) return null;
  return Math.ceil(Math.max(0, remainingWidthQuestions) / Math.max(1, daysLeft));
}
