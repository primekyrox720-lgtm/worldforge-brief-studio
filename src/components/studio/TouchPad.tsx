import type { IzGEngineAdapter } from "@/engine-bridge/IzGAdapter";

export function TouchPad({ adapter }: { adapter: IzGEngineAdapter | null }) {
  const hold = (input: Parameters<IzGEngineAdapter["setInput"]>[0], release: Parameters<IzGEngineAdapter["setInput"]>[0]) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      adapter?.setInput(input);
    },
    onPointerUp: () => adapter?.setInput(release),
    onPointerLeave: () => adapter?.setInput(release),
  });
  const btn = "flex size-12 select-none items-center justify-center rounded-full border border-border bg-card/80 font-mono text-sm backdrop-blur-sm active:bg-primary/30";
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex items-end justify-between px-3">
      <div className="pointer-events-auto grid grid-cols-3 gap-1">
        <span />
        <button aria-label="Avancer" className={btn} {...hold({ forward: 1 }, { forward: 0 })}>▲</button>
        <span />
        <button aria-label="Gauche" className={btn} {...hold({ turn: 1 }, { turn: 0 })}>◀</button>
        <button aria-label="Reculer" className={btn} {...hold({ forward: -1 }, { forward: 0 })}>▼</button>
        <button aria-label="Droite" className={btn} {...hold({ turn: -1 }, { turn: 0 })}>▶</button>
      </div>
      <div className="pointer-events-auto flex gap-2">
        <button className={btn} {...hold({ boost: true }, { boost: false })}>⚡</button>
        <button className={btn} {...hold({ jump: true }, { jump: false })}>⤒</button>
      </div>
    </div>
  );
}
