import { type ComponentType, lazy, Suspense, useState } from "react";

const games = {
  stack: lazy(() => import("./StackGame")),
  guess: lazy(() => import("./GuessGame")),
} as const;

interface Props {
  game: keyof typeof games;
  title: string;
  description: string;
  help: string;
  play: string;
  labels: Record<string, string>;
}

export default function GameCard({ game, title, description, help, play, labels }: Props) {
  const [on, setOn] = useState(false);
  const Game = games[game] as unknown as ComponentType<{ labels: Record<string, string> }>;
  return (
    <article className="game-card relative flex flex-col overflow-hidden rounded-3xl bg-backdrop ring-1 ring-line">
      <div className="relative aspect-[4/5] sm:aspect-square">
        {on ? (
          <Suspense fallback={<div className="grid h-full place-items-center text-dust">…</div>}>
            <Game labels={{ ...labels, help }} />
          </Suspense>
        ) : (
          <button
            type="button"
            onClick={() => setOn(true)}
            className="game-cover group absolute inset-0 flex flex-col justify-end p-6 text-left"
            aria-label={`${play}: ${title}`}
          >
            <span className="game-art" aria-hidden="true" data-game={game} />
            <span className="relative">
              <span className="btn btn-key pointer-events-none">
                <GamepadIcon />
                {play}
              </span>
            </span>
          </button>
        )}
      </div>
      <div className="border-t border-line p-6">
        <h3 className="text-xl font-semibold [font-stretch:115%]">{title}</h3>
        <p className="mt-2 text-dust">{description}</p>
        <p className="mt-3 text-sm text-dust/80">{help}</p>
      </div>
    </article>
  );
}

function GamepadIcon() {
  return (
    <span className="icon icon-gamepad-2" aria-hidden="true">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <title>Gamepad</title>
        <line x1="6" x2="10" y1="11" y2="11" />
        <line x1="8" x2="8" y1="9" y2="13" />
        <line x1="15" x2="15.01" y1="12" y2="12" />
        <line x1="18" x2="18.01" y1="10" y2="10" />
        <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z" />
      </svg>
    </span>
  );
}
