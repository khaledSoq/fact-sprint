import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Delete, Square } from "lucide-react";
import {
  BAND_LABEL,
  BAND_NOTE,
  EXPECTED_SEC,
  MISS_PENALTY,
  NORM_ROWS,
  OP_LABEL,
  OP_SYMBOL,
  OPS,
  PACE_LABEL,
  PACE_ORDER,
  SCORE_CENTER,
  STABLE_ATTEMPTS,
  formatClock,
  formatSeconds,
  makeProblem,
  problemKey,
  scoreAttempts,
  weightOf,
  type Attempt,
  type Op,
  type Problem,
} from "@/lib/sprint";

const BEST_KEY = "fact-sprint-best-v1";
const CORRECT_PAUSE_MS = 200;

const PLACEHOLDER: Problem = { op: "add", a: 3, b: 4, answer: 7 };

type Phase = "ready" | "run" | "done";
type Flash = "ok" | "bad" | null;

type Best = { mfq: number; rate: number };

function readBest(): Best | null {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Best>;
    if (typeof parsed.mfq !== "number" || !Number.isFinite(parsed.mfq)) return null;
    return {
      mfq: parsed.mfq,
      rate: typeof parsed.rate === "number" ? parsed.rate : 0,
    };
  } catch {
    return null;
  }
}

