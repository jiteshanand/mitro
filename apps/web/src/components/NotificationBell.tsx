import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { NotificationDTO, NotificationPrefsDTO, NotificationType } from "@mitro/shared";
import { api } from "../lib/api.js";
import { trackEvent } from "../lib/analytics.js";
import { formatTimeIst, isTodayIst } from "../lib/time.js";

const POLL_INTERVAL_MS = 30_000;

export function notificationIcon(type: NotificationType): string {
  switch (type) {
    case "QUESTION_RESOLVED":
      return "🎯";
    case "QUESTION_WITHDRAWN":
      return "⚠️";
    case "CLOSING_SOON":
      return "⏰";
    case "MILESTONE_REACHED":
      return "🏅";
    case "CIRCLE_WEEKLY_WINNER":
      return "👑";
    case "CIRCLE_NEW_QUESTION":
      return "💬";
    case "FLASH_LIVE":
      return "⚡";
    case "CIRCLE_MEMBER_JOINED":
      return "👋";
    case "CIRCLE_NUDGE":
      return "👉";
    case "NEW_FOLLOWER":
      return "👤";
    case "FOLLOWED_CALL_RESOLVED":
      return "🔥";
    case "CHALLENGE_ACCEPTED":
      return "⚔️";
    default:
      return "🔔";
  }
}

export function mutePrefKeyForType(type: NotificationType): keyof NotificationPrefsDTO | null {
  switch (type) {
    case "QUESTION_RESOLVED":
    case "QUESTION_WITHDRAWN":
      return "notifyResults";
    case "CLOSING_SOON":
      return "notifyClosingSoon";
    case "FLASH_LIVE":
      return "notifyFlash";
    case "MILESTONE_REACHED":
      return "notifyMilestones";
    case "CIRCLE_WEEKLY_WINNER":
      return "notifyCircleWeekly";
    case "CIRCLE_NEW_QUESTION":
    case "CIRCLE_MEMBER_JOINED":
    case "CIRCLE_NUDGE":
      return "notifyCircles";
    case "NEW_FOLLOWER":
    case "FOLLOWED_CALL_RESOLVED":
    case "CHALLENGE_ACCEPTED":
      return "notifySocial";
    default:
      return "notifySystem";
  }
}

export function NotificationBell() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const refresh = () => {
    api
      .getNotifications("ALL", 20)
      .then((res) => {
        setNotifications(res.notifications);
        setUnreadCount(res.unreadCount);
      })
      .catch(() => {});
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
        setMenuId(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    setMenuId(null);
    if (next) {
      refresh();
      trackEvent("notification_open", { meta: { source: "bell", unreadCount } });
    }
  };

  const handleMarkAllRead = async () => {
    await api.markNotificationsRead();
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
    trackEvent("mark_all_read", { meta: { source: "bell" } });
  };

  const handleOpenItem = async (n: NotificationDTO) => {
    setOpen(false);
    setMenuId(null);
    trackEvent("notification_deep_link_click", {
      questionId: n.questionId ?? undefined,
      meta: { type: n.type, target: n.deepLink },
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
    showToast(`Muted ${n.groupName ?? "circle"}`);
  };

  const todayItems = notifications.filter((n) => isTodayIst(n.createdAt));
  const earlierItems = notifications.filter((n) => !isTodayIst(n.createdAt));

  const renderGroup = (label: string, items: NotificationDTO[]) => {
    if (items.length === 0) return null;
    return (
      <div className="notif-group">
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
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuId((cur) => (cur === n.id ? null : n.id));
                }}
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
      </div>
    );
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
            <div className="notification-bell__header-actions">
              {unreadCount > 0 && (
                <button className="notification-bell__mark-read" onClick={handleMarkAllRead}>
                  Mark all read
                </button>
              )}
              <Link
                to="/me#notifications"
                className="notification-bell__mark-read"
                onClick={() => setOpen(false)}
              >
                Preferences
              </Link>
            </div>
          </div>

          {toast && <div className="notification-bell__toast">✓ {toast}</div>}

          {notifications.length === 0 ? (
            <p className="muted-text" style={{ padding: "14px 16px", margin: 0 }}>
              No notifications yet. Make a call and we’ll tell you when it resolves.
            </p>
          ) : (
            <div className="notification-bell__list">
              {renderGroup("Today", todayItems)}
              {renderGroup("Earlier", earlierItems)}
            </div>
          )}

          <div className="notification-bell__footer">
            <Link to="/notifications" onClick={() => setOpen(false)}>
              View all notifications →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
