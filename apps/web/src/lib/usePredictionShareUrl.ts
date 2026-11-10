import { useEffect, useState } from "react";
import { api } from "./api.js";
import { getPredictionShareUrl } from "./apiBase.js";
import { useAuth } from "./AuthContext.js";

/** The signed, public link to the viewer's own prediction card on one
 * question — null until it loads, or if the viewer hasn't predicted. */
export function usePredictionShareUrl(questionId: string): string | null {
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
  return getPredictionShareUrl(questionId, user.id, signature, user.referralCode);
}
