import { useState } from "react";
import { api } from "../lib/api.js";

interface FollowButtonProps {
  questionId: string;
  isFollowing: boolean;
}

export function FollowButton({ questionId, isFollowing: initial }: FollowButtonProps) {
  const [isFollowing, setIsFollowing] = useState(initial);
  const [pending, setPending] = useState(false);

  const toggle = async () => {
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
    <button className={`btn btn--ghost follow-btn ${isFollowing ? "follow-btn--active" : ""}`} onClick={toggle} disabled={pending}>
      {isFollowing ? "Following" : "Follow"}
    </button>
  );
}
