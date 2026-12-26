import { ProjectResearch, type ResearchResult } from "./ProjectResearch";
import { draw } from "../../../../../diagram/operations";
import { canvasReceipt } from "../agent/tools/canvas-receipt";
import {
  editorCenter,
  useEditorViewport,
} from "@/features/canvas/navigation/editor-viewport";
import { useCanvasDocument } from "@/features/canvas/editing/CanvasDocument";
import { CleoFace, CleoWelcome } from "./Cleo";
import { usePublishCleoPhase } from "./CleoActivity";
import { ArchitectureQuestions } from "./ArchitectureQuestions";
import {
  inspectDiagram,
  searchArchitecture,
} from "../agent/tools/architecture-tools";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  Globe,
  Maximize2,
  Minimize2,
  PanelBottomClose,
  PanelLeftClose,
  Pencil,
  Plus,
  Route,
  ScanLine,
  Square,
  X,
  Workflow,
  ShieldCheck,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import StreamingText, {
  ChatMarkdown,
  CopyButton,
} from "@/components/ui/streaming-text";
import {
  JenkosAgentMessage,
  runJenkosAgent,
} from "@/features/workspace/agent/jenkos-agent";
import {
  canvasMatchesPreview,
  describeCanvasChanges,
  type CanvasChangePreview,
} from "@/features/workspace/agent/tools/canvas-change-preview";
import { executeCanvasToolCalls } from "@/features/workspace/agent/tools/canvas-tool-executor";
import { AdjustmentsHorizontalIcon } from "@heroicons/react/24/outline";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { agentChoices as AVAILABLE_MODELS } from "@shared/ai-catalog";
import type { Edge, Node } from "@xyflow/react";
import { useEdges, useNodes, useReactFlow } from "@xyflow/react";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { GeminiFallbackNotice } from "./GeminiFallbackNotice";
import { ArchitecturePlans } from "./ArchitecturePlans";

