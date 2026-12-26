import { useState, memo, useMemo } from "react";
import {
  ChevronRight,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  Search,
  FileCode2,
} from "lucide-react";
import {
  artifactFolder,
  artifactId,
  folderFor,
  type ArtifactDocument,
  type ArtifactFolder,
} from "@shared/artifacts";
import { z } from "zod";
import { ChatMarkdown } from "@/components/ui/streaming-text";
import "./artifact-files.css";

export const fileItem = z.object({
  id: artifactId,
  title: z.string(),
  drafts: z.number(),
  kind: z.enum(["diagram", "markdown", "code"]),
  folder: artifactFolder.optional(),
  language: z.string().optional(),
});
type Item = z.infer<typeof fileItem>;
type Metadata = Pick<ArtifactDocument, "kind" | "title" | "language">;
export const folders = {
  plans: "Plans",
  documents: "Important documents",
  instructions: "Instructions",
};
export const folderIds = artifactFolder.options;
export function filename(doc: Metadata) {
  const name = doc.title.trim() || "Untitled";
  if (/\.[\w-]{1,12}$/i.test(name)) return name;
  return (
    name +
    (doc.kind === "markdown"
      ? ".md"
      : doc.kind === "diagram"
        ? ".json"
        : "." + (doc.language ?? "txt"))
  );
}
export function FileIcon({ kind }: { kind: ArtifactDocument["kind"] }) {
  const Icon =
    kind === "diagram" ? FileJson : kind === "code" ? FileCode2 : FileText;
  return <Icon size={17} className={"file-glyph " + kind} aria-hidden />;
}

export function FileTree({
  items,
  active,
  readOnly,
  onFile,
  onNew,
  busy,
  more,
  dirty,
}: {
  items: Item[];
  active: string;
  readOnly: boolean;
  onFile: (id: string) => void;
  onNew: (folder: ArtifactFolder) => void;
  busy: boolean;
  more?: () => void;
  dirty?: string;
}) {
  const [query, setQuery] = useState("");
  const [collapsed, toggle] = useState<
    Partial<Record<ArtifactFolder, boolean>>
  >({});
  const needle = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const file = (
    id: string,
    name: string,
    kind: ArtifactDocument["kind"],
    drafts = 0,
  ) => (
    <button
      type="button"
      className="file-row"
      key={id}
      aria-current={active === id ? "page" : undefined}
      disabled={busy}
      onClick={() => onFile(id)}
      title={name}
    >
      <FileIcon kind={kind} />
      <span>{name}</span>
      {dirty === id && <i aria-label="Unsaved" />}
      {drafts > 0 && <small>{drafts} pending</small>}
    </button>
  );
  const shown = items.filter(
    (item) => matches(filename(item)) || matches(folders[folderFor(item)]),
  );
  return (
    <nav aria-label="Project files" className="file-tree">
      <label className="file-search">
        <Search size={16} aria-hidden />
        <input
          type="search"
          aria-label="Filter files"
          placeholder="Find a file"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="file-list">
        {matches("root.json") && file("root", "root.json", "diagram")}
        {folderIds.map((folder) => {
          const children = shown.filter((item) => folderFor(item) === folder);
          if (needle && !children.length && !matches(folders[folder]))
            return null;
          const expanded = !!needle || !collapsed[folder];
          const Icon = expanded ? FolderOpen : Folder;
          return (
            <section key={folder} className="file-group">
              <div className="folder-line">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => {
                    if (needle) setQuery("");
                    toggle({ ...collapsed, [folder]: expanded });
                  }}
                >
                  <ChevronRight
                    size={14}
                    className="file-chevron"
                    aria-hidden
                  />
                  <Icon size={17} aria-hidden />
                  <span>{folders[folder]}</span>
                </button>
                {!readOnly && (
                  <button
                    className="file-add"
                    type="button"
                    title={"New file in " + folders[folder]}
                    aria-label={"New file in " + folders[folder]}
                    disabled={busy}
                    onClick={() => {
                      setQuery("");
                      toggle({ ...collapsed, [folder]: false });
                      onNew(folder);
                    }}
                  >
                    <Plus size={16} />
                  </button>
                )}
              </div>
              {expanded &&
                (children.length ? (
                  children.map((item) =>
                    file(item.id, filename(item), item.kind, item.drafts),
                  )
                ) : (
                  <p className="empty-folder">
                    {busy ? "Loading…" : "No files yet"}
                  </p>
                ))}
            </section>
          );
        })}
        {!shown.length &&
          !matches("root.json") &&
          !folderIds.some((f) => matches(folders[f])) && (
            <p>No matching files</p>
          )}
        {more && (
          <button
            type="button"
            disabled={busy}
            className="file-action"
            onClick={more}
          >
            Load more files
          </button>
        )}
      </div>
    </nav>
  );
}

function jsonLine(line: string) {
  // Color literal tokens only. Project content is never treated as HTML.
  const parts = line.match(
    /"(?:[^"\\]|\\.)*"(?=\s*:)|"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[^"\w-]+|./g,
  );
  let end = 0;
  return parts?.map((token, index) => {
    end += token.length;
    const type = token.startsWith('"')
      ? line[end] === ":"
        ? "key"
        : "string"
      : /^[-\w]/.test(token)
        ? "value"
        : "";
    return type ? (
      <span key={index} className={"json-" + type}>
        {token}
      </span>
    ) : (
      token
    );
  });
}

export const TextReader = memo(function TextReader({
  source,
  json = false,
}: {
  source: string;
  json?: boolean;
}) {
  const [count, setCount] = useState(400);
  const lines = useMemo(() => source.split("\n"), [source]);
  return (
    <div className="file-code">
      <pre>
        <code>
          {lines.slice(0, count).map((line, index) => (
            <span className="file-code-line" data-line={index + 1} key={index}>
              {json && line.length < 4096 ? jsonLine(line) : line}
              {"\n"}
            </span>
          ))}
        </code>
      </pre>
      {count < lines.length && (
        <button
          type="button"
          className="file-action"
          onClick={() => setCount(count + 400)}
        >
          Show next {Math.min(400, lines.length - count)} lines
        </button>
      )}
    </div>
  );
});
export function DocumentReader({ doc }: { doc: ArtifactDocument }) {
  if (doc.kind === "markdown")
    return (
      <article className="file-prose">
        {!/^\s*#\s/.test(doc.source) && (
          <h1>{doc.title.replace(/\.md$/i, "")}</h1>
        )}
        <ChatMarkdown content={doc.source} />
      </article>
    );
  return (
    <TextReader
      source={doc.source}
      json={doc.kind === "diagram" || filename(doc).endsWith(".json")}
    />
  );
}
