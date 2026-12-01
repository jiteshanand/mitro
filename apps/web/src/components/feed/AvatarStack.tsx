const PALETTES = ["av--blue", "av--emerald", "av--amber", "av--violet", "av--rose"];

/** Up to three voter initials and "+N called" for the rest. */
export function AvatarStack({ initials, total, dark }: { initials: string[]; total: number; dark?: boolean }) {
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
        {total === 0 ? "Be the first" : extra > 0 && shown.length > 0 ? `+${extra} called` : `${total} called`}
      </span>
    </div>
  );
}
