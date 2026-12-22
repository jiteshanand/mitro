import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";

export function RulesPage() {
  const { user } = useAuth();
  const [appealText, setAppealText] = useState("");
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const submitAppeal = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.submitSafetyAppeal(appealText);
      setStatusMsg(res.message);
      setAppealText("");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Could not submit appeal");
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ maxWidth: 740, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="card">
        <h1 style={{ marginTop: 0 }}>Mitro Community Rules &amp; Safety</h1>
        <p className="muted-text">
          Mitro is a friendly, high-signal place to call real-world outcomes. Play hard on predictions, never on people.
        </p>

        <h3>What is not allowed</h3>
        <ul style={{ lineHeight: 1.65 }}>
          <li><strong>Spam &amp; scams:</strong> phishing links, promotional spam, or coordinated manipulation.</li>
          <li><strong>Harassment, abuse &amp; hate:</strong> personal attacks, threats, doxxing, or hate speech.</li>
          <li><strong>Sexual or illegal content:</strong> explicit material or anything unlawful.</li>
          <li><strong>Impersonation &amp; resolution misinformation:</strong> pretending to be someone else or fabricating evidence on resolved/closing questions.</li>
        </ul>

        <h3>How reporting, blocking &amp; moderation work</h3>
        <ul style={{ lineHeight: 1.65 }}>
          <li><strong>Reports are private:</strong> your name is never shared with the reported user or shown publicly.</li>
          <li><strong>Zero points impact:</strong> reporting or blocking never changes anyone’s Mitro points or leaderboard rank.</li>
          <li><strong>Auto-hide threshold:</strong> content reported by <strong>3 distinct eligible members</strong> (accounts ≥24h old with ≥1 call) is automatically hidden pending moderator review; existing calls and points are frozen, not deleted.</li>
          <li><strong>Block &amp; mute:</strong> blocking is one-way and silent — it removes follows both ways and stops direct social interactions. Manage anytime at <Link to="/me#blocked">/me#blocked</Link>.</li>
        </ul>

        <h3>Grievance contact</h3>
        <p className="muted-text" style={{ marginBottom: 0 }}>
          For safety or takedown concerns, use the in-app Report button or contact our moderator at{" "}
          <a href="mailto:safety@mitro.social">safety@mitro.social</a>.
        </p>
      </section>

      <section id="appeal" className="card">
        <h2 style={{ marginTop: 0 }}>Submit a moderation appeal</h2>
        {!user ? (
          <p className="muted-text">
            Please <Link to="/login">sign in</Link> to submit an appeal, or email{" "}
            <a href="mailto:safety@mitro.social">safety@mitro.social</a>.
          </p>
        ) : (
          <form onSubmit={submitAppeal} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <p className="muted-text" style={{ margin: 0, fontSize: 13.5 }}>
              If your content was hidden/removed or your account was warned or suspended and you believe it was a mistake,
              explain briefly below.
            </p>
            <textarea
              rows={4}
              minLength={10}
              maxLength={1000}
              required
              value={appealText}
              onChange={(e) => setAppealText(e.target.value)}
              placeholder="Share context for our moderator to review…"
            />
            {errMsg && <p className="error-text" style={{ margin: 0 }}>{errMsg}</p>}
            {statusMsg && <p style={{ margin: 0, color: "var(--good)", fontWeight: 600 }}>✓ {statusMsg}</p>}
            <div>
              <button type="submit" className="btn btn--primary" disabled={sending}>
                {sending ? "Sending…" : "Submit appeal"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
