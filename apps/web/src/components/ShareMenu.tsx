import { useEffect, useRef, useState } from "react";

interface ShareMenuProps {
  url: string;
  title: string;
  summary: string;
  compact?: boolean;
  label?: string;
}

/** The actual dropdown UI, shared by ShareButton (a question) and
 * SharePredictionButton (one user's own vote on a question) — they only
 * differ in which URL/title/summary they hand in. */
export function ShareMenu({ url, title, summary, compact, label = "Share" }: ShareMenuProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title, text: summary, url });
        setOpen(false);
        return;
      } catch {
        // User cancelled the native share sheet — leave the dropdown open with
        // the explicit fallback links still available.
      }
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareText = `${title} — ${summary}`;
  const xUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${url}`)}`;
  const linkedinUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;

  return (
    <div className="share-button" ref={containerRef}>
      <button
        type="button"
        className={compact ? "share-button__icon" : "btn btn--ghost"}
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
      >
        {compact ? "🔗" : `🔗 ${label}`}
      </button>
      {open && (
        <div className="share-button__dropdown">
          {typeof navigator !== "undefined" && "share" in navigator && (
            <button type="button" className="share-button__item" onClick={handleNativeShare}>
              Share…
            </button>
          )}
          <a className="share-button__item" href={xUrl} target="_blank" rel="noreferrer">
            Share on X
          </a>
          <a className="share-button__item" href={whatsappUrl} target="_blank" rel="noreferrer">
            Share on WhatsApp
          </a>
          <a className="share-button__item" href={linkedinUrl} target="_blank" rel="noreferrer">
            Share on LinkedIn
          </a>
          <button type="button" className="share-button__item" onClick={handleCopy}>
            {copied ? "Link copied!" : "Copy link"}
          </button>
          <p className="share-button__note">
            Instagram doesn't support sharing links from the web — use "Share…" on your phone to send it to your
            Story or DMs, or paste the copied link into your bio or caption.
          </p>
        </div>
      )}
    </div>
  );
}
