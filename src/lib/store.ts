import { useEffect, useState } from "react";
import type { Status } from "./types";

export interface Health {
  file: string;
  total: number;
  counts: Record<Status, number>;
  dups: number;
  avgScore: number;
  updatedAt: number;
  listeners: Set<() => void>;
}

export const health: Health = {
  file: "",
  total: 0,
  counts: { deliverable: 0, risky_soft: 0, hard_bounce: 0, invalid: 0, unchecked: 0 },
  dups: 0,
  avgScore: 0,
  updatedAt: 0,
  listeners: new Set(),
};

export function publishHealth(p: Partial<Omit<Health, "listeners" | "updatedAt">>) {
  Object.assign(health, p);
  health.updatedAt = Date.now();
  health.listeners.forEach((f) => f());
}

export function useHealth() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    health.listeners.add(l);
    return () => {
      health.listeners.delete(l);
    };
  }, []);
  return health;
}
