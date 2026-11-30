import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { UIMessage, ChatStatus } from "ai";
import { Boxes, ArrowLeft, Plus, Trash2, Check, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputSubmit,
} from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Tool, ToolHeader, ToolContent, ToolInput } from "@/components/ai-elements/tool";
import {
  createThread,
  getThreads,
  putThread,
  removeThread,
  type StudioThread,
} from "@/lib/studio/chat-history";
import { chatResultSchema, partialReply, type AIAction } from "@/lib/studio/chat-contract";
import { loadProject } from "@/lib/studio/local-projects";
import { allAssets, useStudio, saveCurrentProject, startAutosave } from "@/store/studio";
import { applyChanges } from "@/engine-bridge/blueprint";
interface Proposal {
  actions: AIAction[];
  searchQuery: string | null;
  applied: boolean;
}
const textOf = (m: UIMessage) =>
  m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
export function StudioChat({ threadId }: { threadId: string }) {
  const [thread, setThread] = useState<StudioThread | null>(null);
  const [threads, setThreads] = useState<StudioThread[]>([]);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<ChatStatus>("ready");
  const [error, setError] = useState("");
  const [proposals, setProposals] = useState<Record<string, Proposal>>({});
  const textarea = useRef<HTMLTextAreaElement>(null);
  const abort = useRef<AbortController | null>(null);
  const current = useRef<StudioThread | null>(null);
  const navigate = useNavigate();
  const bp = useStudio((s) => s.blueprint);
  useEffect(() => {
    let live = true;
    const t = getThreads().find((t) => t.id === threadId);
    if (!t) {
      setError("Discussion introuvable sur cet appareil.");
      return;
    }
    setThread(t);
    current.current = t;
    setMessages(t.messages);
    setThreads(getThreads().filter((x) => x.projectId === t.projectId));
    void loadProject(t.projectId)
      .then((p) => {
        if (live) useStudio.getState().restore(p);
      })
      .catch(() => {
        if (live) setError("Le projet associé n’existe plus sur cet appareil.");
      });
    textarea.current?.focus();
    return () => {
      live = false;
      abort.current?.abort();
    };
  }, [threadId]);
  useEffect(() => startAutosave(() => toast.error("Sauvegarde du projet impossible")), []);
  const persist = (ms: UIMessage[]) => {
    const t = current.current;
    if (!t) return;
    const first = ms.find((m) => m.role === "user");
    const next = {
      ...t,
      messages: ms,
      title: first ? textOf(first).slice(0, 50) : t.title,
      updatedAt: new Date().toISOString(),
    };
    current.current = next;
    setThread(next);
    try {
      putThread(next);
      setThreads(getThreads().filter((x) => x.projectId === next.projectId));
    } catch {
      toast.error("Historique non sauvegardé : stockage du navigateur plein.");
    }
  };
  const send = async (text: string) => {
    if (!thread || !bp || !text.trim() || status === "streaming" || status === "submitted") return;
    setInput("");
    setError("");
    const user: UIMessage = {
      id: crypto.randomUUID(),
      role: "user",
      parts: [{ type: "text", text: text.trim() }],
    };
    const base = [...messages, user];
    setMessages(base);
    persist(base);
    setStatus("submitted");
    textarea.current?.focus();
    const c = new AbortController();
    abort.current = c;
    const id = crypto.randomUUID();
    let raw = "";
    let reply = "";
    let completed = false;
    try {
      const intentions = getThreads()
        .filter((t) => t.projectId === thread.projectId)
        .flatMap((t) => t.messages.filter((m) => m.role === "user").map(textOf))
        .slice(-40)
        .join("\n")
        .slice(-16000);
      const context = JSON.stringify({
        name: bp.name,
        brief: bp.brief,
        assets: allAssets(bp).map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          status: a.status,
          params: a.params,
          hasModel: !!a.glbUrl,
        })),
        instances: useStudio.getState().instances,
      }).slice(0, 80000);
      const response = await fetch("/api/public/studio-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: base
            .filter((m) => m.role !== "system")
            .slice(-30)
            .map((m) => ({ role: m.role, text: textOf(m).slice(0, 12000) })),
          context,
          intentions,
        }),
        signal: c.signal,
      });
      if (!response.ok || !response.body) throw new Error("La discussion IA est indisponible.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      while (true) {
        const r = await reader.read();
        if (r.done) break;
        pending += decoder.decode(r.value, { stream: true });
        const frames = pending.split("\n\n");
        pending = frames.pop() ?? "";
        for (const frame of frames) {
          const line = frame.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const event = JSON.parse(line.slice(6)) as {
            type: string;
            text?: string;
            result?: unknown;
            message?: string;
          };
          if (event.type === "error") throw new Error(event.message ?? "Réponse interrompue");
          if (event.type === "delta") {
            raw += event.text ?? "";
            reply = partialReply(raw);
            setStatus("streaming");
            setMessages([
              ...base,
              { id, role: "assistant", parts: [{ type: "text", text: reply }] },
            ]);
          }
          if (event.type === "done") {
            const result = chatResultSchema.parse(event.result);
            reply = result.reply;
            const proposal = {
              actions: result.actions,
              searchQuery: result.searchQuery,
              applied: false,
            };
            setProposals((p) => ({ ...p, [id]: proposal }));
            const final: UIMessage = {
              id,
              role: "assistant",
              parts: [
                { type: "text", text: reply },
                ...(result.actions.length || result.searchQuery
                  ? [
                      {
                        type: "dynamic-tool" as const,
                        toolName: "studio-proposal",
                        toolCallId: id,
                        state: "output-available" as const,
                        input: result.actions,
                        output: proposal,
                      },
                    ]
                  : []),
              ],
            };
            const next = [...base, final];
            setMessages(next);
            persist(next);
            completed = true;
          }
        }
      }
      if (!completed) throw new Error("Réponse incomplète — aucun changement appliqué.");
      setStatus("ready");
    } catch (e) {
      if (c.signal.aborted) {
        setStatus("ready");
        if (reply) {
          const next = [
            ...base,
            {
              id,
              role: "assistant" as const,
              parts: [{ type: "text" as const, text: reply + "\n\n*Réponse interrompue.*" }],
            },
          ];
          setMessages(next);
          persist(next);
        }
      } else {
        setStatus("error");
        setError(e instanceof Error ? e.message : "Erreur IA");
      }
    } finally {
      textarea.current?.focus();
    }
  };
  const apply = (id: string, proposal: Proposal) => {
    const s = useStudio.getState();
    for (const action of proposal.actions) {
      const asset = allAssets(s.blueprint).find((a) => a.id === action.assetId);
      if (!asset || asset.status === "validated") continue;
      s.updateAsset(asset.id, (a) => ({
        ...a,
        previousParams: structuredClone(a.params),
        params: applyChanges(a.params, action.color, action.secondaryColor, action.changes),
      }));
      s.log(asset.id, {
        kind: "correction",
        request: "Discussion du studio",
        summary: "Paramètres appliqués depuis le chat",
      });
    }
    setProposals((p) => ({ ...p, [id]: { ...proposal, applied: true } }));
    const next = messages.map((m) =>
      m.id === id
        ? {
            ...m,
            parts: m.parts.map((p) =>
              p.type === "dynamic-tool" && p.state === "output-available"
                ? { ...p, output: { ...proposal, applied: true } }
                : p,
            ),
          }
        : m,
    );
    setMessages(next);
    persist(next);
    void saveCurrentProject().catch(() => toast.error("Sauvegarde impossible"));
    toast.success("Changements appliqués au projet");
  };
  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="flex items-center gap-3 border-b border-border p-3">
        <Button variant="ghost" size="icon" asChild>
          <Link to="/" aria-label="Retour au studio">
            <ArrowLeft />
          </Link>
        </Button>
        <Boxes className="size-5 text-primary" />
        <div className="min-w-0">
          <h1 className="text-sm font-semibold">Paz_26 · Directeur de jeu</h1>
          <p className="truncate text-xs text-muted-foreground">{bp?.name ?? "Projet local"}</p>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="max-h-40 overflow-y-auto border-b border-border p-3 md:max-h-none md:border-r">
          <Button
            size="sm"
            className="mb-3 w-full"
            disabled={!thread || status === "streaming" || status === "submitted"}
            onClick={() => {
              if (!thread) return;
              const t = createThread(thread.projectId);
              void navigate({ to: "/chat/$threadId", params: { threadId: t.id } });
            }}
          >
            <Plus /> Nouvelle discussion
          </Button>
          {threads.map((t) => (
            <div key={t.id} className="flex gap-1">
              <Button
                size="sm"
                variant={t.id === threadId ? "secondary" : "ghost"}
                className="min-w-0 flex-1 justify-start"
                disabled={status === "streaming" || status === "submitted"}
                onClick={() => void navigate({ to: "/chat/$threadId", params: { threadId: t.id } })}
              >
                <span className="truncate">{t.title}</span>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Supprimer ${t.title}`}
                onClick={() => {
                  if (!window.confirm("Supprimer cette discussion ?")) return;
                  removeThread(t.id);
                  if (t.id === threadId) void navigate({ to: "/" });
                  else setThreads(getThreads().filter((x) => x.projectId === thread?.projectId));
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </aside>
        <main className="mx-auto flex min-h-0 w-full max-w-4xl flex-col">
          <Conversation>
            <ConversationContent>
              {messages.map((m) => (
                <Message key={m.id} from={m.role}>
                  <MessageContent>
                    {m.parts.map((part, i) => {
                      if (part.type === "text")
                        return <MessageResponse key={i}>{part.text}</MessageResponse>;
                      if (part.type === "dynamic-tool") {
                        const p = proposals[m.id] ?? (part.output as Proposal | undefined);
                        if (!p) return null;
                        return (
                          <Tool key={i} defaultOpen={false}>
                            <ToolHeader
                              type="dynamic-tool"
                              toolName="studio-proposal"
                              state={p.applied ? "output-available" : "approval-requested"}
                              title={
                                p.applied ? "Changements appliqués" : "Proposition pour le jeu"
                              }
                            />
                            <ToolContent>
                              <ToolInput input={p.actions} />
                              {p.actions.length > 0 && (
                                <Button
                                  size="sm"
                                  disabled={p.applied}
                                  onClick={() => apply(m.id, p)}
                                >
                                  <Check />
                                  {p.applied ? "Appliqué" : "Appliquer au projet"}
                                </Button>
                              )}
                              {p.searchQuery && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    sessionStorage.setItem("paz26-search", p.searchQuery ?? "");
                                    useStudio.getState().setTab("catalog");
                                    void navigate({ to: "/" });
                                  }}
                                >
                                  <Search /> Rechercher les modèles
                                </Button>
                              )}
                            </ToolContent>
                          </Tool>
                        );
                      }
                      return null;
                    })}
                  </MessageContent>
                </Message>
              ))}
              {status === "submitted" && <Shimmer>Le directeur étudie ton projet…</Shimmer>}
            </ConversationContent>
            <ConversationScrollButton aria-label="Derniers messages" />
          </Conversation>
          <div className="border-t border-border p-4">
            {error && (
              <p role="alert" className="mb-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <PromptInput onSubmit={({ text }) => send(text)}>
              <PromptInputTextarea
                ref={textarea}
                autoFocus
                aria-label="Message au directeur IA"
                placeholder="Décris ton intention pour le jeu…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={12000}
              />
              <PromptInputFooter className="justify-end">
                <PromptInputSubmit
                  aria-label={
                    status === "streaming" || status === "submitted"
                      ? "Arrêter la réponse"
                      : "Envoyer le message"
                  }
                  status={status}
                  onStop={() => abort.current?.abort()}
                  disabled={
                    !thread ||
                    !bp ||
                    (!input.trim() && status !== "streaming" && status !== "submitted")
                  }
                />
              </PromptInputFooter>
            </PromptInput>
          </div>
        </main>
      </div>
    </div>
  );
}
