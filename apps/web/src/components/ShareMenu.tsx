import { useEffect, useRef, useState } from "react";
import { warmShareCard } from "../lib/apiBase.js";
import { trackEvent } from "../lib/analytics.js";
import { InstagramIcon, LinkedInIcon, LinkIcon, MoreIcon, ShareIcon, WhatsAppIcon, XIcon, shareLinks, shareToInstagram } from "./ShareIcons.js";

interface ShareMenuProps {
  url: string;
  title: string;
  summary: string;
  questionId?: string;
  compact?: boolean;
  /** The labelled "Share" pill used on question cards. */
  pill?: boolean;
  /** Open the menu above the trigger — for triggers near the bottom of a card. */
  dropUp?: boolean;
  label?: string;
  /** Shown at the top of the menu — e.g. that the link is also a group invite. */
  note?: string;
  /** WhatsApp message, when `summary` would repeat what the link preview already shows. */
  whatsappText?: string;
}

/** The actual dropdown UI, shared by ShareButton (a question) and
 * SharePredictionButton (one user's own vote on a question) — they only
 * differ in which URL/title/summary they hand in. */
export function ShareMenu({ url, title, summary, questionId, compact, pill, dropUp, label = "Share", note, whatsappText }: ShareMenuProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [instaCopied, setInstaCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const trackShare = (channel: string) => trackEvent("share_click", { questionId, meta: { channel } });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (open) warmShareCard(url);
  }, [open, url]);

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        trackShare("native");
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
    trackShare("copy");
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const links = shareLinks(url, `${title} — ${summary}`, whatsappText ?? summary);
  const canNativeShare = typeof navigator !== "undefined" && "share" in navigator;

  const triggerClass = pill ? "share-pill" : compact ? "share-button__icon" : "btn btn--ghost";

  return (
    <div className="share-button" ref={containerRef} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={triggerClass} onClick={() => setOpen((v) => !v)} aria-label={label} aria-expanded={open}>
        {compact ? (
          <ShareIcon size={16} />
        ) : (
          <>
            <ShareIcon /> {label}
          </>
        )}
      </button>
      {open && (
        <div className={`share-button__dropdown ${dropUp ? "share-button__dropdown--up" : ""}`}>
          {note && <p className="share-button__invite-note">{note}</p>}
          <a
            className="share-button__item share-button__item--primary"
            href={links.whatsapp}
            target="_blank"
            rel="noreferrer"
            onClick={() => trackShare("whatsapp")}
          >
            <span className="share-channel share-channel--whatsapp">
              <WhatsAppIcon />
            </span>
            WhatsApp
          </a>
          <a className="share-button__item" href={links.x} target="_blank" rel="noreferrer" onClick={() => trackShare("x")}>
            <span className="share-channel share-channel--x">
              <XIcon />
            </span>
            X (Twitter)
          </a>
          <a className="share-button__item" href={links.linkedin} target="_blank" rel="noreferrer" onClick={() => trackShare("linkedin")}>
            <span className="share-channel share-channel--linkedin">
              <LinkedInIcon />
            </span>
            LinkedIn
          </a>
          <button
            type="button"
            className="share-button__item"
            onClick={async () => {
              trackShare("instagram");
              setInstaCopied((await shareToInstagram(url, `${title} — ${summary}`)) === "copied");
            }}
          >
            <span className="share-channel share-channel--instagram">
              <InstagramIcon />
            </span>
            Instagram
          </button>
          <button type="button" className="share-button__item" onClick={handleCopy}>
            <span className="share-channel share-channel--link">
              <LinkIcon />
            </span>
            {copied ? "Link copied!" : "Copy link"}
          </button>
          {canNativeShare && (
            <button type="button" className="share-button__item" onClick={handleNativeShare}>
              <span className="share-channel share-channel--link">
                <MoreIcon />
              </span>
              More apps
            </button>
          )}
          {instaCopied && (
            <p className="share-button__note">Link copied. Paste it into an Instagram DM, your Story's link sticker or your bio.</p>
          )}
        </div>
      )}
    </div>
  );
}
