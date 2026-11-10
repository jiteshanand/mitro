import { useState } from "react";
import { api } from "../lib/api.js";

interface BookmarkButtonProps {
  questionId: string;
  isFollowing: boolean;
}

export function BookmarkButton({ questionId, isFollowing: initial }: BookmarkButtonProps) {
  const [isFollowing, setIsFollowing] = useState(initial);
  const [pending, setPending] = useState(false);

  const toggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setPending(true);
    try {
      if (isFollowing) {
        await api.unfollowQuestion(questionId);
        setIsFollowing(false);
      } else {
        await api.followQuestion(questionId);
        setIsFollowing(true);
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <button
      type="button"
      className={`bookmark-btn ${isFollowing ? "bookmark-btn--active" : ""}`}
      onClick={toggle}
      disabled={pending}
      aria-label={isFollowing ? "Unfollow this question" : "Follow this question"}
      title={isFollowing ? "Following — click to unfollow" : "Follow to get notified"}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill={isFollowing ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
    </button>
  );
}
