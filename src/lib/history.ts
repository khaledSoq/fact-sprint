import { LEVELS, type Level } from "@/lib/sprint";

/** Saved on this device only. */
const HISTORY_KEY = "fact-sprint-history-v2";

/** Runs kept per level. */
export const HISTORY_LIMIT = 20;

export type RunRecord = {
  at: number;
  dcpm: number;
  /** Fluency score; null on Hard, which has no adult norm to center it on. */
  mfq: number | null;
  accuracy: number;
  attempts: number;
};

export type History = Record<Level, RunRecord[]>;

function emptyHistory(): History {
  return { easy: [], medium: [], hard: [] };
}

function isRecord(value: unknown): value is RunRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<RunRecord>;
  return (
    typeof v.at === "number" &&
    typeof v.dcpm === "number" &&
    Number.isFinite(v.dcpm) &&
    (v.mfq === null || typeof v.mfq === "number") &&
    typeof v.accuracy === "number" &&
    typeof v.attempts === "number"
  );
}

export function readHistory(): History {
  const out = emptyHistory();
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Partial<Record<Level, unknown>>;
    for (const level of LEVELS) {
      const list = parsed[level];
      if (Array.isArray(list)) out[level] = list.filter(isRecord).slice(-HISTORY_LIMIT);
    }
  } catch {
    // Storage blocked or corrupt: start clean.
  }
  return out;
}

export function addRun(level: Level, run: RunRecord): History {
  const history = readHistory();
  history[level] = [...history[level], run].slice(-HISTORY_LIMIT);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    // Storage full or blocked: the run still shows, it just is not kept.
  }
  return history;
}

export type Best = { dcpm: number; mfq: number | null };

/** Best runs for a level, ignoring short runs. */
export function bestOf(runs: readonly RunRecord[], minAttempts: number): Best | null {
  const full = runs.filter((run) => run.attempts >= minAttempts);
  if (full.length === 0) return null;
  const dcpm = Math.max(...full.map((run) => run.dcpm));
  const scored = full.map((run) => run.mfq).filter((mfq): mfq is number => mfq != null);
  return { dcpm, mfq: scored.length > 0 ? Math.max(...scored) : null };
}

/**
 * Least-squares slope of digits correct per minute across saved runs, in
 * DCPM per session. Needs at least three runs.
 */
export function slopePerSession(runs: readonly RunRecord[]): number | null {
  const n = runs.length;
  if (n < 3) return null;
  const meanX = (n - 1) / 2;
  const meanY = runs.reduce((sum, run) => sum + run.dcpm, 0) / n;
  let num = 0;
  let den = 0;
  runs.forEach((run, i) => {
    num += (i - meanX) * (run.dcpm - meanY);
    den += (i - meanX) ** 2;
  });
  return den > 0 ? num / den : null;
}
