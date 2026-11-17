import { env } from "./env.js";

interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export async function sendEmail(email: Email): Promise<void> {
  if (!env.resendApiKey) {
    console.info(`[email:dev] to=${email.to} subject="${email.subject}"\n${email.text}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.emailFrom, to: [email.to], subject: email.subject, text: email.text, html: email.html }),
  });
  if (!res.ok) throw new Error(`Email send failed (${res.status}): ${await res.text()}`);
}

const COPY = {
  verify: {
    subject: "Your Mitro verification code",
    lead: "Use this code to verify your email and finish signing in to Mitro.",
  },
  reset: {
    subject: "Your Mitro password reset code",
    lead: "Use this code to reset your Mitro password.",
  },
} as const;

export function codeEmail(purpose: keyof typeof COPY, to: string, code: string, ttlMinutes: number): Email {
  const { subject, lead } = COPY[purpose];
  const footer = `The code expires in ${ttlMinutes} minutes. If you didn't request it, you can ignore this email.`;
  return {
    to,
    subject,
    text: `${lead}\n\n${code}\n\n${footer}`,
    html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:420px;margin:0 auto;padding:24px;color:#0f172a">
  <div style="font-weight:800;font-size:20px;margin-bottom:16px">Mitro</div>
  <p style="margin:0 0 16px">${lead}</p>
  <div style="font-size:32px;font-weight:800;letter-spacing:8px;padding:16px;background:#f1f5f9;border-radius:12px;text-align:center">${code}</div>
  <p style="margin:16px 0 0;color:#64748b;font-size:13px">${footer}</p>
</div>`,
  };
}
