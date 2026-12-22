import { useEffect, useState } from "react";
import type { GroupSummaryDTO } from "@mitro/shared";
import { getGroupShareUrl, getShareCardImageUrl, warmShareCard } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { trackEvent } from "../lib/analytics.js";
import { InstagramIcon, LinkedInIcon, LinkIcon, MoreIcon, WhatsAppIcon, XIcon, shareLinks, shareToInstagram } from "./ShareIcons.js";

type InviteGroup = Pick<GroupSummaryDTO, "name" | "inviteCode">;

export function circleInviteUrl(inviteCode: string, ref?: string | null): string {
  return `${window.location.origin}/groups/join/${inviteCode}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
}

/** The invite card, WhatsApp up front, then X, Instagram, LinkedIn, copy and the phone's share sheet. */
export function CircleInvitePanel({ group }: { group: InviteGroup }) {
  const { user } = useAuth();
  const [copied, setCopied] = useState<"link" | "instagram" | null>(null);
  const [cardLoaded, setCardLoaded] = useState(false);
  const [cardFailed, setCardFailed] = useState(false);
  const ref = user?.referralCode;
  const url = circleInviteUrl(group.inviteCode, ref);
  const shareUrl = getGroupShareUrl(group.inviteCode, ref);
  const card = getShareCardImageUrl(shareUrl);
  const text = `Join "${group.name}" on Mitro. Make your calls and let's see who really knows 👇`;
  const links = shareLinks(url, `Join "${group.name}" on Mitro. Make your calls and let's see who really knows.`, text);

  useEffect(() => {
    setCardLoaded(false);
    setCardFailed(false);
    warmShareCard(shareUrl);
  }, [shareUrl]);

  const flashCopied = (what: "link" | "instagram") => {
    setCopied(what);
    setTimeout(() => setCopied(null), what === "instagram" ? 5000 : 2000);
  };
  const trackInvite = (channel: string) => trackEvent("invite_sent", { meta: { kind: "circle", channel } });
  const copy = async () => {
    trackInvite("copy");
    await navigator.clipboard.writeText(url);
    flashCopied("link");
  };
  const instagram = async () => {
    trackInvite("instagram");
    if ((await shareToInstagram(url, text)) === "copied") flashCopied("instagram");
  };
  const nativeShare = () => {
    trackInvite("native");
    void navigator.share?.({ title: `Join ${group.name} on Mitro`, text, url }).catch(() => {});
  };

  return (
    <div className="cinv">
      {card && !cardFailed && (
        <div className={`cinv__card-wrap${cardLoaded ? " is-loaded" : ""}`}>
          {!cardLoaded && (
            <div className="cinv__card-fallback" aria-hidden="true">
              <span className="cinv__card-badge">🔒 Private circle invite</span>
              <strong>{group.name}</strong>
              <span>Make your calls &amp; see who really called it · Mitro</span>
            </div>
          )}
          <img
            className="cinv__card"
            src={card}
            alt={`Invite card for ${group.name}`}
            width={1200}
            height={630}
            onLoad={() => setCardLoaded(true)}
            onError={() => setCardFailed(true)}
          />
        </div>
      )}
      <a className="btn btn--whatsapp cinv__wa" href={links.whatsapp} target="_blank" rel="noopener noreferrer" onClick={() => trackInvite("whatsapp")}>
        <WhatsAppIcon size={18} /> Invite on WhatsApp
      </a>
      <div className="cinv__channels" role="group" aria-label="More ways to invite">
        <a href={links.x} target="_blank" rel="noopener noreferrer" onClick={() => trackInvite("x")}>
          <span className="share-channel share-channel--x">
            <XIcon />
          </span>
          X
        </a>
        <button type="button" onClick={instagram}>
          <span className="share-channel share-channel--instagram">
            <InstagramIcon />
          </span>
          Instagram
        </button>
        <a href={links.linkedin} target="_blank" rel="noopener noreferrer" onClick={() => trackInvite("linkedin")}>
          <span className="share-channel share-channel--linkedin">
            <LinkedInIcon />
          </span>
          LinkedIn
        </a>
        <button type="button" onClick={copy}>
          <span className="share-channel share-channel--link">
            <LinkIcon />
          </span>
          {copied === "link" ? "Copied" : "Copy link"}
        </button>
        {typeof navigator.share === "function" && (
          <button type="button" onClick={nativeShare}>
            <span className="share-channel share-channel--link">
              <MoreIcon />
            </span>
            More
          </button>
        )}
      </div>
      {copied === "instagram" && (
        <p className="cinv__note">Link copied. Paste it into an Instagram DM, your Story's link sticker or your bio.</p>
      )}
    </div>
  );
}

/** The invite as a sheet: right after a circle is created (`justCreated`), or from an Invite button. */
export function CircleInviteSheet({
  group,
  onClose,
  justCreated = true,
}: {
  group: InviteGroup;
  onClose: () => void;
  justCreated?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="csheet" role="presentation" onClick={onClose}>
      <div className="csheet__panel card" role="dialog" aria-modal="true" aria-labelledby="csheet-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="csheet__close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 id="csheet-title">{justCreated ? `${group.name} is ready` : `Invite people to ${group.name}`}</h2>
        <p>
          {justCreated
            ? "A circle is only as fun as its people. Send the invite to your group chat and the card shows up right in it."
            : "Send the link wherever your people are. Anyone with it can join and start calling."}
        </p>
        <CircleInvitePanel group={group} />
        <button type="button" className="csheet__skip" onClick={onClose}>
          {justCreated ? "I'll invite people later" : "Done"}
        </button>
      </div>
    </div>
  );
}
