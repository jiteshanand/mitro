interface Item {
  kind: "yes" | "no" | "source" | "void";
  label: string;
  text: string;
}

// The Ask wizard writes criteria as "Resolves X if: …", "Source: …", "Void if: …" lines.
const LINE = /^(resolves\s+(.+?)\s+if|source|void if)\s*:\s*(.+)$/i;

function parse(criteria: string): Item[] | null {
  const lines = criteria.split("\n").map((l) => l.trim()).filter(Boolean);
  const items: Item[] = [];
  for (const line of lines) {
    const m = LINE.exec(line);
    if (!m) return null;
    const head = m[1].toLowerCase();
    if (head === "source") items.push({ kind: "source", label: "Source", text: m[3] });
    else if (head === "void if") items.push({ kind: "void", label: "Void if", text: m[3] });
    else {
      const raw = m[2].replace(/^["“]|["”]$/g, "");
      const name = /^(yes|no)$/i.test(raw) ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() : raw;
      items.push({ kind: items.some((i) => i.kind === "yes") ? "no" : "yes", label: `${name} if`, text: m[3] });
    }
  }
  return items.length ? items : null;
}

// Hand-written criteria are usually prose: "Resolves YES if …. Resolves NO otherwise."
const SENTENCE = /^resolves\s+(["“][^"”]+["”]|\S+)\s+(if\b:?|otherwise)\s*(.*)$/i;

function parseProse(criteria: string): Item[] | null {
  const parts = criteria
    .replace(/\s+/g, " ")
    .split(/(?=\bresolves\s)/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const items: Item[] = [];
  for (const part of parts) {
    const m = SENTENCE.exec(part);
    if (!m) return null;
    const raw = m[1].replace(/^["“]|["”]$/g, "");
    const name = /^(yes|no)$/i.test(raw) ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() : raw;
    const kind = items.some((i) => i.kind === "yes") ? "no" : "yes";
    if (/^otherwise/i.test(m[2])) items.push({ kind, label: name, text: "in every other case." });
    else items.push({ kind, label: `${name} if`, text: m[3] });
  }
  return items;
}

const ICONS: Record<Item["kind"], string> = { yes: "✓", no: "✓", source: "🔗", void: "⊘" };
const URL_RE = /(https?:\/\/[^\s)<>]+)/g;

function renderWithLinks(text: string) {
  const parts = text.split(URL_RE);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    /^https?:\/\//.test(part) ? (
      <a key={idx} href={part.replace(/[.,;!?]+$/, "")} target="_blank" rel="noopener noreferrer" className="criteria-link">
        {part.replace(/[.,;!?]+$/, "")} ↗
      </a>
    ) : (
      part
    ),
  );
}

/** Resolution criteria as a checklist when they're in the wizard's format, else plain text. */
export function CriteriaList({ criteria }: { criteria: string }) {
  const items = parse(criteria) ?? parseProse(criteria);
  if (!items) return <p className="criteria-plain">{renderWithLinks(criteria)}</p>;
  return (
    <ul className="criteria-list">
      {items.map((item, i) => (
        <li key={i} className={`criteria-list__item criteria-list__item--${item.kind}`}>
          <span className="criteria-list__icon" aria-hidden="true">
            {ICONS[item.kind]}
          </span>
          <span>
            <b>{item.label}:</b> {renderWithLinks(item.text)}
          </span>
        </li>
      ))}
    </ul>
  );
}
