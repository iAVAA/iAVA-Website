import { useCallback, useEffect, useRef, useState } from "react";
import { nextRound, points, type Round } from "@/lib/games/guess";
import { readBest, saveBest } from "@/lib/games/storage";

const ROUND_MS = 9000;
const LIVES = 3;

interface Labels {
  score: string;
  best: string;
  over: string;
  restart: string;
  help: string;
  right: string;
  wrong: string;
}

type Feedback = { ok: boolean; answer: string; pick: string } | null;

export default function GuessGame({ labels }: { labels: Labels }) {
  const [round, setRound] = useState<Round>(() => nextRound(Math.random).round);
  const recent = useRef<number[]>([]);
  const [scoreValue, setScore] = useState(0);
  const [lives, setLives] = useState(LIVES);
  const [best, setBest] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [deadline, setDeadline] = useState(() => performance.now() + ROUND_MS);
  const [now, setNow] = useState(() => performance.now());
  const over = lives <= 0;

  useEffect(() => setBest(readBest("guess")), []);

  const advance = useCallback(() => {
    const { round: r, index } = nextRound(Math.random, recent.current);
    recent.current = [...recent.current.slice(-6), index];
    setRound(r);
    setFeedback(null);
    setDeadline(performance.now() + ROUND_MS);
  }, []);

  const answer = useCallback(
    (pick: string) => {
      if (feedback || over) return;
      const ok = pick === round.snippet.lang;
      setFeedback({ ok, answer: round.snippet.lang, pick });
      if (ok) setScore((s) => s + points(deadline - performance.now(), ROUND_MS));
      else setLives((l) => l - 1);
      setTimeout(advance, ok ? 700 : 1300);
    },
    [feedback, over, round, deadline, advance],
  );

  useEffect(() => {
    if (feedback || over) return;
    let raf = 0;
    const loop = () => {
      const t = performance.now();
      setNow(t);
      if (t >= deadline) answer("");
      else raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [deadline, feedback, over, answer]);

  useEffect(() => {
    if (over) setBest(saveBest("guess", scoreValue));
  }, [over, scoreValue]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= 4) answer(round.options[n - 1] ?? "");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [round, answer]);

  const restart = () => {
    setScore(0);
    setLives(LIVES);
    advance();
  };

  const left = Math.max(0, deadline - now) / ROUND_MS;

  return (
    <div className="flex h-full flex-col p-5">
      <div className="flex items-start justify-between">
        <p className="display text-5xl tabular-nums">{scoreValue}</p>
        <div className="text-right text-sm text-dust">
          <p>
            {labels.best} <span className="tabular-nums text-key">{best}</span>
          </p>
          <p className="mt-1 flex justify-end gap-1">
            <span className="sr-only">{`${lives} / ${LIVES}`}</span>
            {Array.from({ length: LIVES }, (_, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length list
                key={i}
                className={`inline-block size-2 rounded-full ${i < lives ? "bg-tally" : "bg-line"}`}
              />
            ))}
          </p>
        </div>
      </div>

      {over ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
          <p className="text-xl font-semibold">{labels.over}</p>
          <button type="button" className="btn btn-key" onClick={restart}>
            {labels.restart}
          </button>
        </div>
      ) : (
        <>
          <div className="mt-4 h-1 overflow-hidden rounded-full bg-line">
            <div
              className="h-full origin-left bg-silver"
              style={{ transform: `scaleX(${feedback ? 0 : left})` }}
            />
          </div>
          <pre className="mt-4 min-h-0 flex-1 overflow-auto rounded-xl bg-backdrop-deep p-4 text-[0.8rem] leading-relaxed text-key/90">
            <code>{round.snippet.code}</code>
          </pre>
          <fieldset className="mt-4 grid grid-cols-2 gap-2">
            <legend className="sr-only">{labels.help}</legend>
            {round.options.map((o, i) => {
              const state =
                feedback && o === feedback.answer
                  ? "right"
                  : feedback && o === feedback.pick
                    ? "wrong"
                    : "";
              return (
                <button
                  key={o}
                  type="button"
                  onClick={() => answer(o)}
                  disabled={!!feedback}
                  data-state={state}
                  className="guess-opt flex min-h-12 items-center gap-3 rounded-xl px-4 text-left font-medium ring-1 ring-line transition-colors"
                >
                  <span className="condensed text-xs text-dust">{i + 1}</span>
                  {o}
                </button>
              );
            })}
          </fieldset>
          <p className="mt-3 h-5 text-sm text-dust" aria-live="polite">
            {feedback ? (feedback.ok ? labels.right : `${labels.wrong} ${feedback.answer}`) : ""}
          </p>
        </>
      )}
    </div>
  );
}
