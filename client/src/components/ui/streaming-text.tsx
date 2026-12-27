import {
  type ReactNode,
  isValidElement,
  memo,
  useEffect,
  useRef,
  useState,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, RotateCcw, WrapText, X } from "lucide-react";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timeout.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setStatus("idle"), 2000);
  }
  const hint =
    status === "idle"
      ? label
      : status === "copied"
        ? "Copied"
        : "Copy failed. Select the text to copy it manually.";
  const Icon = status === "copied" ? Check : status === "error" ? X : Copy;
  return (
    <button
      type="button"
      className="assistant-icon-button"
      onClick={() => void copy()}
      aria-label={hint}
      title={hint}
    >
      <Icon size={14} aria-hidden />
      <span className="sr-only" role="status">
        {status !== "idle" && hint}
      </span>
    </button>
  );
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [wrap, setWrap] = useState(false);
  return (
    <div className="assistant-code">
      <div className="assistant-code-header">
        <span>{language || "Code"}</span>
        <button
          type="button"
          className="assistant-icon-button"
          title="Wrap lines"
          aria-label="Wrap lines"
          aria-pressed={wrap}
          onClick={() => setWrap(!wrap)}
        >
          <WrapText size={15} aria-hidden />
        </button>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre tabIndex={0} data-wrap={wrap}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const renderers: Components = {
  img: ({ alt }) => <span>{alt}</span>,
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  table: ({ children }) => (
    <div className="assistant-table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => {
    if (
      !isValidElement<{ className?: string; children?: string }>(children) ||
      typeof children.props.children !== "string"
    )
      return <pre>{children}</pre>;
    const { className, children: code } = children.props;
    return (
      <CodeBlock
        language={className?.replace(/^language-/, "") ?? ""}
        code={code.replace(/\n$/, "")}
      />
    );
  },
};

export const ChatMarkdown = memo(function ChatMarkdown({
  content,
}: {
  content: string;
}) {
  return (
    <div className="assistant-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={renderers}
        skipHtml
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});

export interface StreamingTextProps {
  children?: ReactNode;
  content: string;
  isStreaming?: boolean;
  onComplete?: () => void;
  onRetry?: () => void;
}

export default function StreamingText({
  children,
  content,
  isStreaming,
  onComplete,
  onRetry,
}: StreamingTextProps) {
  // The agent returns complete messages. Animate their entrance, never the Markdown source.
  useEffect(() => {
    if (!isStreaming || !onComplete) return;
    const timer = setTimeout(onComplete, 160);
    return () => clearTimeout(timer);
  }, [isStreaming, onComplete]);
  return (
    <div className="assistant-response" data-entering={isStreaming}>
      <ChatMarkdown content={content} />
      {children}
      <div className="assistant-message-actions">
        <CopyButton text={content} label="Copy response" />
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            title="Regenerate response"
            aria-label="Regenerate response"
            className="assistant-icon-button"
          >
            <RotateCcw size={14} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
