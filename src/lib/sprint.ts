export type Op = "add" | "sub" | "mul" | "div";

export const OPS: Op[] = ["add", "sub", "mul", "div"];

export const OP_SYMBOL: Record<Op, string> = {
  add: "+",
  sub: "−",
  mul: "×",
  div: "÷",
};

export const OP_LABEL: Record<Op, string> = {
  add: "Add",
  sub: "Subtract",
  mul: "Multiply",
  div: "Divide",
};

/**
 * Typical seconds to read a small problem and tap the answer on a phone.
 * Paper norms are slower because of handwriting (Math4Speed adults, 2 min):
 * addition ~4.3s, subtraction ~6.5s, multiplication ~6.3s, division ~6.9s.
 */
export const EXPECTED_SEC: Record<Op, number> = {
  add: 3.2,
  sub: 3.8,
  mul: 4.0,
  div: 4.2,
};

/** Weighted points per minute that maps to a fluency score of 100. */
export const SCORE_CENTER = 15;

/** Fluency points per 1 point/minute. Adult paper rates spread by a few problems a minute. */
export const SCORE_SLOPE = 3.5;

/** A miss removes this fraction of the problem's points. */
export const MISS_PENALTY = 0.5;

/** Below this many finished problems the score is marked provisional. */
export const STABLE_ATTEMPTS = 8;

const BASE_SEC = EXPECTED_SEC.add;

export function weightOf(op: Op): number {
  return EXPECTED_SEC[op] / BASE_SEC;
}

export type Problem = {
  op: Op;
  a: number;
  b: number;
  answer: number;
};

export function problemKey(p: Problem): string {
  return `${p.op}|${p.a}|${p.b}`;
}

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function build(op: Op): Problem {
  if (op === "add") {
    const a = randInt(0, 12);
    const b = randInt(0, 12);
    return { op, a, b, answer: a + b };
  }
  if (op === "sub") {
    const a = randInt(0, 18);
    const b = randInt(0, a);
    return { op, a, b, answer: a - b };
  }
  if (op === "mul") {
    const hard = Math.random() < 0.82;
    const a = hard ? randInt(2, 9) : randInt(0, 10);
    const b = hard ? randInt(2, 9) : randInt(0, 10);
    return { op, a, b, answer: a * b };
  }
  const hard = Math.random() < 0.82;
  const divisor = hard ? randInt(2, 9) : randInt(1, 10);
  const quotient = hard ? randInt(2, 9) : randInt(0, 12);
  return { op: "div", a: divisor * quotient, b: divisor, answer: quotient };
}

export function makeProblem(ops: readonly Op[], avoidKey?: string): Problem {
  const pool = ops.length > 0 ? ops : OPS;
  let problem = build(pool[0] ?? "add");
  for (let i = 0; i < 12; i++) {
    const op = pool[randInt(0, pool.length - 1)] ?? "add";
    problem = build(op);
    if (problemKey(problem) !== avoidKey) break;
  }
  return problem;
}

export type Attempt = {
  problem: Problem;
  given: number;
  correct: boolean;
  ms: number;
};

export type Pace = "lightning" | "fast" | "normal" | "unhurried" | "slow";

export const PACE_ORDER: Pace[] = ["lightning", "fast", "normal", "unhurried", "slow"];

export const PACE_LABEL: Record<Pace, string> = {
  lightning: "Lightning",
  fast: "Fast",
  normal: "Normal",
  unhurried: "Unhurried",
  slow: "Slow",
};

export function paceOf(ms: number, op: Op): Pace {
  const ratio = ms / 1000 / EXPECTED_SEC[op];
  if (ratio < 0.5) return "lightning";
  if (ratio < 0.75) return "fast";
  if (ratio < 1.25) return "normal";
  if (ratio < 2) return "unhurried";
  return "slow";
}

export type Band = "slow" | "building" | "typical" | "quick" | "fast" | "very-fast";

export function bandOf(rate: number): Band {
  if (rate < 8) return "slow";
  if (rate < 12) return "building";
  if (rate < 18) return "typical";
  if (rate < 24) return "quick";
  if (rate < 32) return "fast";
  return "very-fast";
}

export const BAND_LABEL: Record<Band, string> = {
  slow: "Slow",
  building: "Building",
  typical: "Typical",
  quick: "Quick",
  fast: "Fast",
  "very-fast": "Very fast",
};

export const BAND_NOTE: Record<Band, string> = {
  slow: "Each fact is still being worked out. Accuracy matters more than rushing.",
  building: "Under a typical adult paper pace. Clean answers will move this faster than speed alone.",
  typical: "In the range of an average adult on timed simple arithmetic.",
  quick: "Ahead of the adult paper average. Most of these facts are coming back on their own.",
  fast: "Near the 30-a-minute line classroom fluency programs treat as automatic.",
  "very-fast": "Elite for typed answers. That is recall plus a fast tap, not a calculation.",
};

export type Score = {
  attempts: number;
  correct: number;
  incorrect: number;
  accuracy: number;
  activeMs: number;
  rawPerMin: number;
  rate: number;
  mfq: number;
  band: Band;
  provisional: boolean;
  medianCorrectMs: number | null;
  bestStreak: number;
  paces: Record<Pace, number>;
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return (left + right) / 2;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function scoreAttempts(attempts: readonly Attempt[]): Score {
  let points = 0;
  let streak = 0;
  let bestStreak = 0;
  let correct = 0;
  const correctTimes: number[] = [];
  const paces: Record<Pace, number> = {
    lightning: 0,
    fast: 0,
    normal: 0,
    unhurried: 0,
    slow: 0,
  };

  for (const attempt of attempts) {
    const weight = weightOf(attempt.problem.op);
    if (attempt.correct) {
      correct += 1;
      points += weight;
      streak += 1;
      if (streak > bestStreak) bestStreak = streak;
      correctTimes.push(attempt.ms);
      paces[paceOf(attempt.ms, attempt.problem.op)] += 1;
    } else {
      points -= MISS_PENALTY * weight;
      streak = 0;
    }
  }

  const activeMs = attempts.reduce((sum, attempt) => sum + attempt.ms, 0);
  const minutes = activeMs > 0 ? activeMs / 60_000 : 0;
  const rate = minutes > 0 ? points / minutes : 0;
  const rawPerMin = minutes > 0 ? correct / minutes : 0;
  const mfq = clamp(Math.round(100 + (rate - SCORE_CENTER) * SCORE_SLOPE), 40, 160);

  return {
    attempts: attempts.length,
    correct,
    incorrect: attempts.length - correct,
    accuracy: attempts.length > 0 ? correct / attempts.length : 0,
    activeMs,
    rawPerMin,
    rate,
    mfq,
    band: bandOf(rate),
    provisional: attempts.length < STABLE_ATTEMPTS,
    medianCorrectMs: median(correctTimes),
    bestStreak,
    paces,
  };
}

export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  const tenths = Math.floor((clamped % 1000) / 100);
  return `${minutes}:${seconds.toString().padStart(2, "0")}.${tenths}`;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export const NORM_ROWS = [
  {
    label: "Known fact",
    value: "0.5–0.9s",
    detail: "Adults recalling a fact they already know, before any tapping.",
  },
  {
    label: "Paper addition",
    value: "~14/min",
    detail: "About 28 correct in two minutes. Mean from 1,165 adults.",
  },
  {
    label: "Automatic",
    value: "30–40",
    detail: "Written facts per minute treated as fluent enough for harder math.",
  },
] as const;
