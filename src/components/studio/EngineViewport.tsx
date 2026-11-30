import { useEffect, useRef } from "react";
import { createEngineAdapter, type IzGEngineAdapter } from "@/engine-bridge/IzGAdapter";
import { engineModules } from "@/engine-bridge/modules";

export function EngineViewport({ onAdapter, children }: { onAdapter: (a: IzGEngineAdapter | null) => void; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onAdapter);
  cb.current = onAdapter;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const adapter = createEngineAdapter(engineModules);
    adapter.mountViewport(el);
    cb.current(adapter);
    return () => {
      cb.current(null);
      adapter.dispose();
    };
  }, []);
  return (
    <div className="relative h-full min-h-[320px] w-full overflow-hidden rounded-md border border-border bg-viewport">
      <div ref={ref} className="absolute inset-0" data-testid="viewport" />
      {children}
    </div>
  );
}
