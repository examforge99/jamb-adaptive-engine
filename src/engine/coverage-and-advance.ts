import { clamp, computeCoverageRatio } from "./horizon-and-challenge.js";

export function computeCoverage(uniqueAttempted: number, totalQuestions: number): number {
  return computeCoverageRatio(uniqueAttempted, totalQuestions);
}

export function computeDynamicAdvanceThreshold(
  totalQuestions: number,
  normalizedWeight: number
): number {
  const bankFactor = clamp(Math.log10(Math.max(10, totalQuestions)) - 1, 0, 1.5);
  const weightBoost = clamp((normalizedWeight - 0.05) * 0.4, -0.05, 0.1);
  return Number(clamp(0.75 - 0.1 * bankFactor + weightBoost, 0.55, 0.85).toFixed(4));
}

export function isWidthAdvanceReady(
  masteryScore: number,
  coverage: number,
  advanceThreshold: number,
  minCoverageToAdvance = 0.25
): boolean {
  return masteryScore >= advanceThreshold && coverage >= minCoverageToAdvance;
}
