import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Delete, Square } from "lucide-react";
import {
  BAND_LABEL,
  BAND_NOTE,
  EXPECTED_SEC,
  LEVEL_LABEL,
  LEVEL_NOTE,
  LEVELS,
  MISS_PENALTY,
  MISS_TAG_LABEL,
  NO_REPEAT_WINDOW,
  NORM_ROWS,
  OP_LABEL,
  OP_SYMBOL,
  OPS,
  PACE_LABEL,
  PACE_ORDER,
  RECALL_SEC,
  SCORE_CENTER,
  STABLE_ATTEMPTS,
  analyzeRun,
  formatClock,
  formatSeconds,
  makeProblem,
  problemKey,
  problemText,
  scoreAttempts,
  weightOf,
  type Attempt,
  type Level,
  type MissTag,
  type Op,
  type Problem,
} from "@/lib/sprint";
import {
  addRun,
  bestOf,
  readHistory,
  slopePerSession,
  type Best,
  type History,
  type RunRecord,
} from "@/lib/history";

const LEVEL_KEY = "fact-sprint-level-v1";
const CORRECT_PAUSE_MS = 200;

const PLACEHOLDER: Problem = { op: "add", a: 3, b: 4, answer: 7 };

type Phase = "ready" | "run" | "done";
type Flash = "ok" | "bad" | null;

function readLevel(): Level {
  try {
    const raw = localStorage.getItem(LEVEL_KEY);
    if (raw === "easy" || raw === "medium" || raw === "hard") return raw;
  } catch {
    // Storage blocked: use the default.
  }
  return "medium";
}

function writeLevel(level: Level) {
  try {
    localStorage.setItem(LEVEL_KEY, level);
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}

/** Easy and Medium keep the 40 to 160 score. Hard has no adult norm, so it reports digits a minute. */
function hasFluencyScore(level: Level): boolean {
  return level !== "hard";
}

function streakOf(attempts: readonly Attempt[]): number {
  let streak = 0;
  for (let i = attempts.length - 1; i >= 0; i--) {
    if (!attempts[i]?.correct) break;
    streak += 1;
  }
  return streak;
}

function pushDigit(prev: string, digit: string): string {
  if (prev === "" || prev === "0") return digit;
  if (prev.length >= 3) return prev;
  return prev + digit;
}

let tapLock = false;

function TapButton({
  children,
  onTap,
  disabled,
  className,
  label,
  pressed,
}: {
  children: ReactNode;
  onTap: () => void;
  disabled?: boolean;
  className: string;
  label?: string;
  pressed?: boolean;
}) {
  function fire() {
    if (disabled || tapLock) return;
    tapLock = true;
    onTap();
    window.setTimeout(() => {
      tapLock = false;
    }, 0);
  }

  function onPointerUp(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    fire();
  }

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      className={className}
      style={{ touchAction: "manipulation" }}
      onPointerUp={onPointerUp}
      onTouchEnd={fire}
      onClick={fire}
    >
      {children}
    </button>
  );
}

