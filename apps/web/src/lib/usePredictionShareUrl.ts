import { useEffect, useState } from "react";
import { api } from "./api.js";
import { getPredictionCardImageUrl, getPredictionShareUrl } from "./apiBase.js";
import { useAuth } from "./AuthContext.js";

export interface PredictionShare {
  /** The signed public link — unfurls into the card on WhatsApp/X/etc. */
  url: string;
  /** The card image itself. */
  imageUrl: string;
}

/** The viewer's own prediction card on one question — null until it loads,
 * or if the viewer hasn't predicted. */
export function usePredictionShare(questionId: string): PredictionShare | null {
  const { user } = useAuth();
  const [signature, setSignature] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api
      .getPredictionShareSignature(questionId)
      .then((res) => !cancelled && setSignature(res.signature))
      .catch(() => !cancelled && setSignature(null));
    return () => {
      cancelled = true;
    };
  }, [questionId, user]);

  if (!user || !signature) return null;
  return {
    url: getPredictionShareUrl(questionId, user.id, signature, user.referralCode),
    imageUrl: getPredictionCardImageUrl(questionId, user.id, signature),
  };
}

export function usePredictionShareUrl(questionId: string): string | null {
  return usePredictionShare(questionId)?.url ?? null;
}
