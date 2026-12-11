import { CurriculumTopic, LearnerTopicState } from "./types.js";
import {
  clamp,
  computeCoverageRatio,
  FULL_BANK_COVERAGE_TARGET,
} from "./horizon-and-challenge.js";
import { computeDynamicAdvanceThreshold, isWidthAdvanceReady } from "./coverage-and-advance.js";
import { computeVisitedDecay } from "./mastery-and-fluency.js";

export interface RankedTopic {
  topic: CurriculumTopic;
  score: number;
  coverage: number;
  effectiveMastery: number;
  decay: number;
  advanceThreshold: number;
  readyToAdvanceWidth: boolean;
}

export function computeTopicPriorityScore(
  topic: CurriculumTopic,
  state: LearnerTopicState | undefined,
  urgencyU: number,
  now: Date = new Date()
): RankedTopic {
  const uniqueAttempted = state?.uniqueAttempted ?? 0;
  const rawMastery = state?.masteryScore ?? 0;
  const decay = computeVisitedDecay(state?.lastAttemptedAt ?? null, now);
  const effectiveMastery = clamp(rawMastery - decay, 0, 1);

  const coverage = computeCoverageRatio(uniqueAttempted, topic.totalQuestions);
  const coverageGap = clamp((FULL_BANK_COVERAGE_TARGET - coverage) / FULL_BANK_COVERAGE_TARGET, 0, 1);
  const masteryGap = 1 - effectiveMastery;

  const fluencyNeed =
    state?.fluencyState === "CONCEPTUAL_GAP"
      ? 1.0
      : state?.fluencyState === "RUSHING"
      ? 0.8
      : state?.fluencyState === "ACCURATE_SLOW"
      ? 0.65
      : 0.45;

  const u = clamp(urgencyU, 0, 1);
  const weightSignal = clamp(topic.normalizedWeight * 10, 0, 1);
  const advanceThreshold = computeDynamicAdvanceThreshold(
    topic.totalQuestions,
    topic.normalizedWeight
  );

  const score =
    (0.35 + 0.2 * u) * masteryGap +
    (0.3 + 0.15 * u) * coverageGap * (0.5 + 0.5 * weightSignal) +
    0.2 * fluencyNeed +
    0.15 * clamp(decay * 4, 0, 1);

  return {
    topic,
    score: Number(score.toFixed(6)),
    coverage,
    effectiveMastery,
    decay,
    advanceThreshold,
    readyToAdvanceWidth: isWidthAdvanceReady(effectiveMastery, coverage, advanceThreshold),
  };
}

export function rankTopicsDeterministically(
  topics: CurriculumTopic[],
  statesByNodeId: Map<string, LearnerTopicState>,
  urgencyU: number,
  now: Date = new Date()
): RankedTopic[] {
  return topics
    .map((topic) => computeTopicPriorityScore(topic, statesByNodeId.get(topic.nodeId), urgencyU, now))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.topic.syllabusOrder !== b.topic.syllabusOrder) {
        return a.topic.syllabusOrder - b.topic.syllabusOrder;
      }
      return a.topic.nodeId.localeCompare(b.topic.nodeId);
    });
}
