import { Link } from "react-router-dom";
import { HowItWorksCard } from "../components/HowItWorksCard.js";

export function AboutPage() {
  return (
    <div style={{ maxWidth: 680, margin: "0 auto" }}>
      <div className="card">
        <h2 style={{ marginTop: 0, marginBottom: 4 }}>About Mitro</h2>
        <p style={{ color: "var(--series-1)", fontWeight: 600, marginTop: 0 }}>
          Mitro — Where Indians ask the real questions.
        </p>
        <p style={{ color: "var(--text-secondary)" }}>
          Mitro — "friends" in Hindi — is a community-driven platform designed to capture the true pulse of
          the nation. Built for Gen Z and Millennials, it's a streamlined space to engage with trending
          questions, lock in your final opinions, debate with peers, and follow real-world results. Build
          your reputation for having the sharpest intuition and see who actually calls it right.
        </p>
        <p style={{ color: "var(--text-secondary)" }}>
          Members vote Yes or No on a question and attach a confidence level (50–100%) to that vote. Those
          confidence-weighted votes combine into a live consensus score for each question, showing not just
          which way the community leans but how strongly it believes it.
        </p>
      </div>

      <HowItWorksCard />

      <p className="muted-text" style={{ textAlign: "center", fontSize: 13 }}>
        <Link to="/privacy">Privacy Policy</Link> · <Link to="/terms">Terms of Service</Link>
      </p>
    </div>
  );
}