function writeBest(best: Best) {
  localStorage.setItem(BEST_KEY, JSON.stringify({ ...best, at: Date.now() }));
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
  const [problem, setProblem] = useState<Problem>(PLACEHOLDER);
  const [input, setInput] = useState("");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [flash, setFlash] = useState<Flash>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [endedAt, setEndedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [best, setBest] = useState<Best | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);

  const shownAt = useRef(0);
  const locked = useRef(false);
  const pauseTimer = useRef<number | null>(null);
  const opsRef = useRef(ops);
  const problemRef = useRef(problem);
  const attemptsRef = useRef<Attempt[]>([]);
  const inputRef = useRef("");
  const holdingMiss = useRef(false);
  opsRef.current = ops;
  problemRef.current = problem;

  useEffect(() => {
    setBest(readBest());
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

  function begin() {
    const chosen = ops.length > 0 ? ops : OPS;
    clearPause();
    const first = makeProblem(chosen);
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
    const result = scoreAttempts(nextAttempts);
    const stored = readBest();
    if (!result.provisional && (stored == null || result.mfq > stored.mfq)) {
      const next = { mfq: result.mfq, rate: result.rate };
      writeBest(next);
      setBest(next);
      setIsNewBest(true);
    } else {
      setIsNewBest(false);
    }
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
    const current = problemRef.current;
    setFlash(null);
    setInput("");
    const next = makeProblem(opsRef.current, problemKey(current));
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
        best={best}
        onToggle={toggleOp}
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
      wallMs={wallMs}
      best={best}
      isNewBest={isNewBest}
      onAgain={begin}
      onSetup={() => setPhase("ready")}
    />
  );
}

function ReadyScreen({
  ops,
  best,
  onToggle,
  onStart,
}: {
  ops: Op[];
  best: Best | null;
  onToggle: (op: Op) => void;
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
        Small numbers only. It keeps going until you press stop, then scores
        speed and accuracy against how fast adults actually are.
      </p>

      <TapButton
        onTap={onStart}
        className="mt-6 h-14 w-full rounded-full bg-teal text-lg font-medium text-paper"
      >
        Start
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
          Best fluency score{" "}
          <span className="font-display text-2xl font-semibold tabular-nums">{best.mfq}</span>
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
            Addition is worth 1 point. Subtraction is {weightOf("sub").toFixed(2)},
            multiplication {weightOf("mul").toFixed(2)}, and division{" "}
            {weightOf("div").toFixed(2)}, because adults are slower at those on
            timed tests. A miss subtracts {MISS_PENALTY} of that problem's
            points, so fast guessing does not pay.
          </p>
          <p>
            {SCORE_CENTER} points a minute is the middle and shows as 100. The
            scale moves 3.5 for each point per minute, and stops at 40 and 160.
            That center sits next to Math4Speed, where 1,165 adults averaged
            about 14 correct additions a minute on paper, and about 9 a minute
            for the other three operations. A keypad is quicker than a pencil,
            and these problems stay small, so 15 is a fair typical mark. Fewer
            than {STABLE_ATTEMPTS} answers is marked a short run.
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
  wallMs,
  best,
  isNewBest,
  onAgain,
  onSetup,
}: {
  attempts: Attempt[];
  wallMs: number;
  best: Best | null;
  isNewBest: boolean;
  onAgain: () => void;
  onSetup: () => void;
}) {
  const score = scoreAttempts(attempts);
  const empty = score.attempts === 0;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-8 safe-b">
      <p className="text-xs font-semibold tracking-widest text-teal uppercase">
        {empty ? "Stopped" : isNewBest ? "New best" : "Your run"}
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
          <h1 className="mt-2 font-display text-7xl font-semibold tracking-tight text-ink tabular-nums">
            {score.mfq}
          </h1>
          <p className="mt-1 font-display text-3xl font-medium text-ink">
            {BAND_LABEL[score.band]}
          </p>
          <p className="mt-2 text-base leading-relaxed text-muted">{BAND_NOTE[score.band]}</p>
          {score.provisional ? (
            <p className="mt-3 text-sm text-miss">
              Short run. Under {STABLE_ATTEMPTS} answers, so this number is noisy.
            </p>
          ) : null}
          {!isNewBest && best ? (
            <p className="mt-2 text-sm text-muted">Best on this device: {best.mfq}</p>
          ) : null}

          <dl className="mt-8 grid grid-cols-2 gap-x-4 gap-y-5 border-y border-line py-5">
            <Stat label="Correct" value={String(score.correct)} />
            <Stat label="Misses" value={String(score.incorrect)} />
            <Stat label="Accuracy" value={`${Math.round(score.accuracy * 100)}%`} />
            <Stat
              label="Median hit"
              value={score.medianCorrectMs == null ? "—" : formatSeconds(score.medianCorrectMs)}
            />
            <Stat label="Correct / min" value={score.rawPerMin.toFixed(1)} />
            <Stat label="Points / min" value={score.rate.toFixed(1)} />
            <Stat label="Answering" value={formatClock(score.activeMs)} />
            <Stat label="On the clock" value={formatClock(wallMs)} />
            <Stat label="Best streak" value={String(score.bestStreak)} />
            <Stat label="Problems" value={String(score.attempts)} />
          </dl>

          {score.correct > 0 ? (
            <section className="mt-6">
              <h2 className="text-sm font-medium text-ink">Pace of correct answers</h2>
              <div className="mt-3 flex flex-col gap-2">
                {PACE_ORDER.map((pace) => {
                  const count = score.paces[pace];
                  const pct = Math.round((count / score.correct) * 100);
                  const strong = pace === "lightning" || pace === "fast";
                  return (
                    <div key={pace} className="flex items-center gap-3 text-sm">
                      <span className="w-24 shrink-0 text-muted">{PACE_LABEL[pace]}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                        <span
                          className={"block h-full rounded-full " + (strong ? "bg-teal" : "bg-ink")}
                          style={{ width: `${pct}%` }}
                        />
                      </span>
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
            </section>
          ) : (
            <p className="mt-6 text-sm leading-relaxed text-muted">
              No correct answers, so the rate stays on the floor. A miss costs
              half a point. {SCORE_CENTER} points a minute would be 100.
            </p>
          )}

          <p className="mt-6 text-sm leading-relaxed text-muted">
            Not an IQ score. It only says how fast and how cleanly you handled
            these small facts.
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
        Change operations
      </TapButton>
    </main>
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
