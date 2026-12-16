import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";

// Agent output is Markdown (headings, tables, lists, links). Raw HTML in it
// is never rendered: react-markdown escapes it by default.
const components = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  table: ({ node, ...props }) => (
    <div className="markdown-table">
      <table {...props} />
    </div>
  ),
};

export function Markdown({ children, className = "" }) {
  return (
    <div className={`markdown ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
        {String(children || "")}
      </ReactMarkdown>
    </div>
  );
}

/** First line of a Markdown document as plain text, for previews. */
export function markdownPreview(text, max = 160) {
  const line =
    String(text || "")
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !/^[-*_=|]{3,}$/.test(l)) || "";
  return line
    .replace(/^#{1,6}\s+/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .slice(0, max);
}
