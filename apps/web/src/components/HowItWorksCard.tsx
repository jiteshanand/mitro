const VOTING_STEPS = [
  "Pick a side — Yes or No, or one of two options — then set how confident you are (50–100%).",
  "Your confidence is weighted into the question's live consensus score.",
  "You can change your vote any time before the question closes.",
];

const RESOLUTION_POINTS = [
  "Every question states its resolution criteria up front — read it before voting.",
  "New questions sit in a moderation queue until an admin approves them — unless you've earned trusted-asker status (see below), in which case they go live immediately. Questions asked inside a private group skip moderation entirely and go live for the group straight away.",
  "After the close date, an admin resolves the question against that stated criteria (private group questions are resolved by the asker or the group owner).",
  "Voters whose confidence matched the outcome build a higher accuracy score over time.",
];

const ASKING_SCORE_POINTS = [
  "Kicks in once you have 3+ approved questions.",
  "Driven by two things: how well other members rate your questions (the ⭐ rating) and how much engagement they draw (vote count).",
  "A 4.5★ average or better earns a \"Highly Rated\" badge; a top-10 score earns \"Top 10 Asker.\"",
  "5+ approved questions, a clean record (none ever rejected), and a 4.0★+ average earns \"trusted asker\" status — your future questions skip the moderation queue and go live instantly.",
];

const PREDICTING_SCORE_POINTS = [
  "You appear on the main leaderboards once you have 20+ resolved votes.",
  "Accuracy is simply the share of your resolved calls that went your way.",
  "Forecast rating is based on how close your confidence was to the actual outcome — a confident, correct call scores higher than a hedge, and a confident, wrong call scores lower.",
  "80%+ accuracy earns a \"Sharpshooter\" badge; a top-10 score earns \"Top 10 Caller.\"",
];

const STREAK_POINTS = [
  "Cast at least one vote on any question each day to keep your streak alive — it shows up as a 🔥 next to your name once it's running.",
  "A streak doesn't break until a full day (midnight to midnight IST) passes with no vote.",
];

export function HowItWorksCard() {
  return (
    <aside className="card how-it-works">
      <div className="how-it-works__header">
        <span className="how-it-works__icon" aria-hidden="true">
          💡
        </span>
        <h3 className="how-it-works__title">What is Mitro?</h3>
      </div>
      <p className="how-it-works__lede">
        Mitro ("friends") is a community-driven platform built to capture the true pulse of the nation.
        Engage with trending questions, lock in your final opinions, debate with peers, and follow
        real-world results. No money changes hands — build your reputation for having the sharpest
        intuition and see who actually calls it right.
      </p>

      <h4 className="how-it-works__subhead">How it works</h4>
      <ol className="how-it-works__steps">
        {VOTING_STEPS.map((step, i) => (
          <li key={step}>
            <span className="how-it-works__step-num">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>

      <h4 className="how-it-works__subhead">How a question gets resolved</h4>
      <ul className="how-it-works__checklist">
        {RESOLUTION_POINTS.map((point) => (
          <li key={point}>
            <span aria-hidden="true">✓</span>
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <h4 className="how-it-works__subhead">Your asking score</h4>
      <ul className="how-it-works__checklist">
        {ASKING_SCORE_POINTS.map((point) => (
          <li key={point}>
            <span aria-hidden="true">✓</span>
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <h4 className="how-it-works__subhead">Your predicting score (accuracy)</h4>
      <ul className="how-it-works__checklist">
        {PREDICTING_SCORE_POINTS.map((point) => (
          <li key={point}>
            <span aria-hidden="true">✓</span>
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <h4 className="how-it-works__subhead">Streaks</h4>
      <ul className="how-it-works__checklist">
        {STREAK_POINTS.map((point) => (
          <li key={point}>
            <span aria-hidden="true">✓</span>
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <div className="how-it-works__cta">
        <span aria-hidden="true">🏆</span>
        <div>
          <strong>Sharpest intuition wins.</strong>
          <p>Join the community and make your voice count.</p>
        </div>
      </div>
    </aside>
  );
}
