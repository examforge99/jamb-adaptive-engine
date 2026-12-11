# JAMB Adaptive Exam Engine

A deterministic, closed-loop adaptive exam-preparation backend for **JAMB UTME**—built without LLM/AI wrappers, bossy mandates, or premature diagnostic labels.

The engine separates **broad syllabus width** (guided deterministically across topics) from **self-directed depth** (`CAMPAIGN`), keeps progress metrics honest, prevents random question repeats, stops large question banks from dominating sessions, and ramps speed/difficulty progressively as a learner grows.

---

## Core Design Principles

1. **Honest Progress & Width vs. Depth Separation**
   - **True Coverage ($C_i$):** $\text{unique\_attempted}_i / Q_{\text{total}, i}$, where `0.80` (`80%`) marks full bank coverage. Wrong answers never reduce coverage.
   - **Dynamic Advance Threshold ($\tau_{\text{adv}, i}$):** Scales inversely with topic depth and incorporates exam weights ($W_i$) so syllabus width moves forward fairly without trapping learners in giant pools or abandoning high-yield topics early.
   - **Campaign Mode:** Remains open anytime for focused, self-selected topic depth.

2. **Two-Stage Question Selection (No Bank-Size Bias, No Random Repeats)**
   - **Stage 1 — Topic Quota Allocation:** Assigns exact question slots per topic using mode rules, exam topic weights ($W_i$), and topic priority scores ($S_i$)—**independent of raw question bank size ($Q_{\text{total}, i}$)**.
   - **Stage 2 — Per-Topic 3-Bucket Pull:** Within each allocated topic quota, selects questions strictly by priority:
     1. **Bucket 1 (Unseen):** Never attempted (`attempts_on_q == 0`).
     2. **Bucket 2 (Cooled-Down Misses):** Previously missed (`last_is_correct == FALSE`) after a cooldown window.
     3. **Bucket 3 (Oldest Seen):** Fallback ordered by `last_attempted_at ASC` once unseen and eligible missed items are exhausted.

3. **Progressive Speed & Difficulty Ramp**
   - Response times are clamped to `[1, 300]` seconds to prevent idle tabs or accidental misclicks from distorting averages.
   - Instead of forcing a `40s` pace on a beginner far from exam day, each topic computes a progressive target pace $T_{\text{target}, i}$ from `start_seconds` (e.g., `75s`) toward `exam_seconds` (e.g., `40s`) driven by **mastery ($M_i$)** and optional **exam horizon urgency ($u$)** via `target_exam_date`.
   - Unvisited topics carry zero decay (`Decay_i = 0`). Learners are categorized deterministically across `FLUENT`, `ACCURATE_SLOW`, `RUSHING`, `CONCEPTUAL_GAP`, and `DEVELOPING`.

---

## Practice Modes

| Mode | Structure | Timing & Pacing Rule | Seeding & Logging Behavior |
| :--- | :--- | :--- | :--- |
| **`QUICK_FIRE`** | `4` subjects $\times$ `5` questions (`20` Qs) | Progressive speed challenge (`start_seconds` $\rightarrow$ `exam_seconds`) | Multi-topic slots with per-topic cap; progressive difficulty ramp |
| **`JAMB_SIMULATION`** | `60` English + `3 × 40` other subjects (`180` Qs) | Strict **`7,200s` (2-hour)** exam clock | Seeded proportionally by exam weights ($W_i$) + realistic difficulty spread; **unanswered items at timeout remain unlogged** |
| **`CAMPAIGN`** | Self-selected subjects, topics & count | Self-paced depth practice | Allocates slots across chosen topics; prioritizes unseen then cooled-down misses |

---

## Architecture: Serverless + Supabase PostgreSQL

Requests flow through **stateless serverless functions** into a **Supabase PostgreSQL** database (connected via transaction pooling):

- **PostgreSQL (Single Source of Truth):** Holds static curriculum data (`exams`, `curriculum_nodes`, `exam_topic_weights`, `questions`), session records (`practice_sessions`), append-only telemetry (`question_attempts`), and precomputed per-user state (`user_topic_states`).
- **Serverless Compute:** Validates session/clock rules (including the `7,200s` simulation cutoff), clamps attempt durations to `[1, 300]s`, runs two-stage topic quotas and 3-bucket queries, and atomically updates `question_attempts` and `user_topic_states`.

---

## Repository Layout

```text
jamb-adaptive-engine/
├── docs/
│   └── adaptive_exam_engine_full_spec.md
├── db/
│   ├── schema.sql
│   └── seed.sql
├── src/
│   ├── engine/          # Pure deterministic math & two-stage selector
│   ├── db/              # Pooled DB connection & repositories
│   └── handlers/        # Serverless session, attempt & overview handlers
└── README.md
