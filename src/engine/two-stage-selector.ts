import {
  CandidateQuestion,
  CurriculumTopic,
  LearnerTopicState,
  PracticeMode,
} from "./types.js";
import { rankTopicsDeterministically } from "./topic-ranker.js";
import {
  computeDifficultyMix,
  computeProgressiveChallengeFactor,
  difficultyAlignmentBonus,
  DifficultyMix,
} from "./horizon-and-challenge.js";

export interface ModeQuotaConfig {
  mode: PracticeMode;
  totalQuestions: number;
  maxQuestionsPerTopic?: number;
  selectedNodeIds?: string[];
}

export interface TopicQuota {
  nodeId: string;
  quota: number;
}

export function allocateTopicQuotas(
  topics: CurriculumTopic[],
  statesByNodeId: Map<string, LearnerTopicState>,
  config: ModeQuotaConfig,
  urgencyU: number,
  now: Date = new Date()
): TopicQuota[] {
  const pool =
    config.mode === "CAMPAIGN" && config.selectedNodeIds?.length
      ? topics.filter((t) => config.selectedNodeIds!.includes(t.nodeId))
      : topics;

  if (pool.length === 0 || config.totalQuestions <= 0) return [];

  const ranked = rankTopicsDeterministically(pool, statesByNodeId, urgencyU, now);
  const cap = config.maxQuestionsPerTopic ?? config.totalQuestions;

  const rawShares = ranked.map((item, idx) => {
    const rankFactor = 1 / (1 + idx * 0.15);
    const share =
      config.mode === "JAMB_SIMULATION"
        ? Math.max(0.0001, item.topic.normalizedWeight)
        : Math.max(0.0001, 0.5 * item.topic.normalizedWeight + 0.5 * rankFactor);
    return { nodeId: item.topic.nodeId, share };
  });

  const shareSum = rawShares.reduce((acc, r) => acc + r.share, 0);
  const quotas = new Map<string, number>();
  const remainders: { nodeId: string; rem: number }[] = [];

  let allocated = 0;
  for (const row of rawShares) {
    const exact = (row.share / shareSum) * config.totalQuestions;
    const base = Math.min(cap, Math.floor(exact));
    quotas.set(row.nodeId, base);
    allocated += base;
    remainders.push({ nodeId: row.nodeId, rem: exact - Math.floor(exact) });
  }

  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.nodeId.localeCompare(b.nodeId)));

  let guard = 0;
  while (allocated < config.totalQuestions && guard < remainders.length * 4) {
    for (const r of remainders) {
      if (allocated >= config.totalQuestions) break;
      const current = quotas.get(r.nodeId) ?? 0;
      if (current < cap) {
        quotas.set(r.nodeId, current + 1);
        allocated += 1;
      }
    }
    guard += 1;
  }

  return ranked
    .map((item) => ({ nodeId: item.topic.nodeId, quota: quotas.get(item.topic.nodeId) ?? 0 }))
    .filter((q) => q.quota > 0);
}

function sortBucketWithDifficultyRamp(
  bucket: CandidateQuestion[],
  slotIndex: number,
  totalSlots: number,
  mix: DifficultyMix,
  sortByOldestAttempt: boolean
): CandidateQuestion[] {
  return [...bucket].sort((a, b) => {
    const bonusDiff =
      difficultyAlignmentBonus(b.difficulty, mix, slotIndex, totalSlots) -
      difficultyAlignmentBonus(a.difficulty, mix, slotIndex, totalSlots);
    if (bonusDiff !== 0) return bonusDiff;

    if (sortByOldestAttempt) {
      const tA = a.lastAttemptedAt?.getTime() ?? 0;
      const tB = b.lastAttemptedAt?.getTime() ?? 0;
      if (tA !== tB) return tA - tB;
    }

    return a.id.localeCompare(b.id);
  });
}

export function selectQuestionsForTopic(
  topic: CurriculumTopic,
  state: LearnerTopicState | undefined,
  quota: number,
  candidates: CandidateQuestion[],
  urgencyU: number,
  now: Date = new Date(),
  cooldownHours = 24
): CandidateQuestion[] {
  if (quota <= 0) return [];

  const topicPool = candidates.filter((q) => q.nodeId === topic.nodeId);
  const cooldownMs = Math.max(0, cooldownHours) * 3_600_000;

  const bucket1Unseen: CandidateQuestion[] = [];
  const bucket2CooledMisses: CandidateQuestion[] = [];
  const bucket3OldestSeen: CandidateQuestion[] = [];

  for (const q of topicPool) {
    if (q.attemptsOnQuestion === 0 || q.lastAttemptedAt === null) {
      bucket1Unseen.push(q);
    } else if (
      q.lastIsCorrect === false &&
      now.getTime() - q.lastAttemptedAt.getTime() >= cooldownMs
    ) {
      bucket2CooledMisses.push(q);
    } else {
      bucket3OldestSeen.push(q);
    }
  }

  const cf = computeProgressiveChallengeFactor(
    state?.masteryScore ?? 0,
    state?.uniqueAttempted ?? 0,
    topic.totalQuestions,
    urgencyU
  );
  const mix = computeDifficultyMix(cf);

  const picked: CandidateQuestion[] = [];
  const chosenIds = new Set<string>();

  for (let slot = 0; slot < quota; slot++) {
    const uPool = bucket1Unseen.filter((q) => !chosenIds.has(q.id));
    const cPool = bucket2CooledMisses.filter((q) => !chosenIds.has(q.id));
    const sPool = bucket3OldestSeen.filter((q) => !chosenIds.has(q.id));

    let next: CandidateQuestion | undefined;
    if (uPool.length > 0) [next] = sortBucketWithDifficultyRamp(uPool, slot, quota, mix, false);
    else if (cPool.length > 0) [next] = sortBucketWithDifficultyRamp(cPool, slot, quota, mix, true);
    else if (sPool.length > 0) [next] = sortBucketWithDifficultyRamp(sPool, slot, quota, mix, true);

    if (!next) break;
    chosenIds.add(next.id);
    picked.push(next);
  }

  return picked;
}

export function selectSessionQuestions(
  topics: CurriculumTopic[],
  statesByNodeId: Map<string, LearnerTopicState>,
  candidates: CandidateQuestion[],
  config: ModeQuotaConfig,
  urgencyU: number,
  now: Date = new Date(),
  cooldownHours = 24
): CandidateQuestion[] {
  const topicById = new Map(topics.map((t) => [t.nodeId, t]));
  const quotas = allocateTopicQuotas(topics, statesByNodeId, config, urgencyU, now);
  const selected: CandidateQuestion[] = [];
  const usedIds = new Set<string>();

  for (const { nodeId, quota } of quotas) {
    const topic = topicById.get(nodeId);
    if (!topic) continue;

    for (const q of selectQuestionsForTopic(
      topic,
      statesByNodeId.get(nodeId),
      quota,
      candidates,
      urgencyU,
      now,
      cooldownHours
    )) {
      if (!usedIds.has(q.id)) {
        usedIds.add(q.id);
        selected.push(q);
      }
    }
  }

  return selected;
  }