export function SprintApp() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [ops, setOps] = useState<Op[]>([...OPS]);
  const [level, setLevel] = useState<Level>("medium");
  const [problem, setProblem] = useState<Problem>(PLACEHOLDER);
  const [input, setInput] = useState("");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [flash, setFlash] = useState<Flash>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [endedAt, setEndedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [history, setHistory] = useState<History>({ easy: [], medium: [], hard: [] });
  const [priorBest, setPriorBest] = useState<Best | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);

  const shownAt = useRef(0);
  const locked = useRef(false);
  const pauseTimer = useRef<number | null>(null);
  const opsRef = useRef(ops);
  const levelRef = useRef(level);
  const problemRef = useRef(problem);
  const attemptsRef = useRef<Attempt[]>([]);
  const recentRef = useRef<string[]>([]);
  const inputRef = useRef("");
  const holdingMiss = useRef(false);
  opsRef.current = ops;
  levelRef.current = level;
  problemRef.current = problem;

  useEffect(() => {
    setHistory(readHistory());
    setLevel(readLevel());
  }, []);

  useEffect(() => {
    if (phase !== "run") return;
    const id = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    return () => {
      if (pauseTimer.current != null) window.clearTimeout(pauseTimer.current);
    };
  }, []);

  function clearPause() {
    if (pauseTimer.current != null) {
      window.clearTimeout(pauseTimer.current);
      pauseTimer.current = null;
    }
  }

  function toggleOp(op: Op) {
    setOps((current) => {
      if (current.includes(op)) {
        if (current.length === 1) return current;
        return current.filter((item) => item !== op);
      }
      return [...current, op];
    });
  }

  function chooseLevel(next: Level) {
    setLevel(next);
    writeLevel(next);
  }

  function remember(p: Problem) {
    recentRef.current = [...recentRef.current, problemKey(p)].slice(-NO_REPEAT_WINDOW);
  }

  function begin() {
    const chosen = ops.length > 0 ? ops : OPS;
    clearPause();
    recentRef.current = [];
    const first = makeProblem(chosen, level);
    remember(first);
    const t = performance.now();
    locked.current = false;
    shownAt.current = t;
    attemptsRef.current = [];
    inputRef.current = "";
    holdingMiss.current = false;
    setProblem(first);
    setInput("");
    setAttempts([]);
    setFlash(null);
    setIsNewBest(false);
    setStartedAt(t);
    setNow(t);
    setEndedAt(0);
    setPhase("run");
  }

  function finish(nextAttempts: Attempt[]) {
    clearPause();
    locked.current = true;
    holdingMiss.current = false;
    setEndedAt(performance.now());
    setFlash(null);
    const runLevel = levelRef.current;
    const before = bestOf(readHistory()[runLevel], STABLE_ATTEMPTS);
    setPriorBest(before);
    if (nextAttempts.length === 0) {
      setIsNewBest(false);
      setPhase("done");
      return;
    }
    const result = scoreAttempts(nextAttempts);
    const record: RunRecord = {
      at: Date.now(),
      dcpm: result.dcpm,
      mfq: hasFluencyScore(runLevel) ? result.mfq : null,
      accuracy: result.accuracy,
      attempts: result.attempts,
    };
    setHistory(addRun(runLevel, record));
    const beat = hasFluencyScore(runLevel)
      ? before?.mfq == null || result.mfq > before.mfq
      : before == null || result.dcpm > before.dcpm;
    setIsNewBest(!result.provisional && beat);
    setPhase("done");
  }

  function stop() {
    if (phase !== "run") return;
    finish(attemptsRef.current);
  }

  function advance() {
    clearPause();
    holdingMiss.current = false;
    locked.current = false;
    inputRef.current = "";
    setFlash(null);
    setInput("");
    const next = makeProblem(opsRef.current, levelRef.current, recentRef.current);
    remember(next);
    setProblem(next);
    shownAt.current = performance.now();
  }

  function submit() {
    if (phase !== "run" || locked.current) return;
    const raw = inputRef.current;
    if (raw === "") return;
    const given = Number(raw);
    if (!Number.isInteger(given)) return;
    const current = problemRef.current;
    const attempt: Attempt = {
      problem: current,
      given,
      correct: given === current.answer,
      ms: Math.max(0, performance.now() - shownAt.current),
    };
    const nextAttempts = [...attemptsRef.current, attempt];
    attemptsRef.current = nextAttempts;
    setAttempts(nextAttempts);
    setFlash(attempt.correct ? "ok" : "bad");
    locked.current = true;
    clearPause();
    if (!attempt.correct) {
      holdingMiss.current = true;
      return;
    }
    pauseTimer.current = window.setTimeout(() => {
      pauseTimer.current = null;
      advance();
    }, CORRECT_PAUSE_MS);
  }

  function nextAfterMiss() {
    if (!holdingMiss.current) return;
    advance();
  }

  function typeDigit(digit: string) {
    if (phase !== "run" || locked.current) return;
    const next = pushDigit(inputRef.current, digit);
    inputRef.current = next;
    setInput(next);
  }

  function backspace() {
    if (phase !== "run" || locked.current) return;
    const next = inputRef.current.slice(0, -1);
    inputRef.current = next;
    setInput(next);
  }

  const api = useRef({ submit, backspace, typeDigit, stop, nextAfterMiss });
  api.current = { submit, backspace, typeDigit, stop, nextAfterMiss };

  useEffect(() => {
    if (phase !== "run") return;
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key >= "0" && event.key <= "9") {
        event.preventDefault();
        api.current.typeDigit(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        api.current.backspace();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (holdingMiss.current) api.current.nextAfterMiss();
        else api.current.submit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        api.current.stop();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  const wallMs =
    phase === "run"
      ? Math.max(0, now - startedAt)
      : phase === "done"
        ? Math.max(0, endedAt - startedAt)
        : 0;

  if (phase === "ready") {
    return (
      <ReadyScreen
        ops={ops}
        level={level}
        best={bestOf(history[level], STABLE_ATTEMPTS)}
        onToggle={toggleOp}
        onLevel={chooseLevel}
        onStart={begin}
      />
    );
  }

  if (phase === "run") {
    return (
      <RunScreen
        problem={problem}
        input={input}
        flash={flash}
        wallMs={wallMs}
        correct={attempts.filter((item) => item.correct).length}
        misses={attempts.filter((item) => !item.correct).length}
        streak={streakOf(attempts)}
        onDigit={typeDigit}
        onBackspace={backspace}
        onSubmit={submit}
        onNext={nextAfterMiss}
        onStop={stop}
      />
    );
  }

  return (
    <DoneScreen
      attempts={attempts}
      level={level}
      wallMs={wallMs}
      priorBest={priorBest}
      runs={history[level]}
      isNewBest={isNewBest}
      onAgain={begin}
      onSetup={() => setPhase("ready")}
    />
  );
}

function ReadyScreen({
  ops,
  level,
  best,
  onToggle,
  onLevel,
  onStart,
}: {
  ops: Op[];
  level: Level;
  best: Best | null;
  onToggle: (op: Op) => void;
  onLevel: (level: Level) => void;
  onStart: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-8 safe-b">
      <p className="text-xs font-semibold tracking-widest text-teal uppercase">
        Mental math
      </p>
      <h1 className="mt-2 font-display text-5xl font-semibold tracking-tight text-ink">
        Fact Sprint
      </h1>
      <p className="mt-3 text-base leading-relaxed text-muted">
        Add, subtract, multiply and divide. It keeps going until you press stop,
        then scores speed and accuracy and shows where the time and the misses went.
      </p>

      <div
        role="radiogroup"
        aria-label="Level"
        className="mt-6 grid grid-cols-3 gap-1 rounded-full bg-paper p-1 ring-1 ring-line"
      >
        {LEVELS.map((item) => {
          const on = item === level;
          return (
            <TapButton
              key={item}
              label={LEVEL_LABEL[item]}
              pressed={on}
              onTap={() => onLevel(item)}
              className={
                "min-h-11 rounded-full text-sm font-medium " +
                (on ? "bg-ink text-paper" : "text-ink")
              }
            >
              {LEVEL_LABEL[item]}
            </TapButton>
          );
        })}
      </div>
      <p className="mt-2 text-sm leading-snug text-muted">{LEVEL_NOTE[level]}</p>

      <TapButton
        onTap={onStart}
        className="mt-6 h-14 w-full rounded-full bg-teal text-lg font-medium text-paper"
      >
        Start {LEVEL_LABEL[level]}
      </TapButton>
      <p className="mt-2 text-sm text-muted">One try each. A wrong answer stays until you tap Next.</p>

      <div className="mt-8 flex flex-wrap gap-2">
        {OPS.map((op) => {
          const on = ops.includes(op);
          return (
            <TapButton
              key={op}
              label={OP_LABEL[op]}
              pressed={on}
              onTap={() => onToggle(op)}
              className={
                "min-h-11 rounded-full px-3 py-2 text-sm font-medium " +
                (on ? "bg-ink text-paper" : "bg-paper text-ink ring-1 ring-line")
              }
            >
              {OP_SYMBOL[op]} {OP_LABEL[op]}
            </TapButton>
          );
        })}
      </div>

      {best ? (
        <p className="mt-4 text-sm text-ink">
          {LEVEL_LABEL[level]} best{" "}
          <span className="font-display text-2xl font-semibold tabular-nums">
            {best.mfq != null ? best.mfq : best.dcpm.toFixed(0)}
          </span>
          {best.mfq != null ? null : <span className="text-muted"> digits a minute</span>}
        </p>
      ) : null}

      <ul className="mt-8 divide-y divide-line border-y border-line">
        {NORM_ROWS.map((row) => (
          <li key={row.label} className="flex items-baseline justify-between gap-4 py-3">
            <div>
              <p className="text-sm font-medium text-ink">{row.label}</p>
              <p className="mt-0.5 text-sm leading-snug text-muted">{row.detail}</p>
            </div>
            <p className="shrink-0 font-display text-2xl font-medium text-ink tabular-nums">
              {row.value}
            </p>
          </li>
        ))}
      </ul>

      <details className="mt-6 mb-8">
        <summary className="cursor-pointer text-sm font-medium text-ink">
          How the score is built
        </summary>
        <div className="mt-3 flex flex-col gap-3 text-sm leading-relaxed text-muted">
          <p>
            Only finished problems count. Thinking time counts. The short pause
            after you submit does not, so reading a wrong answer is free.
          </p>
          <p>
            Digits a minute is the measure school math fluency tests use. Every
            digit in the right place counts, so 56 typed for 54 still earns
            the tens digit. Burns, VanDerHeyden and Jiban (2006) put the
            learning range at 14 to 31 digits a minute for grades 2 and 3, and
            24 to 49 for grades 4 and 5.
          </p>
          <p>
            Easy and Medium also get a fluency score. Addition is worth 1
            point. Subtraction is {weightOf("sub").toFixed(2)}, multiplication{" "}
            {weightOf("mul").toFixed(2)}, and division {weightOf("div").toFixed(2)},
            because adults are slower at those on timed tests. A miss subtracts{" "}
            {MISS_PENALTY} of that problem's points, so fast guessing does not pay.
          </p>
          <p>
            {SCORE_CENTER} points a minute is the middle and shows as 100. The
            scale moves 3.5 for each point per minute, and stops at 40 and 160.
            That center sits next to Math4Speed, where 1,165 adults averaged
            about 14 correct additions a minute on paper, and about 9 a minute
            for the other three operations. Those norms are for single-digit
            facts, so Medium scores lower than Easy at the same effort. Hard has
            no adult norm, so it reports digits a minute only. Fewer than{" "}
            {STABLE_ATTEMPTS} answers is marked a short run.
          </p>
          <p>
            The recall check counts correct answers given within {RECALL_SEC}{" "}
            seconds, the usual research cutoff for a fact that is remembered
            rather than worked out. Speed per minute alone can hide slow facts
            (Hasselbring and Bagley, 2006), and {RECALL_SEC} seconds can still
            let some worked-out answers through (Bajwa, 2013).
          </p>
          <p>
            This is not an IQ score. Arithmetic speed moves a lot with practice.
            Training that makes calculation faster has not been shown to raise
            IQ-type test scores.
          </p>
          <p>
            Pace tags compare your correct answers with a typical phone time:
            about {EXPECTED_SEC.add}s to add, {EXPECTED_SEC.sub}s to subtract,{" "}
            {EXPECTED_SEC.mul}s to multiply, and {EXPECTED_SEC.div}s to divide.
            Lightning is under half of that. Slow is more than double.
          </p>
        </div>
      </details>
    </main>
  );
}

function RunScreen({
  problem,
  input,
  flash,
  wallMs,
  correct,
  misses,
  streak,
  onDigit,
  onBackspace,
  onSubmit,
  onNext,
  onStop,
}: {
  problem: Problem;
  input: string;
  flash: Flash;
  wallMs: number;
  correct: number;
  misses: number;
  streak: number;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onSubmit: () => void;
  onNext: () => void;
  onStop: () => void;
}) {
  const showingMiss = flash === "bad";
  const answerTone =
    flash === "ok" ? "border-teal text-teal" : showingMiss ? "border-miss text-miss" : "border-ink text-ink";

  return (
    <main className="mx-auto flex h-dvh w-full max-w-md flex-col px-4 pt-4 safe-b">
      <header className="flex shrink-0 items-center gap-3">
        <p className="min-w-0 flex-1 font-display text-4xl font-semibold text-ink tabular-nums">
          {formatClock(wallMs)}
        </p>
        <TapButton
          onTap={onStop}
          className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-4 text-sm font-medium text-paper"
        >
          <Square className="size-3.5 fill-current" aria-hidden="true" />
          Stop
        </TapButton>
      </header>
      <p className="mt-1 shrink-0 text-sm text-muted">
        {correct} correct · {misses} miss{misses === 1 ? "" : "es"}
        {streak >= 3 ? <span className="text-teal"> · {streak} in a row</span> : null}
      </p>

      <section className="flex min-h-0 flex-1 flex-col items-center justify-center">
        <h1 className="font-display text-6xl font-semibold tracking-tight text-ink">
          <span className="sr-only">
            {showingMiss
              ? `Incorrect. The answer is ${problem.answer}.`
              : `What is ${problem.a} ${OP_LABEL[problem.op]} ${problem.b}?`}
          </span>
          <span aria-hidden="true" className="tabular-nums">
            {problem.a}
            <span className="mx-2 text-teal">{OP_SYMBOL[problem.op]}</span>
            {problem.b}
          </span>
        </h1>
        <div
          className={
            "mt-6 flex h-16 w-36 items-center justify-center border-b-2 font-display text-5xl tabular-nums motion-safe:transition-colors " +
            answerTone +
            (showingMiss ? " line-through" : "")
          }
          aria-hidden="true"
        >
          {input}
        </div>
        <div className="mt-3 flex h-20 flex-col items-center justify-center" aria-hidden="true">
          {showingMiss ? (
            <>
              <p className="text-sm font-medium text-miss">Correct answer</p>
              <p className="font-display text-5xl font-semibold text-ink tabular-nums">
                {problem.answer}
              </p>
            </>
          ) : null}
        </div>
      </section>

      <div className="grid shrink-0 grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
          <Key key={digit} disabled={showingMiss} onClick={() => onDigit(digit)}>
            {digit}
          </Key>
        ))}
        <Key label="Delete" disabled={showingMiss} onClick={onBackspace}>
          <Delete className="size-6" aria-hidden="true" />
        </Key>
        <Key disabled={showingMiss} onClick={() => onDigit("0")}>
          0
        </Key>
        <TapButton
          onTap={showingMiss ? onNext : onSubmit}
          disabled={flash === "ok"}
          className={
            "h-16 rounded-2xl bg-teal text-lg font-medium text-paper disabled:opacity-40 " +
            (!showingMiss && input === "" ? "opacity-40" : "")
          }
        >
          {showingMiss ? "Next" : "Go"}
        </TapButton>
      </div>
      <p className="mt-2 hidden text-center text-xs text-muted md:block">
        Type, then Enter. After a miss, Next or Enter continues. Escape stops.
      </p>
    </main>
  );
}

