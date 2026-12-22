import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { NotificationCategory, NotificationDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { trackEvent } from "../lib/analytics.js";
import { formatTimeIst, isTodayIst } from "../lib/time.js";
import { mutePrefKeyForType, notificationIcon } from "../components/NotificationBell.js";

type FilterKey = "ALL" | NotificationCategory;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "RESULTS", label: "Results" },
  { key: "CIRCLES", label: "Circles" },
  { key: "SOCIAL", label: "Social" },
  { key: "SYSTEM", label: "System" },
];

export function NotificationsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback((f: FilterKey) => {
    setLoading(true);
    api
      .getNotifications(f, 100)
      .then((res) => {
        setNotifications(res.notifications);
        setUnreadCount(res.unreadCount);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(filter);
  }, [filter, load]);

  useEffect(() => {
    trackEvent("notification_open", { meta: { source: "page" } });
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  };

  const handleMarkAllRead = async () => {
    await api.markNotificationsRead();
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
    trackEvent("mark_all_read", { meta: { source: "page" } });
  };

  const handleClearRead = async () => {
    const res = await api.clearReadNotifications();
    setNotifications((prev) => prev.filter((n) => !n.readAt));
    showToast(res.deletedCount > 0 ? `Cleared ${res.deletedCount} read notification(s)` : "No read notifications to clear");
  };

  const handleOpenItem = async (n: NotificationDTO) => {
    trackEvent("notification_deep_link_click", {
      questionId: n.questionId ?? undefined,
      meta: { type: n.type, target: n.deepLink, source: "page" },
    });
    if (!n.readAt) {
      setUnreadCount((c) => Math.max(0, c - 1));
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      api.markNotificationRead(n.id).then((res) => setUnreadCount(res.unreadCount)).catch(() => {});
    }
    navigate(n.deepLink);
  };

  const handleMuteType = async (n: NotificationDTO) => {
    const key = mutePrefKeyForType(n.type);
    setMenuId(null);
    if (!key) return;
    await api.updateNotificationPrefs({ [key]: false });
    trackEvent("mute_type", { meta: { type: n.type, prefKey: key } });
    showToast(`Muted ${n.title.toLowerCase()} alerts`);
  };

  const handleMuteCircle = async (n: NotificationDTO) => {
    setMenuId(null);
    if (!n.groupId) return;
    await api.muteCircleNotifications(n.groupId, true);
    trackEvent("mute_circle", { meta: { groupId: n.groupId } });
    showToast(`Muted ${n.groupName ?? "this circle"}`);
  };

  const todayItems = notifications.filter((n) => isTodayIst(n.createdAt));
  const earlierItems = notifications.filter((n) => !isTodayIst(n.createdAt));
  const hasRead = notifications.some((n) => Boolean(n.readAt));

  const renderSection = (label: string, items: NotificationDTO[]) => {
    if (items.length === 0) return null;
    return (
      <section className="card notif-centre__group">
        <div className="notif-group__label">{label}</div>
        {items.map((n) => (
          <div key={n.id} className={`notification-item ${n.readAt ? "" : "notification-item--unread"}`}>
            <button type="button" className="notification-item__main" onClick={() => handleOpenItem(n)}>
              <span className="notification-item__icon" aria-hidden="true">
                {notificationIcon(n.type)}
              </span>
              <span className="notification-item__body">
                <span className="notification-item__title-row">
                  <strong className="notification-item__title">{n.title}</strong>
                  {!n.readAt && <span className="notification-item__dot" aria-label="Unread" />}
                </span>
                <span className="notification-item__message">{n.message}</span>
                <span className="notification-item__time">{formatTimeIst(n.createdAt)}</span>
              </span>
            </button>
            <div className="notification-item__menu-wrap">
              <button
                type="button"
                className="notification-item__menu-btn"
                aria-label="Notification actions"
                onClick={() => setMenuId((cur) => (cur === n.id ? null : n.id))}
              >
                ⋯
              </button>
              {menuId === n.id && (
                <div className="notification-item__menu">
                  <button type="button" onClick={() => handleMuteType(n)}>
                    Mute this type
                  </button>
                  {n.groupId && (
                    <button type="button" onClick={() => handleMuteCircle(n)}>
                      Mute {n.groupName ?? "this circle"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </section>
    );
  };

  return (
    <div className="notif-centre">
      <div className="notif-centre__head">
        <div>
          <h1>Notifications</h1>
          <p className="muted-text" style={{ margin: "2px 0 0" }}>
            {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
          </p>
        </div>
        <div className="notif-centre__actions">
          {unreadCount > 0 && (
            <button type="button" className="btn btn--ghost" onClick={handleMarkAllRead}>
              Mark all read
            </button>
          )}
          {hasRead && (
            <button type="button" className="btn btn--ghost" onClick={handleClearRead}>
              Clear read
            </button>
          )}
          <Link to="/me#notifications" className="btn btn--ghost">
            Preferences
          </Link>
        </div>
      </div>

      <div className="notif-centre__filters" role="tablist" aria-label="Filter notifications">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            className={`notif-filter-pill${filter === f.key ? " is-active" : ""}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {toast && <div className="card notif-centre__toast">✓ {toast}</div>}

      {loading ? (
        <p className="muted-text">Loading notifications…</p>
      ) : notifications.length === 0 ? (
        <div className="card notif-centre__empty">
          <p style={{ margin: "0 0 12px" }}>
            No notifications yet. Make a call and we’ll tell you when it resolves.
          </p>
          <Link to="/" className="btn btn--primary">
            Explore open questions
          </Link>
        </div>
      ) : (
        <>
          {renderSection("Today", todayItems)}
          {renderSection("Earlier", earlierItems)}
        </>
      )}
    </div>
  );
}
