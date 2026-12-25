import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { CleoFace, type CleoPhase } from "./Cleo";

// Only live icons subscribe. Canvas nodes and old replies don't need updates.
const Phase = createContext<CleoPhase>("idle");
const PublishPhase = createContext<((phase: CleoPhase) => void) | null>(null);

export function CleoActivityProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<CleoPhase>("idle");
  return (
    <PublishPhase.Provider value={setPhase}>
      <Phase.Provider value={phase}>{children}</Phase.Provider>
    </PublishPhase.Provider>
  );
}

export function usePublishCleoPhase(phase: CleoPhase) {
  const publish = useContext(PublishPhase);
  useLayoutEffect(() => {
    publish?.(phase);
    return () => publish?.("idle");
  }, [phase, publish]);
}

export function CleoIndicator({ size }: { size?: number }) {
  const phase = useContext(Phase);
  return <CleoFace size={size} phase={phase} />;
}
