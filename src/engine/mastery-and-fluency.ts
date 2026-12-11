import { FluencyState } from "./types.js";
import {
  clamp,
  clampResponseSeconds,
  MAX_ATTEMPT_SECONDS,
  MIN_ATTEMPT_SECONDS,
} from "./horizon-and-challenge.js";

export function computeVisitedDecay(
  lastAttemptedAt: Date | null,
  now: Date = new Date(),
  graceDays = 7,
  halfLifeDays = 21
): number {
  if (!lastAttemptedAt) return 0;
  const elapsedDays = Math.max(0, (now.getTime() - lastAttemptedAt.getTime()) / 86_400_000);
  if (elapsedDays <= graceDays) return 0;
  const decay = 0.25 * (1 - Math.pow(0.5, (elapsedDays - graceDays) / Math.max(1, halfLifeDays)));
  return Number(clamp(decay, 0, 0.25).toFixed(5));
}

export function updateMasteryEma(
  currentMastery: number,
  isCorrect: boolean,
  timeTakenSeconds: number,
  targetSeconds: number,
  alpha = 0.25
): number {
  const clampedTime = clampResponseSeconds(timeTakenSeconds);
  const safeTarget = Math.max(5, targetSeconds);

  let outcomeScore = 0;
  if (isCorrect) {
    const speedRatio = clampedTime / safeTarget;
    outcomeScore = speedRatio <= 1 ? 1.0 : clamp(1.0 - (speedRatio - 1) * 0.15, 0.85, 1.0);
  }

  return Number(
    clamp(currentMastery + clamp(alpha, 0.05, 0.6) * (outcomeScore - currentMastery), 0, 1).toFixed(5)
  );
}

export function updateAvgSecondsEma(
  currentAvgSeconds: number,
  timeTakenSeconds: number,
  alpha = 0.3
): number {
  const clampedTime = clampResponseSeconds(timeTakenSeconds);
  const baseAvg = clampResponseSeconds(currentAvgSeconds);
  const nextAvg = baseAvg + clamp(alpha, 0.05, 0.7) * (clampedTime - baseAvg);
  return Number(clamp(nextAvg, MIN_ATTEMPT_SECONDS, MAX_ATTEMPT_SECONDS).toFixed(2));
}

export function classifyFluencyState(
  attemptsCount: number,
  masteryScore: number,
  avgSeconds: number,
  targetSeconds: number
): FluencyState {
  if (attemptsCount < 3) return "DEVELOPING";
  const isAccurate = masteryScore >= 0.7;
  const isFastEnough = avgSeconds <= targetSeconds * 1.1;

  if (isAccurate && isFastEnough) return "FLUENT";
  if (isAccurate && !isFastEnough) return "ACCURATE_SLOW";
  if (!isAccurate && avgSeconds < targetSeconds * 0.65) return "RUSHING";
  return "CONCEPTUAL_GAP";
}
