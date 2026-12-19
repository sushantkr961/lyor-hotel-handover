import type { SourceRef } from "@/lib/domain/types";

/** Shows the original record a decision rests on: the CSV row or the chat line, word for word. */
export function SourceQuote({ source }: { source: SourceRef }) {
  return (
    <figure className="mt-1.5 rounded-sm border-l-2 border-brass bg-plaster px-2.5 py-1.5">
      <blockquote className="whitespace-pre-wrap break-words text-[0.8rem] leading-relaxed text-ink">{source.kind === "csv" ? source.text : source.line}</blockquote>
      <figcaption className="mt-0.5 text-[0.7rem] text-ink-soft">{source.kind === "csv" ? `${source.file}, row ${source.row}` : "Site chat"}</figcaption>
    </figure>
  );
}
