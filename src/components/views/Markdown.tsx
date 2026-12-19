import type { ReactNode } from "react";

function inline(source: string): ReactNode[] {
  return source.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\)|\*[^*]+\*)/g).map((text, index) => {
    if (text.startsWith("**") && text.endsWith("**")) return <strong key={index}>{text.slice(2, -2)}</strong>;
    if (text.startsWith("*") && text.endsWith("*")) return <em key={index}>{text.slice(1, -1)}</em>;
    if (text.startsWith("`") && text.endsWith("`")) return <code key={index}>{text.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(text);
    if (link) return <a key={index} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
    return text;
  });
}

export function Markdown({ text }: { text: string }) {
  const sections = text.split(/(```[\s\S]*?```)/);
  return <div className="copilot-markdown">{sections.map((section, index) => {
    if (section.startsWith("```")) return <pre key={index}><code>{section.replace(/^```[^\n]*\n?/, "").slice(0, -3)}</code></pre>;
    return section.trim().split(/\n\s*\n/).filter(Boolean).flatMap((block, blockIndex) => {
      const lines = block.split("\n");
      const nodes: ReactNode[] = [];
      for (let line = 0; line < lines.length; line++) {
        const value = lines[line];
        const key = `${index}-${blockIndex}-${line}`;
        if (/^#{1,6} /.test(value)) { nodes.push(<h3 key={key}>{inline(value.replace(/^#+ /, ""))}</h3>); continue; }
        const ordered = /^\d+\. /.test(value);
        const marker = ordered ? /^\d+\. / : /^[-*] /;
        if (marker.test(value)) {
          const items = [value.replace(marker, "")];
          while (line + 1 < lines.length && marker.test(lines[line + 1])) items.push(lines[++line].replace(marker, ""));
          const Tag = ordered ? "ol" : "ul";
          nodes.push(<Tag key={key}>{items.map((item, itemIndex) => <li key={itemIndex}>{inline(item)}</li>)}</Tag>);
          continue;
        }
        nodes.push(<p key={key}>{inline(value)}</p>);
      }
      return nodes;
    });
  })}</div>;
}
