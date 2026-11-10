import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { NotificationDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { formatTimeAgo } from "../lib/time.js";

const POLL_INTERVAL_MS = 30_000;

export function NotificationBell() {
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const refresh = () => {
    api
      .getNotifications()
      .then((res) => {
        setNotifications(res.notifications);
        setUnreadCount(res.unreadCount);
      })
      .catch(() => {
        // silent — notifications are a non-critical enhancement
      });
  };

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleToggle = () => setOpen((o) => !o);

  const handleMarkAllRead = async () => {
    await api.markNotificationsRead();
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
  };

  return (
    <div className="notification-bell" ref={containerRef}>
      <button className="notification-bell__trigger" onClick={handleToggle} aria-label="Notifications">
        🔔
        {unreadCount > 0 && <span className="notification-bell__badge">{unreadCount}</span>}
      </button>
      {open && (
        <div className="notification-bell__dropdown">
          <div className="notification-bell__header">
            <strong>Notifications</strong>
            {unreadCount > 0 && (
              <button className="notification-bell__mark-read" onClick={handleMarkAllRead}>
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="muted-text" style={{ padding: "12px 14px" }}>
              Nothing yet — follow a question to get notified when it's approved or resolved.
            </p>
          ) : (
            <div className="notification-bell__list">
              {notifications.map((n) => (
                <Link
                  key={n.id}
                  to={`/questions/${n.questionId}`}
                  className={`notification-item ${n.readAt ? "" : "notification-item--unread"}`}
                  onClick={() => setOpen(false)}
                >
                  <p className="notification-item__message">{n.message}</p>
                  <span className="muted-text">{formatTimeAgo(n.createdAt)}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
