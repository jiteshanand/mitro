import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { NotificationDTO, NotificationPrefsDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { formatTimeAgo } from "../lib/time.js";

const POLL_INTERVAL_MS = 30_000;

function notificationHref(n: NotificationDTO): string {
  if (n.questionId) return `/questions/${n.questionId}`;
  if (n.groupId) return `/groups/${n.groupId}`;
  return "/me/stats";
}

export function NotificationBell() {
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefsDTO | null>(null);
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
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setShowPrefs(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleToggle = () => {
    setOpen((o) => !o);
    setShowPrefs(false);
  };

  const openPrefs = () => {
    const next = !showPrefs;
    setShowPrefs(next);
    if (next && !prefs) {
      api.getNotificationPrefs().then(setPrefs).catch(() => {});
    }
  };

  const togglePref = async (key: keyof NotificationPrefsDTO) => {
    if (!prefs) return;
    const nextVal = !prefs[key];
    setPrefs({ ...prefs, [key]: nextVal });
    try {
      const saved = await api.updateNotificationPrefs({ [key]: nextVal });
      setPrefs(saved);
    } catch {
      setPrefs(prefs);
    }
  };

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
            <strong>{showPrefs ? "Notification preferences" : "Notifications"}</strong>
            <div className="notification-bell__header-actions">
              {!showPrefs && unreadCount > 0 && (
                <button className="notification-bell__mark-read" onClick={handleMarkAllRead}>
                  Mark all read
                </button>
              )}
              <button
                type="button"
                className="notification-bell__mark-read"
                onClick={openPrefs}
                aria-label="Notification preferences"
              >
                {showPrefs ? "Done" : "Preferences"}
              </button>
            </div>
          </div>

          {showPrefs ? (
            <div className="notification-prefs">
              {!prefs ? (
                <p className="muted-text" style={{ margin: 0 }}>
                  Loading preferences…
                </p>
              ) : (
                <>
                  <label className="notification-prefs__row">
                    <span>Result reveals &amp; corrections</span>
                    <input type="checkbox" checked={prefs.notifyResults} onChange={() => togglePref("notifyResults")} />
                  </label>
                  <label className="notification-prefs__row">
                    <span>Circle weekly winner</span>
                    <input
                      type="checkbox"
                      checked={prefs.notifyCircleWeekly}
                      onChange={() => togglePref("notifyCircleWeekly")}
                    />
                  </label>
                  <label className="notification-prefs__row">
                    <span>Points &amp; call milestones</span>
                    <input
                      type="checkbox"
                      checked={prefs.notifyMilestones}
                      onChange={() => togglePref("notifyMilestones")}
                    />
                  </label>
                </>
              )}
            </div>
          ) : notifications.length === 0 ? (
            <p className="muted-text" style={{ padding: "12px 14px" }}>
              Nothing yet — call or follow a question to get notified when results reveal.
            </p>
          ) : (
            <div className="notification-bell__list">
              {notifications.map((n) => (
                <Link
                  key={n.id}
                  to={notificationHref(n)}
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
