import type { UIMessage } from "ai";
import { z } from "zod";
export interface StudioThread {
  id: string;
  projectId: string;
  title: string;
  updatedAt: string;
  messages: UIMessage[];
}
const schema = z.array(
  z.object({
    id: z.string(),
    projectId: z.string(),
    title: z.string(),
    updatedAt: z.string(),
    messages: z.array(
      z.object({
        id: z.string(),
        role: z.enum(["user", "assistant", "system"]),
        parts: z.array(z.unknown()),
      }),
    ),
  }),
);
const KEY = "paz26-discussions-v1";
export function getThreads(): StudioThread[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (schema.parse(JSON.parse(raw)) as StudioThread[]) : [];
  } catch {
    return [];
  }
}
export function putThread(t: StudioThread) {
  const threads = getThreads();
  const i = threads.findIndex((x) => x.id === t.id);
  if (i >= 0) threads[i] = t;
  else threads.push(t);
  localStorage.setItem(KEY, JSON.stringify(threads));
}
export function createThread(projectId: string) {
  const t: StudioThread = {
    id: crypto.randomUUID(),
    projectId,
    title: "Nouvelle discussion",
    updatedAt: new Date().toISOString(),
    messages: [],
  };
  putThread(t);
  return t;
}
export function removeThread(id: string) {
  localStorage.setItem(KEY, JSON.stringify(getThreads().filter((t) => t.id !== id)));
}