function Key({
  children,
  onClick,
  label,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <TapButton
      label={label}
      disabled={disabled}
      onTap={onClick}
      className="h-16 rounded-2xl bg-paper font-display text-3xl font-medium text-ink ring-1 ring-line disabled:opacity-40"
    >
      {children}
    </TapButton>
  );
}

function DoneScreen({
  attempts,
  level,
  wallMs,
  priorBest,
  runs,
  isNewBest,
  onAgain,
  onSetup,
}: {
  attempts: Attempt[];
  level: Level;
  wallMs: number;
  priorBest: Best | null;
  runs: RunRecord[];
  isNewBest: boolean;
  onAgain: () => void;
  onSetup: () => void;
}) {
  const score = scoreAttempts(attempts);
  const analysis = analyzeRun(attempts);
  const empty = score.attempts === 0;
  const scored = hasFluencyScore(level);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-8 safe-b">
      <p className="text-xs font-semibold tracking-widest text-teal uppercase">
        {LEVEL_LABEL[level]} · {empty ? "Stopped" : isNewBest ? "New best" : "Your run"}
      </p>

      {empty ? (
        <>
          <h1 className="mt-2 font-display text-5xl font-semibold tracking-tight text-ink">
            No answers yet
          </h1>
          <p className="mt-3 text-base leading-relaxed text-muted">
            The clock ran {formatClock(wallMs)}, but nothing was submitted, so
            there is no score.
          </p>
        </>
      ) : (
        <>
          {scored ? (
            <>
              <h1 className="mt-2 font-display text-7xl font-semibold tracking-tight text-ink tabular-nums">
                {score.mfq}
              </h1>
              <p className="mt-1 font-display text-3xl font-medium text-ink">
                {BAND_LABEL[score.band]}
              </p>
              <p className="mt-2 text-base leading-relaxed text-muted">{BAND_NOTE[score.band]}</p>
            </>
          ) : (
            <>
              <h1 className="mt-2 font-display text-7xl font-semibold tracking-tight text-ink tabular-nums">
                {score.dcpm.toFixed(0)}
              </h1>
              <p className="mt-1 font-display text-3xl font-medium text-ink">Digits a minute</p>
              <p className="mt-2 text-base leading-relaxed text-muted">
                Hard problems have no adult norm, so this is measured against
                your own runs.
              </p>
            </>
          )}
          {score.provisional ? (
            <p className="mt-3 text-sm text-miss">
              Short run. Under {STABLE_ATTEMPTS} answers, so this number is noisy
              and does not count as a best.
            </p>
          ) : null}
          {!isNewBest && priorBest ? (
            <p className="mt-2 text-sm text-muted">
              {LEVEL_LABEL[level]} best on this device:{" "}
              {scored && priorBest.mfq != null
                ? priorBest.mfq
                : `${priorBest.dcpm.toFixed(0)} digits a minute`}
            </p>
          ) : null}

          <dl className="mt-8 grid grid-cols-2 gap-x-4 gap-y-5 border-y border-line py-5">
            <Stat label="Correct" value={String(score.correct)} />
            <Stat label="Misses" value={String(score.incorrect)} />
            <Stat label="Accuracy" value={`${Math.round(score.accuracy * 100)}%`} />
            <Stat
              label="Median hit"
              value={score.medianCorrectMs == null ? "n/a" : formatSeconds(score.medianCorrectMs)}
            />
            <Stat label="Digits / min" value={score.dcpm.toFixed(1)} />
            <Stat label="Correct / min" value={score.rawPerMin.toFixed(1)} />
            {scored ? <Stat label="Points / min" value={score.rate.toFixed(1)} /> : null}
            <Stat label="Best streak" value={String(score.bestStreak)} />
            <Stat label="Answering" value={formatClock(score.activeMs)} />
            <Stat label="On the clock" value={formatClock(wallMs)} />
          </dl>

          <OpTable analysis={analysis} />

          {scored && score.correct > 0 ? (
            <Section title="Recall check">
              <p className="text-sm text-ink">
                <span className="font-display text-2xl font-medium tabular-nums">
                  {Math.round(analysis.recallShare * 100)}%
                </span>{" "}
                of correct answers came within {RECALL_SEC}s ({analysis.recalled} of{" "}
                {score.correct}).
              </p>
              <Bar share={analysis.recallShare} strong />
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Under {RECALL_SEC}s usually means the fact was remembered, not
                worked out. A high rate a minute with a low share here means
                speed is coming from quick working, not recall.
              </p>
            </Section>
          ) : null}

          {analysis.misses.length > 0 ? <MissList analysis={analysis} /> : null}

          {analysis.slowest.length > 0 ? (
            <Section title="Slowest correct answers">
              <ul className="divide-y divide-line">
                {analysis.slowest.map((item, i) => (
                  <li
                    key={`${problemKey(item.problem)}-${i}`}
                    className="flex items-baseline justify-between py-2 text-sm"
                  >
                    <span className="font-display text-lg text-ink tabular-nums">
                      {problemText(item.problem)} = {item.problem.answer}
                    </span>
                    <span className="text-muted tabular-nums">{formatSeconds(item.ms)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                These are the ones to practise next.
              </p>
            </Section>
          ) : null}

          {analysis.halves ? (
            <Section title="First half and second half">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Stat label="Digits / min, first" value={analysis.halves.first.dcpm.toFixed(1)} />
                <Stat label="Digits / min, second" value={analysis.halves.second.dcpm.toFixed(1)} />
                <Stat
                  label="Accuracy, first"
                  value={`${Math.round(analysis.halves.first.accuracy * 100)}%`}
                />
                <Stat
                  label="Accuracy, second"
                  value={`${Math.round(analysis.halves.second.accuracy * 100)}%`}
                />
              </dl>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {halfNote(analysis.halves.first.dcpm, analysis.halves.second.dcpm)}
              </p>
            </Section>
          ) : null}

          {scored && score.correct > 0 ? (
            <Section title="Pace of correct answers">
              <div className="flex flex-col gap-2">
                {PACE_ORDER.map((pace) => {
                  const count = score.paces[pace];
                  const strong = pace === "lightning" || pace === "fast";
                  return (
                    <div key={pace} className="flex items-center gap-3 text-sm">
                      <span className="w-24 shrink-0 text-muted">{PACE_LABEL[pace]}</span>
                      <Bar share={count / score.correct} strong={strong} inline />
                      <span className="w-6 text-right text-ink tabular-nums">{count}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Normal is around {EXPECTED_SEC.add}s for addition and up to{" "}
                {EXPECTED_SEC.div}s for division. {SCORE_CENTER} points a minute
                is a score of 100. Yours was {score.rate.toFixed(1)}.
              </p>
            </Section>
          ) : null}

          <Trend runs={runs} level={level} />

          <p className="mt-6 text-sm leading-relaxed text-muted">
            Not an IQ score. It only says how fast and how cleanly you handled
            these problems.
          </p>
        </>
      )}

      <TapButton
        onTap={onAgain}
        className="mt-8 h-14 w-full rounded-full bg-teal text-lg font-medium text-paper"
      >
        Go again
      </TapButton>
      <TapButton
        onTap={onSetup}
        className="mt-2 mb-8 h-12 w-full rounded-full text-sm font-medium text-ink"
      >
        Change level or operations
      </TapButton>
    </main>
  );
}

function halfNote(first: number, second: number): string {
  if (first <= 0) return "Not enough correct digits in the first half to compare.";
  const change = (second - first) / first;
  if (change > 0.1) return `You sped up by ${Math.round(change * 100)}% in the second half.`;
  if (change < -0.1) return `You slowed by ${Math.round(-change * 100)}% in the second half.`;
  return "Your pace held steady through the run.";
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-sm font-medium text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Bar({ share, strong, inline }: { share: number; strong?: boolean; inline?: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(share * 100)));
  return (
    <span
      className={
        "block h-2 overflow-hidden rounded-full bg-line " + (inline ? "flex-1" : "mt-2 w-full")
      }
    >
      <span
        className={"block h-full rounded-full " + (strong ? "bg-teal" : "bg-ink")}
        style={{ width: `${pct}%` }}
      />
    </span>
  );
}

function OpTable({ analysis }: { analysis: ReturnType<typeof analyzeRun> }) {
  if (analysis.byOp.length === 0) return null;
  return (
    <Section title="By operation">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal" scope="col">
                Op
              </th>
              <th className="py-1 pr-2 text-right font-normal" scope="col">
                Tries
              </th>
              <th className="py-1 pr-2 text-right font-normal" scope="col">
                Right
              </th>
              <th className="py-1 pr-2 text-right font-normal" scope="col">
                Median
              </th>
              <th className="py-1 text-right font-normal" scope="col">
                Digits/min
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line text-ink">
            {analysis.byOp.map((row) => (
              <tr key={row.op}>
                <th className="py-2 pr-2 font-medium" scope="row">
                  <span className="text-teal">{OP_SYMBOL[row.op]}</span> {OP_LABEL[row.op]}
                </th>
                <td className="py-2 pr-2 text-right">{row.attempts}</td>
                <td className="py-2 pr-2 text-right">{Math.round(row.accuracy * 100)}%</td>
                <td className="py-2 pr-2 text-right">
                  {row.medianCorrectMs == null ? "n/a" : formatSeconds(row.medianCorrectMs)}
                </td>
                <td className="py-2 text-right">{row.dcpm.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {analysis.byOp.length > 1 ? (
        <p className="mt-2 text-sm leading-relaxed text-muted">{weakestNote(analysis)}</p>
      ) : null}
    </Section>
  );
}

function weakestNote(analysis: ReturnType<typeof analyzeRun>): string {
  // Compare by median time, not digits a minute: longer answers earn more
  // digits, which would make multiplication look faster than division.
  const rows = analysis.byOp.filter((row) => row.attempts >= 3 && row.medianCorrectMs != null);
  if (rows.length < 2) return "Answer a few more of each operation to compare them.";
  const slowest = [...rows].sort((x, y) => (y.medianCorrectMs ?? 0) - (x.medianCorrectMs ?? 0))[0];
  const leastAccurate = [...rows].sort((x, y) => x.accuracy - y.accuracy)[0];
  if (!slowest || !leastAccurate) return "";
  if (slowest.op === leastAccurate.op && leastAccurate.accuracy < 1) {
    return `${OP_LABEL[slowest.op]} is both your slowest and least accurate. Start practice there.`;
  }
  const accuracyPart =
    leastAccurate.accuracy < 1
      ? ` Most misses per try: ${OP_LABEL[leastAccurate.op].toLowerCase()}.`
      : "";
  return `Slowest by median time: ${OP_LABEL[slowest.op].toLowerCase()}.${accuracyPart}`;
}

function MissList({ analysis }: { analysis: ReturnType<typeof analyzeRun> }) {
  const tags = (Object.keys(analysis.tagCounts) as MissTag[]).filter(
    (tag) => analysis.tagCounts[tag] > 0,
  );
  return (
    <Section title="Missed">
      <ul className="divide-y divide-line">
        {analysis.misses.map(({ attempt, tag }, i) => (
          <li key={`${problemKey(attempt.problem)}-${i}`} className="py-2 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-display text-lg text-ink tabular-nums">
                {problemText(attempt.problem)} = {attempt.problem.answer}
              </span>
              <span className="text-miss tabular-nums">you: {attempt.given}</span>
            </div>
            <p className="text-muted">{MISS_TAG_LABEL[tag]}</p>
          </li>
        ))}
      </ul>
      {tags.length > 1 ? (
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {tags.map((tag) => `${MISS_TAG_LABEL[tag]}: ${analysis.tagCounts[tag]}`).join(". ")}.
        </p>
      ) : null}
    </Section>
  );
}

function Trend({ runs, level }: { runs: RunRecord[]; level: Level }) {
  if (runs.length < 2) {
    return (
      <Section title={`${LEVEL_LABEL[level]} history`}>
        <p className="text-sm leading-relaxed text-muted">
          Your trend shows here after two {LEVEL_LABEL[level]} runs.
        </p>
      </Section>
    );
  }
  const values = runs.map((run) => run.dcpm);
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const w = 200;
  const h = 56;
  const pad = 4;
  const points = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return [x, y] as const;
  });
  const slope = slopePerSession(runs);
  return (
    <Section title={`${LEVEL_LABEL[level]} history`}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-16 w-full text-teal"
        role="img"
        aria-label={`Digits a minute over your last ${runs.length} runs`}
        preserveAspectRatio="none"
      >
        <polyline
          points={points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      </svg>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Digits a minute over your last {runs.length} runs, from{" "}
        {values[0]?.toFixed(0)} to {values[values.length - 1]?.toFixed(0)}.
        {slope != null
          ? ` Trend: ${slope >= 0 ? "+" : ""}${slope.toFixed(1)} a run. Children in short daily practice programs gain about 1.6 a session on average (Solomon and others, 2020).`
          : ""}
      </p>
    </Section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-display text-2xl font-medium text-ink tabular-nums">{value}</dd>
    </div>
  );
}
