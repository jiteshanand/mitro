import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/AuthContext.js";

export function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  if (!user) return null;

  return (
    <div className="user-menu" ref={containerRef}>
      <button type="button" className="user-menu__trigger" onClick={() => setOpen((o) => !o)}>
        <span className="user-menu__avatar">{user.displayName.charAt(0).toUpperCase()}</span>
        <span className="user-menu__name">{user.displayName}</span>
        <span aria-hidden="true" className="user-menu__chevron">
          ⌄
        </span>
      </button>
      {open && (
        <div className="user-menu__dropdown">
          <Link className="user-menu__item" to="/me" onClick={() => setOpen(false)}>
            My profile
          </Link>
          <Link className="user-menu__item" to="/me/questions" onClick={() => setOpen(false)}>
            My questions
          </Link>
          <Link className="user-menu__item" to="/me/predictions" onClick={() => setOpen(false)}>
            My predictions
          </Link>
          <Link className="user-menu__item" to="/me/challenges" onClick={() => setOpen(false)}>
            My challenges
          </Link>
          <button
            type="button"
            className="user-menu__item"
            onClick={() => {
              setOpen(false);
              logout();
            }}
          >
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
