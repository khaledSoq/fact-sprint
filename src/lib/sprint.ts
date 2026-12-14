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

export type Level = "easy" | "medium" | "hard";

export const LEVELS: Level[] = ["easy", "medium", "hard"];

export const LEVEL_LABEL: Record<Level, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

export const LEVEL_NOTE: Record<Level, string> = {
  easy: "Add and subtract within 20. Times tables to 5. Divide by 1 to 5.",
  medium: "Full tables to 12. Two-digit with one-digit, with carrying and borrowing.",
  hard: "Two-digit with two-digit. Two-digit times one-digit. Two-digit answers when dividing.",
};

/** A problem is not repeated within this many of the last problems. */
export const NO_REPEAT_WINDOW = 10;

function pick<T>(items: readonly T[]): T {
  return items[randInt(0, items.length - 1)] as T;
}

/** Puts the larger factor first or second at random, so 3×7 and 7×3 both appear. */
function shuffled(op: Op, a: number, b: number, answer: number): Problem {
  return Math.random() < 0.5 ? { op, a, b, answer } : { op, a: b, b: a, answer };
}

function buildEasy(op: Op): Problem {
  if (op === "add") {
    const a = randInt(0, 10);
    const b = randInt(0, 10);
    return { op, a, b, answer: a + b };
  }
  if (op === "sub") {
    const b = randInt(0, 10);
    const answer = randInt(0, 10);
    return { op, a: b + answer, b, answer };
  }
  if (op === "mul") {
    const a = randInt(0, 5);
    const b = randInt(0, 10);
    return shuffled(op, a, b, a * b);
  }
  const divisor = randInt(1, 5);
  const quotient = randInt(0, 10);
  return { op, a: divisor * quotient, b: divisor, answer: quotient };
}

function buildMedium(op: Op): Problem {
  if (op === "add") {
    if (Math.random() < 0.5) {
      const a = randInt(2, 9);
      const b = randInt(2, 9);
      return { op, a, b, answer: a + b };
    }
    // Two-digit plus one-digit that carries, e.g. 47 + 8.
    const b = randInt(2, 9);
    const ones = randInt(10 - b, 9);
    const a = randInt(1, 8) * 10 + ones;
    return shuffled(op, a, b, a + b);
  }
  if (op === "sub") {
    if (Math.random() < 0.5) {
      const b = randInt(2, 9);
      const answer = randInt(2, 9);
      return { op, a: b + answer, b, answer };
    }
    // Two-digit minus one-digit that borrows, e.g. 52 − 7.
    const b = randInt(2, 9);
    const ones = randInt(0, b - 1);
    const a = randInt(2, 9) * 10 + ones;
    return { op, a, b, answer: a - b };
  }
  if (op === "mul") {
    const a = randInt(2, 12);
    const b = randInt(2, 12);
    return { op, a, b, answer: a * b };
  }
  const divisor = randInt(2, 12);
  const quotient = randInt(2, 12);
  return { op, a: divisor * quotient, b: divisor, answer: quotient };
}

function buildHard(op: Op): Problem {
  if (op === "add") {
    // Two-digit plus two-digit that carries, e.g. 68 + 57.
    const onesA = randInt(1, 9);
    const onesB = randInt(Math.max(1, 10 - onesA), 9);
    const a = randInt(1, 9) * 10 + onesA;
    const b = randInt(1, 9) * 10 + onesB;
    return { op, a, b, answer: a + b };
  }
  if (op === "sub") {
    // Two-digit minus two-digit that borrows, e.g. 83 − 49.
    const onesB = randInt(1, 9);
    const onesA = randInt(0, onesB - 1);
    const tensB = randInt(1, 8);
    const tensA = randInt(tensB + 1, 9);
    const a = tensA * 10 + onesA;
    const b = tensB * 10 + onesB;
    return { op, a, b, answer: a - b };
  }
  if (op === "mul") {
    // Two-digit times one-digit, e.g. 14 × 7. Answers stay at 891 or below.
    const a = randInt(12, 99);
    const b = randInt(3, 9);
    return shuffled(op, a, b, a * b);
  }
  // Exact division with a two-digit answer, e.g. 96 ÷ 8.
  const divisor = randInt(3, 9);
  const quotient = randInt(12, 99);
  return { op, a: divisor * quotient, b: divisor, answer: quotient };
}

function build(op: Op, level: Level): Problem {
  if (level === "easy") return buildEasy(op);
  if (level === "medium") return buildMedium(op);
  return buildHard(op);
}

/**
 * Next problem for the chosen operations and level. Any problem in `recent`
 * (keys from problemKey) is skipped, so nothing repeats inside the window.
 */
