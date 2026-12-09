import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Cog6ToothIcon as Settings,
  SparklesIcon as Sparkles,
  XMarkIcon as X,
} from "@heroicons/react/24/outline";
import type { WorkspaceSettingsForm } from "@/hooks/use-workspace-settings-form";

interface WorkspaceSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The form state, owned by useWorkspaceSettingsForm in the page. */
  form: WorkspaceSettingsForm;
}

/**
 * The workspace settings dialog: author, description, AI context, tags and
 * groups. It holds no state of its own, so closing it loses nothing.
 */
export function WorkspaceSettingsDialog({
  open,
  onOpenChange,
  form,
}: WorkspaceSettingsDialogProps) {
  const {
    wsDescription,
    setWsDescription,
    wsAuthor,
    setWsAuthor,
    wsAiContext,
    setWsAiContext,
    wsTags,
    setWsTags,
    newWsTag,
    setNewWsTag,
    wsGroups,
    setWsGroups,
    newWsGroup,
    setNewWsGroup,
    handleSaveWorkspaceSettings,
  } = form;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="workspace-dialog max-w-[480px] w-full ws-option backdrop-blur-2xl border ws-border shadow-[0_32px_64px_rgba(0,0,0,0.7)] rounded-2xl ws-ink p-6 space-y-4">
        <DialogHeader className="border-b ws-border pb-3">
          <DialogTitle className="text-[15px] font-bold uppercase tracking-wider flex items-center gap-2">
            <Settings className="w-4 h-4 ws-muted" />
            Workspace Settings
          </DialogTitle>
          <DialogDescription className="text-[11px] ws-muted">
            Edit details for your architecture project.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1 scrollbar-thin">
          {/* Author */}
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest font-bold ws-muted">
              Author / Architect
            </Label>
            <Input
              type="text"
              value={wsAuthor}
              onChange={(e) => setWsAuthor(e.target.value)}
              className="h-9 rounded-lg ws-surface-soft ws-border ws-ink text-[12px]"
              placeholder="e.g. garden-hoser67"
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest font-bold ws-muted">
              Project Description
            </Label>
            <Textarea
              value={wsDescription}
              onChange={(e) => setWsDescription(e.target.value)}
              className="min-h-[80px] rounded-lg ws-surface-soft ws-border ws-ink text-[12px] resize-none"
              placeholder="Describe the system architecture, its components and layout..."
            />
          </div>

          {/* AI Context */}
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest font-bold ws-muted flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[#8ab4f8]" />
              AI Architectural Context
            </Label>
            <Textarea
              value={wsAiContext}
              onChange={(e) => setWsAiContext(e.target.value)}
              className="min-h-[100px] rounded-lg ws-surface-soft ws-border ws-ink text-[12px] resize-none"
              placeholder="Provide specific guidelines, design rules, or background context..."
            />
            <span className="text-[9px] ws-dim block leading-normal">
              This context helps the AI understand the intent of this diagram
              during architectural reviews.
            </span>
          </div>

          {/* Tags */}
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest font-bold ws-muted">
              Workspace Tags
            </Label>
            {wsTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {wsTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full ws-surface-soft border ws-border text-[10px] ws-ink"
                  >
                    {tag}
                    <button
                      onClick={() => setWsTags(wsTags.filter((t) => t !== tag))}
                      className="w-3.5 h-3.5 flex items-center justify-center ws-dim ws-hover-ink rounded"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Input
                type="text"
                placeholder="Add tag... (Press Enter)"
                value={newWsTag}
                onChange={(e) => setNewWsTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const trimmed = newWsTag.trim();
                    if (trimmed && !wsTags.includes(trimmed)) {
                      setWsTags([...wsTags, trimmed]);
                    }
                    setNewWsTag("");
                  }
                }}
                className="h-8 rounded-lg ws-surface-soft ws-border ws-ink text-[11px]"
              />
              <button
                onClick={() => {
                  const trimmed = newWsTag.trim();
                  if (trimmed && !wsTags.includes(trimmed)) {
                    setWsTags([...wsTags, trimmed]);
                  }
                  setNewWsTag("");
                }}
                className="h-8 px-3 rounded-lg border ws-border ws-surface-soft ws-hover-surface ws-ink text-[11px] font-bold"
              >
                +
              </button>
            </div>
          </div>

          {/* Groups */}
          <div className="space-y-1.5">
            <Label className="text-[10px] uppercase tracking-widest font-bold ws-muted">
              Architectural Groups
            </Label>
            {wsGroups.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {wsGroups.map((group) => (
                  <span
                    key={group}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full ws-surface-soft border ws-border text-[10px] ws-ink"
                  >
                    {group}
                    <button
                      onClick={() =>
                        setWsGroups(wsGroups.filter((g) => g !== group))
                      }
                      className="w-3.5 h-3.5 flex items-center justify-center ws-dim ws-hover-ink rounded"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <Input
                type="text"
                placeholder="Add group name... (Press Enter)"
                value={newWsGroup}
                onChange={(e) => setNewWsGroup(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const trimmed = newWsGroup.trim();
                    if (trimmed && !wsGroups.includes(trimmed)) {
                      setWsGroups([...wsGroups, trimmed]);
                    }
                    setNewWsGroup("");
                  }
                }}
                className="h-8 rounded-lg ws-surface-soft ws-border ws-ink text-[11px]"
              />
              <button
                onClick={() => {
                  const trimmed = newWsGroup.trim();
                  if (trimmed && !wsGroups.includes(trimmed)) {
                    setWsGroups([...wsGroups, trimmed]);
                  }
                  setNewWsGroup("");
                }}
                className="h-8 px-3 rounded-lg border ws-border ws-surface-soft ws-hover-surface ws-ink text-[11px] font-bold"
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t ws-border pt-3 mt-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="px-4 py-2 text-[12px] font-medium ws-muted ws-hover-ink rounded-lg ws-hover-surface transition-all"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveWorkspaceSettings}
            className="bg-[#1a73e8] hover:brightness-110 text-white text-[12px] font-semibold px-5 py-2 rounded-lg transition-all"
          >
            Save Settings
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
