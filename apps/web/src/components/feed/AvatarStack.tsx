import { useAuth } from "../../lib/AuthContext.js";

const PALETTES = ["av--blue", "av--emerald", "av--amber", "av--violet", "av--rose"];

/** Up to three voter initials and "+N called" for signed-in users; logged-out pages
 * show only the explicit aggregate count ("6 called") with zero identity traces. */
export function AvatarStack({ initials, total, dark, members }: { initials: string[]; total: number; dark?: boolean; members?: boolean }) {
  const { user } = useAuth();
  if (!user) {
    return (
      <div className={`avatars${dark ? " is-dark" : ""}`}>
        <span className="avatars__count num">
          {members ? `${total} ${total === 1 ? "member" : "members"}` : total === 0 ? "Be the first" : `${total} called`}
        </span>
      </div>
    );
  }
  const shown = initials.slice(0, 3);
  const extra = Math.max(0, total - shown.length);
  return (
    <div className={`avatars${dark ? " is-dark" : ""}`}>
      {shown.length > 0 && (
        <div className="avatars__stack" aria-hidden="true">
          {shown.map((init, i) => (
            <span key={`${init}-${i}`} className={`avatars__a ${PALETTES[i % PALETTES.length]}`}>
              {init}
            </span>
          ))}
        </div>
      )}
      <span className="avatars__count num">
        {members
          ? extra > 0 && shown.length > 0
            ? `+${extra}`
            : null
          : total === 0
            ? "Be the first"
            : extra > 0 && shown.length > 0
              ? `+${extra} called`
              : `${total} called`}
      </span>
    </div>
  );
}