function ChatControl({
  label,
  hint,
  onClick,
  children,
}: {
  label: string;
  hint: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="assistant-icon-button"
          aria-label={label}
          onClick={onClick}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="assistant-control-tip"
      >
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

const suggestions = [
  {
    icon: Workflow,
    label: "Design a system",
    prompt: "Ask me about constraints before designing this system",
  },
  {
    icon: Route,
    label: "Trace a request",
    prompt: "Trace the main request and flag single points of failure",
  },
  {
    icon: ShieldCheck,
    label: "Review reliability",
    prompt: "Show where to add retries and idempotency",
  },
];
type ChatMessage = JenkosAgentMessage & { web?: boolean; retryable?: boolean };

export interface WorkspaceLeftSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  onCollapse: () => void;
  expanded: boolean;
  onToggleExpand: () => void;
  workspaceId: string;
  rootCanvas?: () => { title: string; nodes: Node[]; edges: Edge[] };
  revisionRef?: { readonly current: number };
  saveStatus?: string;
  planDisabled: boolean;
  onBeforePlanApply: (snapshot?: { nodes: Node[]; edges: Edge[] }) => void;
  onPlanApplied: (
    result: ReturnType<typeof executeCanvasToolCalls>,
    oldNodes: Node[],
    oldEdges: Edge[],
  ) => void;
}

export function WorkspaceLeftSidebar({
  isOpen,
  onClose,
  onCollapse,
  expanded,
  onToggleExpand,
  workspaceId,
  rootCanvas,
  revisionRef,
  saveStatus,
  planDisabled,
  onBeforePlanApply,
  onPlanApplied,
}: WorkspaceLeftSidebarProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  // Replies arrive complete. Let the icon speak briefly without delaying the
  // text or keeping the send button locked after the request has finished.
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const phase = isLoading ? "thinking" : answeringId ? "answering" : "idle";
  usePublishCleoPhase(phase);
  useEffect(() => {
    if (!answeringId) return;
    const timer = window.setTimeout(() => setAnsweringId(null), 1500);
    return () => window.clearTimeout(timer);
  }, [answeringId]);

  const [agentStatus, setAgentStatus] = useState("Cleo is thinking…");

  const [selectedModel, setSelectedModel] = useState("default");
  const [editScope, setEditScope] = useState<"canvas" | "selection">("canvas");
  const [pendingChange, setPendingChange] = useState<{
    workspaceId: string;
    base: string;
    baseRevision: number;
    result: ReturnType<typeof executeCanvasToolCalls>;
    preview: CanvasChangePreview;
    message: JenkosAgentMessage;
    scope: "canvas" | "selection";
  } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const activeWorkspaceRef = useRef(workspaceId);
  activeWorkspaceRef.current = workspaceId;
  const editDisabledRef = useRef(planDisabled);
  editDisabledRef.current = planDisabled;
  const [research, setResearch] = useState(false);
  const request = useRef<AbortController | null>(null);
  const followLatest = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const messageFeedRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const flow = useEditorViewport(useReactFlow());
  const { screenToFlowPosition, fitView } = flow;
  const { nodes, edges, getNodes, getEdges, setNodes, setEdges } =
    useCanvasDocument({ ...flow, nodes: useNodes(), edges: useEdges() });

  function review(
    result: ReturnType<typeof executeCanvasToolCalls>,
    beforeNodes: Node[],
    beforeEdges: Edge[],
  ) {
    if (!result.applied) throw Error(result.summary);
    setPreviewError("");
    setPendingChange({
      workspaceId,
      baseRevision: revisionRef?.current ?? 0,
      base: JSON.stringify({ nodes: beforeNodes, edges: beforeEdges }),
      result,
      preview: describeCanvasChanges(
        beforeNodes,
        beforeEdges,
        result.nodes,
        result.edges,
      ),
      message: {
        role: "assistant",
        id: crypto.randomUUID(),
        content: result.summary,
      },
      scope: "canvas",
    });
  }
  function reviewResearch(draft: ResearchResult) {
    const before = {
      nodes: getNodes(),
      edges: getEdges(),
      revision: revisionRef?.current ?? 0,
    };
    if (draft.revision !== before.revision || saveStatus !== "saved")
      throw Error("Sync the board and request a fresh proposal.");
    const graph = draw(before, "create_diagram", {
      title: "Draft",
      requestKey: "studio-preview",
      components: draft.components,
      connections: draft.connections,
    });
    review(
      canvasReceipt(before.nodes, before.edges, graph.nodes, graph.edges),
      before.nodes,
      before.edges,
    );
  }
  const cancelPreview = () => {
    setPendingChange(null);
    setPreviewError("");
    setMessages((previous) => [
      ...previous,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        fallbackModel: pendingChange?.message.fallbackModel,
        content: "AI changes were cancelled. The canvas was not changed.",
      },
    ]);
  };
  const applyPreview = () => {
    if (!pendingChange) return;
    const latestNodes = getNodes();
    const latestEdges = getEdges();
    if (
      editDisabledRef.current ||
      activeWorkspaceRef.current !== pendingChange.workspaceId
    ) {
      setPreviewError("Editing is unavailable. No changes were applied.");
      return;
    }
    if (
      pendingChange.baseRevision !== (revisionRef?.current ?? 0) ||
      !canvasMatchesPreview(pendingChange.base, latestNodes, latestEdges)
    ) {
      setPreviewError(
        "The canvas changed since this preview was created. Cancel and ask again to review an updated proposal.",
      );
      return;
    }
    onBeforePlanApply({ nodes: latestNodes, edges: latestEdges });
    setNodes(pendingChange.result.nodes);
    setEdges(pendingChange.result.edges);
    onPlanApplied(pendingChange.result, latestNodes, latestEdges);
    setAnsweringId(pendingChange.message.id);
    setMessages((previous) => [
      ...previous,
      { ...pendingChange.message, appliedToCanvas: true },
    ]);
    setPendingChange(null);
    setPreviewError("");
    setTimeout(() => fitView({ duration: 700, padding: 0.2 }), 100);
  };

  const fillComposer = (text: string, web = false) => {
    setInput(text);
    setResearch(web);
    textareaRef.current?.focus();
  };

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!isOpen || !textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = textarea.scrollHeight + "px";
  }, [input, isOpen, expanded]);

  const jumpToLatest = () => {
    const feed = messageFeedRef.current;
    if (feed) feed.scrollTop = feed.scrollHeight;
    followLatest.current = true;
    setShowJump(false);
  };

  useLayoutEffect(() => {
    if (!isOpen || !followLatest.current || !messages.length) return;
    const feed = messageFeedRef.current;
    if (!feed) return;
    // Keep the opening of a long answer in view instead of jumping to its end.
    const last = feed.lastElementChild;
    if (last && last.clientHeight > feed.clientHeight) {
      feed.scrollTop +=
        last.getBoundingClientRect().top -
        feed.getBoundingClientRect().top -
        12;
      setShowJump(true);
    } else {
      jumpToLatest();
    }
  }, [messages, isLoading, isOpen]);

  useEffect(
    () => () => {
      if (request.current) {
        request.current.abort();
        request.current = null;
      }
    },
    [],
  );

  const executePrompt = useCallback(
    async (
      userPrompt: string,
      modelOverride?: string,
      web = false,
      retry = false,
    ) => {
      if (!userPrompt.trim() || request.current) return;
      const controller = new AbortController();
      request.current = controller;
      const { signal } = controller;
      const history = retry ? messages.slice(0, -2) : messages;
      followLatest.current = true;

      const modelToUse = modelOverride || selectedModel;
      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: userPrompt,
        web,
      };
      setMessages([...history, userMsg]);
      if (!retry) setInput("");

      const center = screenToFlowPosition(editorCenter());
      const centerX = Math.round(center.x);
      const centerY = Math.round(center.y);

      setAnsweringId(null);
      setIsLoading(true);

      setAgentStatus("Cleo is thinking…");

      try {
        if (web) {
          setResearch(false);
          setAgentStatus("Searching with Gemini…");
          const { message } = await searchArchitecture(
            userPrompt,
            modelToUse,
            signal,
          );
          if (signal.aborted) return;
          setAnsweringId(message.id);
          setMessages((previous) => [
            ...previous,
            { ...message, retryable: true },
          ]);
          return;
        }
        const currentNodes = getNodes();
        const currentEdges = getEdges();
        const selectionScope =
          editScope === "selection"
            ? {
                nodeIds: currentNodes
                  .filter((node) => node.selected)
                  .map((node) => node.id),
                edgeIds: currentEdges
                  .filter((edge) => edge.selected)
                  .map((edge) => edge.id),
              }
            : undefined;
        if (
          selectionScope &&
          !selectionScope.nodeIds.length &&
          !selectionScope.edgeIds.length
        ) {
          throw new Error(
            "Select at least one node or connection, or change the scope to entire canvas.",
          );
        }
        const baseRevision = revisionRef?.current ?? 0;
        const initialCanvas = JSON.stringify({
          nodes: currentNodes,
          edges: currentEdges,
        });

        const agentResult = await runJenkosAgent({
          baseRevision,
          revisionRef,
          userPrompt,
          history,
          signal,
          currentNodes,
          currentEdges,
          selectionScope,
          viewportCenter: { x: centerX, y: centerY },
          model: modelToUse,
          onStatusUpdate: (status) => setAgentStatus(status),
        });

        if (signal.aborted) return;
        if (agentResult.canvasResult?.applied) {
          if (
            editDisabledRef.current ||
            activeWorkspaceRef.current !== workspaceId
          )
            throw new Error(
              "Editing is unavailable. No AI changes were applied.",
            );
          const latestNodes = getNodes();
          const latestEdges = getEdges();
          const operations = agentResult.message.toolCalls?.map(
            (toolCall) => toolCall.args,
          );
          const canvasChangedWhileWaiting =
            initialCanvas !==
            JSON.stringify({ nodes: latestNodes, edges: latestEdges });
          if (
            canvasChangedWhileWaiting ||
            baseRevision !== (revisionRef?.current ?? 0)
          ) {
            throw new Error(
              "The canvas changed while the diagram was being generated. No changes were applied; please try again.",
            );
          }
          const canvasResult = agentResult.canvasResult;
          if (!canvasResult.applied)
            throw new Error("The AI could not apply this change.");
          const preview = describeCanvasChanges(
            latestNodes,
            latestEdges,
            canvasResult.nodes,
            canvasResult.edges,
            operations,
          );
          if (retry || preview.requiresReview) {
            setPreviewError("");
            setPendingChange({
              workspaceId,
              base: initialCanvas,
              baseRevision,
              result: canvasResult,
              preview,
              message: agentResult.message,
              scope: selectionScope ? "selection" : "canvas",
            });
            return;
          }
          onBeforePlanApply({ nodes: latestNodes, edges: latestEdges });
          setNodes(canvasResult.nodes);
          setEdges(canvasResult.edges);
          onPlanApplied(canvasResult, latestNodes, latestEdges);
          setTimeout(() => fitView({ duration: 700, padding: 0.2 }), 100);
        }

        setAnsweringId(agentResult.message.id);
        setMessages((prev) => [
          ...prev,
          {
            ...agentResult.message,
            retryable: !agentResult.canvasResult?.applied,
          },
        ]);
      } catch (error: unknown) {
        if (signal.aborted) return;
        const errMsg = error instanceof Error ? error.message : "";
        let errorMessage = "An unexpected error occurred.";
        if (/no api key|not configured|no active key/i.test(errMsg)) {
          errorMessage =
            "Add a key in Settings, then choose your personal model in Chat options. Check diagram works without a key.";
        } else if (
          errMsg.includes("429") ||
          errMsg.toLowerCase().includes("rate limit")
        ) {
          errorMessage =
            "Rate limit exceeded. Please try again in a few moments.";
        } else if (errMsg) {
          errorMessage = errMsg;
        }

        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: "assistant",
            retryable: true,
            content: `**Couldn’t finish this request**\n\n${errorMessage}`,
          },
        ]);
      } finally {
        if (request.current === controller) {
          request.current = null;
          if (signal.aborted) {
            setMessages((prev) => [
              ...prev,
              {
                id: crypto.randomUUID(),
                role: "assistant",
                content: "Response stopped.",
                retryable: true,
              },
            ]);
          }
          setIsLoading(false);
        }
      }
    },
    [
      getNodes,
      getEdges,
      screenToFlowPosition,
      messages,
      editScope,
      revisionRef,
      workspaceId,
      onBeforePlanApply,
      onPlanApplied,
      selectedModel,
      setEdges,
      setNodes,
      fitView,
    ],
  );

  useEffect(() => {
    const autoPrompt =
      localStorage.getItem("meshwork_auto_trigger_jenkos") ||
      localStorage.getItem("meshwork_auto_trigger_mosh");
    const autoModel = localStorage.getItem("meshwork_auto_trigger_model");
    if (autoPrompt) {
      localStorage.removeItem("meshwork_auto_trigger_jenkos");
      localStorage.removeItem("meshwork_auto_trigger_mosh");
      localStorage.removeItem("meshwork_auto_trigger_model");
      if (autoModel) setSelectedModel(autoModel);
      const timer = setTimeout(() => {
        void executePrompt(autoPrompt, autoModel || undefined);
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [executePrompt]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || isLoading) return;
    textareaRef.current?.focus();
    await executePrompt(input, undefined, research);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowUp" && !input && !isLoading && !e.shiftKey) {
      const lastPrompt = messages.findLast(
        (message) => message.role === "user",
      );
      if (lastPrompt) {
        e.preventDefault();
        fillComposer(lastPrompt.content, lastPrompt.web);
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <div className="workspace-assistant flex flex-col overflow-hidden select-none">
      <header className="assistant-header">
        <h2 className="assistant-title">
          <CleoFace size={30} phase={phase} />
          Cleo
        </h2>
        {messages.length > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={isLoading}
                className="assistant-new-chat"
                title="New chat"
                aria-label="New chat"
              >
                <Plus size={16} aria-hidden />
                <span>
                  New<span> chat</span>
                </span>
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="sketch-menu workspace-chrome-menu w-60 p-3 text-sm"
            >
              <p>Clear this conversation and start a new chat?</p>
              <button
                type="button"
                className="btn btn--primary mt-3"
                onClick={() => {
                  setAnsweringId(null);
                  setMessages([]);
                  fillComposer("");
                  jumpToLatest();
                }}
              >
                Start new chat
              </button>
            </PopoverContent>
          </Popover>
        )}
        <TooltipProvider delayDuration={300}>
          <div
            className="assistant-header-actions"
            role="group"
            aria-label="Chat controls"
          >
            <ChatControl
              label={expanded ? "Restore chat width" : "Expand AI chat"}
              hint={expanded ? "Restore size" : "Expand chat"}
              onClick={onToggleExpand}
            >
              {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
            </ChatControl>
            <ChatControl
              label="Collapse AI chat"
              hint="Minimize chat"
              onClick={onCollapse}
            >
              <PanelLeftClose className="assistant-dock-side" aria-hidden />
              <PanelBottomClose className="assistant-dock-bottom" aria-hidden />
            </ChatControl>
            <ChatControl
              label="Close AI chat"
              hint="Close chat"
              onClick={onClose}
            >
              <X aria-hidden />
            </ChatControl>
          </div>
        </TooltipProvider>
      </header>
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="relative min-h-0 flex-1">
          <div
            ref={messageFeedRef}
            role="log"
            aria-label="Conversation with Cleo"
            className="assistant-feed h-full overflow-y-auto"
            onScroll={(event) => {
              const el = event.currentTarget;
              followLatest.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 36;
              setShowJump(!followLatest.current && messages.length > 0);
            }}
          >
            {messages.length === 0 && (
              <div className="assistant-intro">
                <div className="assistant-greeting">
                  <CleoWelcome />
                  <div>
                    <h3 className="assistant-intro-title">Let’s map it out</h3>
                    <p className="assistant-intro-copy">
                      Tell me what to draw or ask about this canvas.
                    </p>
                  </div>
                </div>
                <div className="assistant-suggestions">
                  {suggestions.map(({ icon: Icon, label, prompt }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => fillComposer(prompt)}
                      className="assistant-suggestion"
                    >
                      <span className="assistant-suggestion-icon">
                        <Icon size={16} aria-hidden />
                      </span>
                      <span>{label}</span>
                      <ArrowUpRight size={14} aria-hidden />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, idx) => {
              const previous = messages[idx - 1];
              const canRetry =
                msg.retryable &&
                !isLoading &&
                idx === messages.length - 1 &&
                previous?.role === "user";
              return (
                <article
                  key={msg.id}
                  className="assistant-message"
                  aria-label={msg.role === "user" ? "You" : "Cleo"}
                >
                  {msg.role === "user" ? (
                    <div className="flex flex-col items-end">
                      <div className="workspace-user-message">
                        <ChatMarkdown content={msg.content} />
                      </div>
                      <div className="assistant-message-actions">
                        <CopyButton text={msg.content} label="Copy prompt" />
                        <button
                          type="button"
                          className="assistant-icon-button"
                          title="Edit in composer"
                          aria-label="Edit in composer"
                          disabled={isLoading}
                          onClick={() => fillComposer(msg.content, msg.web)}
                        >
                          <Pencil size={14} aria-hidden />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <GeminiFallbackNotice model={msg.fallbackModel} />
                      <div className="assistant-byline">
                        <CleoFace
                          size={26}
                          phase={msg.id === answeringId ? "answering" : "idle"}
                        />{" "}
                        Cleo
                      </div>
                      <StreamingText
                        content={msg.content}
                        isStreaming={msg.id === answeringId}
                        onRetry={
                          canRetry
                            ? () =>
                                void executePrompt(
                                  previous.content,
                                  undefined,
                                  previous.web,
                                  true,
                                )
                            : undefined
                        }
                      >
                        {msg.questions &&
                          idx === messages.length - 1 &&
                          !isLoading && (
                            <ArchitectureQuestions
                              items={msg.questions}
                              onAnswer={(answer) => void executePrompt(answer)}
                            />
                          )}
                        {!!msg.sources?.length && (
                          <div className="mt-3 text-xs">
                            <p className="font-semibold">Web sources</p>
                            {msg.sources.map((source) => (
                              <a
                                key={source.url}
                                href={source.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 block truncate underline"
                              >
                                {source.title}
                              </a>
                            ))}
                          </div>
                        )}
                        {msg.searchEntry && (
                          <iframe
                            sandbox="allow-popups allow-popups-to-escape-sandbox"
                            referrerPolicy="no-referrer"
                            className="mt-2 h-24 w-full border-0"
                            title="Google Search suggestions"
                            srcDoc={
                              '<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; img-src data:;">' +
                              msg.searchEntry
                            }
                          />
                        )}
                        {msg.appliedToCanvas && (
                          <div className="assistant-receipt">
                            <Check size={14} aria-hidden /> Applied locally ·{" "}
                            {saveStatus === "saved"
                              ? "Board saved at revision " +
                                revisionRef?.current
                              : saveStatus === "saving"
                                ? "Saving…"
                                : "Sync pending"}
                          </div>
                        )}
                      </StreamingText>
                    </div>
                  )}
                </article>
              );
            })}

            {isLoading && (
              <div role="status" className="assistant-progress">
                <CleoFace size={26} phase="thinking" />
                {agentStatus}
              </div>
            )}
          </div>
          {showJump && (
            <button
              type="button"
              className="assistant-jump assistant-icon-button"
              onClick={jumpToLatest}
              aria-label="Jump to latest message"
              title="Jump to latest message"
            >
              <ArrowDown size={16} aria-hidden />
            </button>
          )}
        </div>

        <div className="assistant-composer-wrap">
          <div className="assistant-tools">
            <ProjectResearch
              rootCanvas={rootCanvas}
              researchEnabled={import.meta.env.VITE_CLEO_RETRIEVAL === "1"}
              key={workspaceId}
              workspaceId={workspaceId}
              revisionRef={revisionRef}
              prompt={input}
              model={selectedModel}
              disabled={isLoading || saveStatus !== "saved"}
              readOnly={planDisabled}
              graph={{ nodes, edges, revision: revisionRef?.current ?? 0 }}
              review={reviewResearch}
            />
            <button
              type="button"
              disabled={isLoading}
              aria-pressed={research}
              onClick={() => {
                setResearch(!research);
                textareaRef.current?.focus();
              }}
            >
              <Globe size={14} />
              Web search
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                followLatest.current = true;
                setAnsweringId(null);
                setMessages((previous) => [
                  ...previous,
                  {
                    id: crypto.randomUUID(),
                    role: "assistant",
                    content: inspectDiagram(getNodes(), getEdges()),
                  },
                ]);
              }}
            >
              <ScanLine size={14} />
              Check diagram
            </button>
          </div>
          {!research && editScope === "selection" && (
            <p className="mb-2 text-xs ws-muted">Editing selected items only</p>
          )}
          {research && (
            <p className="mb-2 text-xs ws-muted">
              Only this question goes to Gemini with Google Search. Search
              cannot edit your diagram.
            </p>
          )}
          <form
            onSubmit={handleSubmit}
            className="workspace-composer assistant-composer"
          >
            <textarea
              ref={textareaRef}
              aria-label="Message Cleo"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                research ? "Search current documentation…" : "Ask Cleo…"
              }
              className="assistant-input ws-placeholder"
              rows={1}
              title="Enter to send · Shift+Enter for a new line · ↑ to recall your last prompt"
            />

            <div className="assistant-composer-actions">
              <div className="flex min-w-0 items-center gap-1.5">
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label="AI chat options"
                      title="AI chat options"
                      className="assistant-model-button"
                    >
                      <AdjustmentsHorizontalIcon
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0"
                      />
                      <span className="truncate">
                        {selectedModel === "default"
                          ? "Default"
                          : AVAILABLE_MODELS.find(
                              (entry) => entry.id === selectedModel,
                            )?.name.split(" · ")[0]}
                      </span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    side="top"
                    sideOffset={8}
                    className="sketch-menu workspace-chrome-menu assistant-options w-64 max-w-[calc(100vw-2rem)]"
                  >
                    <p className="assistant-options-title">Chat options</p>

                    <label className="assistant-options-field">
                      <span>AI model</span>
                      <select
                        aria-label="AI model"
                        value={selectedModel}
                        onChange={(event) =>
                          setSelectedModel(event.target.value)
                        }
                        className="sketch-select assistant-options-select"
                      >
                        {AVAILABLE_MODELS.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="assistant-options-field">
                      <span>AI edit scope</span>
                      <select
                        aria-label="AI edit scope"
                        value={editScope}
                        onChange={(event) =>
                          setEditScope(
                            event.target.value as "canvas" | "selection",
                          )
                        }
                        className="sketch-select assistant-options-select"
                      >
                        <option value="canvas">Entire canvas</option>
                        <option value="selection">
                          Selected items (
                          {nodes.filter((node) => node.selected).length +
                            edges.filter((edge) => edge.selected).length}
                          )
                        </option>
                      </select>
                    </label>
                    {editScope === "selection" && (
                      <p className="text-xs ws-muted">
                        Only selected existing items can be changed or removed.
                        Select affected connections too.
                      </p>
                    )}
                    <dl className="assistant-shortcuts">
                      <dt>Send message</dt>
                      <dd>
                        <kbd>Enter</kbd>
                      </dd>
                      <dt>New line</dt>
                      <dd>
                        <kbd>Shift</kbd> + <kbd>Enter</kbd>
                      </dd>
                      <dt>Recall last prompt</dt>
                      <dd>
                        <kbd>↑</kbd>
                      </dd>
                    </dl>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="flex items-center gap-1">
                {!research && (
                  <ArchitecturePlans
                    key={workspaceId}
                    workspaceId={workspaceId}
                    revisionRef={revisionRef}
                    prompt={input}
                    model={selectedModel}
                    disabled={isLoading || planDisabled}
                    review={review}
                  />
                )}
                {isLoading ? (
                  <button
                    key="stop"
                    type="button"
                    className="assistant-send ws-primary"
                    aria-label="Stop generating"
                    title="Stop generating"
                    onClick={() => request.current?.abort()}
                  >
                    <Square size={13} fill="currentColor" aria-hidden />
                  </button>
                ) : (
                  <button
                    key="send"
                    type="submit"
                    disabled={!input.trim()}
                    className="assistant-send ws-primary"
                    aria-label={research ? "Search" : "Send"}
                    title={research ? "Search" : "Send"}
                  >
                    <ArrowUp size={18} aria-hidden />
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
      <Dialog
        open={Boolean(pendingChange)}
        onOpenChange={(open) => {
          if (!open && pendingChange) cancelPreview();
        }}
      >
        <DialogContent className="w-[calc(100%-2rem)] max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 select-text">
          <DialogTitle>Review AI changes</DialogTitle>
          <GeminiFallbackNotice model={pendingChange?.message.fallbackModel} />
          <DialogDescription className="ws-muted">
            Scope:{" "}
            {pendingChange?.scope === "selection"
              ? "selected items"
              : "entire canvas"}
            . Review the affected items before applying.
          </DialogDescription>
          {pendingChange && (
            <div className="space-y-4">
              {[
                pendingChange.preview.addedNodes,
                pendingChange.preview.changedNodes,
                pendingChange.preview.removedNodes,
                pendingChange.preview.addedEdges,
                pendingChange.preview.changedEdges,
                pendingChange.preview.removedEdges,
              ].every((items) => items.length === 0) && (
                <p className="text-sm ws-muted">
                  No item differences were found.
                </p>
              )}
              {(
                [
                  ["Nodes to add", pendingChange.preview.addedNodes],
                  ["Nodes to change", pendingChange.preview.changedNodes],
                  ["Nodes to remove", pendingChange.preview.removedNodes],
                  ["Connections to add", pendingChange.preview.addedEdges],
                  ["Connections to change", pendingChange.preview.changedEdges],
                  ["Connections to remove", pendingChange.preview.removedEdges],
                ] as const
              )
                .filter(([, items]) => items.length > 0)
                .map(([title, items]) => (
                  <section key={title}>
                    <h3 className="text-sm font-semibold ws-ink">
                      {title} ({items.length})
                    </h3>
                    <ul className="mt-1 space-y-1 text-sm ws-muted">
                      {items.map((item) => (
                        <li key={item.id} className="break-words">
                          {item.label}{" "}
                          <span className="ws-dim">({item.id})</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              {previewError && (
                <p role="alert" className="text-sm text-red-400">
                  {previewError}
                </p>
              )}
              <div className="flex justify-end gap-2 border-t ws-border pt-3">
                <button type="button" onClick={cancelPreview} className="btn">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={applyPreview}
                  className="btn btn--primary"
                >
                  Apply changes
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
