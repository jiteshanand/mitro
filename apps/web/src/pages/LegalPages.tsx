import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export const CONTACT_EMAIL = "support@mitro.social";
const UPDATED = "17 November 2026";

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="card legal" style={{ maxWidth: 720, margin: "0 auto" }}>
      <h2 style={{ marginTop: 0, marginBottom: 4 }}>{title}</h2>
      <p className="muted-text" style={{ marginTop: 0 }}>
        Last updated {UPDATED}
      </p>
      {children}
      <p className="muted-text">
        Questions? Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        Mitro ("we") runs mitro.social, a community prediction platform. This page explains what we collect, why, and
        the choices you have.
      </p>

      <h3>What we collect</h3>
      <ul>
        <li>
          <strong>Account details:</strong> your email address, display name and, if you set one, a password (stored
          only as a one-way hash). If you sign in with Google, we receive your Google account ID, name and email
          address from Google. We don't receive your Google password or access to anything else in your Google
          account.
        </li>
        <li>
          <strong>Profile details you choose to add:</strong> preferred language, country, city/region and interests.
        </li>
        <li>
          <strong>What you do on Mitro:</strong> questions you ask, predictions and confidence levels, comments,
          ratings, reports, groups and challenges.
        </li>
        <li>
          <strong>Security data:</strong> the IP address used to sign up and to make requests, used to limit abuse
          (rate limits, fake-account detection).
        </li>
      </ul>

      <h3>How we use it</h3>
      <ul>
        <li>To run your account, show your predictions, scores and leaderboard positions.</li>
        <li>To verify your email and help you recover your account (we email you one-time codes).</li>
        <li>To recommend questions that match your interests and location.</li>
        <li>To keep Mitro safe: preventing spam, fake accounts and abuse.</li>
      </ul>
      <p>We don't sell your personal data or show third-party ads.</p>

      <h3>What others can see</h3>
      <p>
        Your display name, public questions, comments, scores and leaderboard positions are visible to other users.
        Your email address, language, location and interests are not shown publicly. Questions in a private group
        are visible only to that group's members.
      </p>

      <h3>Services we rely on</h3>
      <p>
        Google (sign-in), Cloudflare (hosting network, security and bot checks) and our email provider (sending
        verification and recovery codes). They process data only to provide those services to us.
      </p>

      <h3>Your choices</h3>
      <ul>
        <li>Edit your profile details at any time from your profile page.</li>
        <li>Link or unlink Google, and set or change your password, from your profile page.</li>
        <li>
          To get a copy of your data or delete your account, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{" "}
          from your account's address.
        </li>
      </ul>

      <h3>Retention</h3>
      <p>
        We keep your data while your account exists. When an account is deleted, its personal details are removed;
        aggregate statistics that no longer identify you may remain.
      </p>

      <h3>Changes</h3>
      <p>If we make significant changes to this policy, we'll let you know on the site before they take effect.</p>
    </LegalPage>
  );
}

export function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>By creating an account or using mitro.social you agree to these terms.</p>

      <h3>What Mitro is</h3>
      <p>
        Mitro is a free community platform for asking questions about future events and sharing predictions. It is
        for opinion and entertainment only: there is no betting, no money involved, and nothing on Mitro is
        financial, legal or other professional advice.
      </p>

      <h3>Your account</h3>
      <ul>
        <li>You must be at least 13 years old.</li>
        <li>Use a real email address you control, and keep your sign-in details secure.</li>
        <li>One person, one account. Don't create accounts to inflate votes, scores or rankings.</li>
      </ul>

      <h3>Your content</h3>
      <p>
        You keep ownership of the questions and comments you post, and give Mitro permission to display them on the
        platform and in share links. You're responsible for what you post.
      </p>

      <h3>Not allowed</h3>
      <ul>
        <li>Hate speech, harassment, threats, or content targeting people for who they are.</li>
        <li>Illegal content, sexual content, or content that endangers anyone.</li>
        <li>Misinformation presented as fact, impersonation, spam, or promotion.</li>
        <li>Automated access, scraping, or attempts to manipulate results or break the service.</li>
      </ul>
      <p>
        We may remove content or suspend accounts that break these rules. Questions are resolved by moderators based
        on the stated resolution criteria; disputes can be raised from the question page.
      </p>

      <h3>No guarantees</h3>
      <p>
        Mitro is provided as is. We work to keep it available and accurate but can't guarantee it will always be
        error-free or uninterrupted, and we aren't liable for decisions you make based on content here.
      </p>

      <h3>Changes</h3>
      <p>
        We may update these terms; continuing to use Mitro after changes means you accept them. See also our{" "}
        <Link to="/privacy">Privacy Policy</Link>.
      </p>
    </LegalPage>
  );
}