export function makeProblem(
  ops: readonly Op[],
  level: Level,
  recent: readonly string[] = [],
): Problem {
  const pool = ops.length > 0 ? ops : OPS;
  const avoid = new Set(recent.slice(-NO_REPEAT_WINDOW));
  let problem = build(pick(pool), level);
  for (let i = 0; i < 40 && avoid.has(problemKey(problem)); i++) {
    problem = build(pick(pool), level);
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
  /** Correct digits, place by place, wrong answers included. */
  digits: number;
  /** Digits correct per minute of answering time. */
  dcpm: number;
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

  let digits = 0;
  for (const attempt of attempts) {
    digits += digitsCorrect(attempt.given, attempt.problem.answer);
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
    digits,
    dcpm: minutes > 0 ? digits / minutes : 0,
  };
}

/**
 * Curriculum-based measurement scoring: each digit in the right place earns
 * credit, so 56 typed for 54 still earns the tens digit.
 */
export function digitsCorrect(given: number, answer: number): number {
  const g = String(given);
  const a = String(answer);
  let count = 0;
  for (let i = 1; i <= a.length; i++) {
    if (g[g.length - i] === a[a.length - i]) count += 1;
  }
  return count;
}

/** Research cutoff for an answer that was recalled rather than worked out. */
export const RECALL_SEC = 3;

export type MissTag = "off-by-one" | "off-by-ten" | "wrong-op" | "swapped" | "other";

export const MISS_TAG_LABEL: Record<MissTag, string> = {
  "off-by-one": "Off by one",
  "off-by-ten": "Off by ten",
  "wrong-op": "Used another operation",
  swapped: "Digits swapped",
  other: "Other",
};

function otherOpResults(problem: Problem): number[] {
  const { a, b, op } = problem;
  const out: number[] = [];
  if (op !== "add") out.push(a + b);
  if (op !== "sub" && a >= b) out.push(a - b);
  if (op !== "mul") out.push(a * b);
  if (op !== "div" && b !== 0 && a % b === 0) out.push(a / b);
  return out;
}

export function tagMiss(attempt: Attempt): MissTag {
  const { given, problem } = attempt;
  const diff = Math.abs(given - problem.answer);
  if (otherOpResults(problem).includes(given)) return "wrong-op";
  const g = String(given);
  const a = String(problem.answer);
  if (a.length >= 2 && g === [...a].reverse().join("")) return "swapped";
  if (diff === 1) return "off-by-one";
  if (diff === 10) return "off-by-ten";
  return "other";
}

export type OpStats = {
  op: Op;
  attempts: number;
  correct: number;
  accuracy: number;
  medianCorrectMs: number | null;
  dcpm: number;
  recalled: number;
};

export type HalfStats = { dcpm: number; accuracy: number };

export type Analysis = {
  byOp: OpStats[];
  /** Correct answers given within RECALL_SEC. */
  recalled: number;
  recallShare: number;
  misses: { attempt: Attempt; tag: MissTag }[];
  tagCounts: Record<MissTag, number>;
  slowest: Attempt[];
  halves: { first: HalfStats; second: HalfStats } | null;
};

function halfStats(part: readonly Attempt[]): HalfStats {
  const ms = part.reduce((sum, item) => sum + item.ms, 0);
  const digits = part.reduce(
    (sum, item) => sum + digitsCorrect(item.given, item.problem.answer),
    0,
  );
  const correct = part.filter((item) => item.correct).length;
  return {
    dcpm: ms > 0 ? digits / (ms / 60_000) : 0,
    accuracy: part.length > 0 ? correct / part.length : 0,
  };
}

export function analyzeRun(attempts: readonly Attempt[]): Analysis {
  const recallMs = RECALL_SEC * 1000;
  const byOp: OpStats[] = [];
  for (const op of OPS) {
    const mine = attempts.filter((item) => item.problem.op === op);
    if (mine.length === 0) continue;
    const hits = mine.filter((item) => item.correct);
    const ms = mine.reduce((sum, item) => sum + item.ms, 0);
    const digits = mine.reduce(
      (sum, item) => sum + digitsCorrect(item.given, item.problem.answer),
      0,
    );
    byOp.push({
      op,
      attempts: mine.length,
      correct: hits.length,
      accuracy: hits.length / mine.length,
      medianCorrectMs: median(hits.map((item) => item.ms)),
      dcpm: ms > 0 ? digits / (ms / 60_000) : 0,
      recalled: hits.filter((item) => item.ms <= recallMs).length,
    });
  }

  const hits = attempts.filter((item) => item.correct);
  const recalled = hits.filter((item) => item.ms <= recallMs).length;
  const tagCounts: Record<MissTag, number> = {
    "off-by-one": 0,
    "off-by-ten": 0,
    "wrong-op": 0,
    swapped: 0,
    other: 0,
  };
  const misses = attempts
    .filter((item) => !item.correct)
    .map((attempt) => {
      const tag = tagMiss(attempt);
      tagCounts[tag] += 1;
      return { attempt, tag };
    });

  const slowest = [...hits].sort((x, y) => y.ms - x.ms).slice(0, 5);

  const mid = Math.floor(attempts.length / 2);
  const halves =
    attempts.length >= STABLE_ATTEMPTS
      ? { first: halfStats(attempts.slice(0, mid)), second: halfStats(attempts.slice(mid)) }
      : null;

  return {
    byOp,
    recalled,
    recallShare: hits.length > 0 ? recalled / hits.length : 0,
    misses,
    tagCounts,
    slowest,
    halves,
  };
}

export function problemText(problem: Problem): string {
  return `${problem.a} ${OP_SYMBOL[problem.op]} ${problem.b}`;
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
