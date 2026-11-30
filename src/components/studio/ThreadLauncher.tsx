import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Plus, MessageSquare, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useStudio, saveCurrentProject } from "@/store/studio";
import {
  createThread,
  getThreads,
  removeThread,
  type StudioThread,
} from "@/lib/studio/chat-history";
export function ThreadLauncher() {
  const id = useStudio((s) => s.projectId);
  const [threads, setThreads] = useState<StudioThread[]>([]);
  const navigate = useNavigate();
  useEffect(() => setThreads(getThreads().filter((t) => t.projectId === id)), [id]);
  return (
    <div className="space-y-3">
      <h2 className="font-semibold">Discussions du studio</h2>
      <Button
        className="w-full"
        disabled={!id}
        onClick={async () => {
          if (!id) return;
          try {
            await saveCurrentProject();
            const t = createThread(id);
            await navigate({ to: "/chat/$threadId", params: { threadId: t.id } });
          } catch {
            toast.error("Impossible de créer la discussion.");
          }
        }}
      >
        <Plus /> Nouvelle discussion
      </Button>
      {threads.map((t) => (
        <div key={t.id} className="flex gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="min-w-0 flex-1 justify-start"
            onClick={() => void navigate({ to: "/chat/$threadId", params: { threadId: t.id } })}
          >
            <MessageSquare />
            <span className="truncate">{t.title}</span>
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Supprimer ${t.title}`}
            onClick={() => {
              if (!window.confirm("Supprimer cette discussion ?")) return;
              removeThread(t.id);
              setThreads(getThreads().filter((t) => t.projectId === id));
            }}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
    </div>
  );
}
