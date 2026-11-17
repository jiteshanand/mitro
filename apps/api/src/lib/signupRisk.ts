import { prisma } from "./prisma.js";

// Throwaway-inbox providers. Signups from these are refused outright: an
// account must be reachable for recovery, and these are the main source of
// mass fake accounts.
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "1secmail.com",
  "1secmail.net",
  "1secmail.org",
  "burnermail.io",
  "discard.email",
  "dispostable.com",
  "emailondeck.com",
  "emltmp.com",
  "fakeinbox.com",
  "getnada.com",
  "grr.la",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "inboxkitten.com",
  "linshiyouxiang.net",
  "mail.tm",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailnesia.com",
  "mailpoof.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mytemp.email",
  "pokemail.net",
  "sharklasers.com",
  "spam4.me",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempail.com",
  "tempmail.com",
  "tempmail.dev",
  "tempmail.net",
  "tempmailo.com",
  "tempr.email",
  "throwawaymail.com",
  "tmpmail.net",
  "tmpmail.org",
  "trashmail.com",
  "trashmail.de",
  "trbvm.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
]);

export function isDisposableEmail(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  const parts = domain.split(".");
  // Match subdomains too (e.g. x.mailinator.com).
  for (let i = 0; i < parts.length - 1; i++) {
    if (DISPOSABLE_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return false;
}

/** Signups from one IP per day above which further ones are refused (shared
 * networks like colleges and offices sit well below this). */
export const MAX_SIGNUPS_PER_IP_PER_DAY = 10;
const IP_BURST_FLAG_AT = 3;

export type RiskFlag = "ip_burst" | "email_alias" | "odd_name";

/** Signals that, on their own, don't justify refusing a signup but are worth
 * an admin's eye. `recentSignupsFromIp` excludes this signup. */
export function riskFlagsFor(input: { email: string; displayName: string; recentSignupsFromIp: number }): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (input.recentSignupsFromIp + 1 >= IP_BURST_FLAG_AT) flags.push("ip_burst");
  if (input.email.split("@")[0]?.includes("+")) flags.push("email_alias");
  const letters = input.displayName.replace(/[^a-z]/gi, "");
  if (/\d{4,}/.test(input.displayName) || (letters.length >= 6 && !/[aeiou]/i.test(letters))) flags.push("odd_name");
  return flags;
}

export function recentSignupsFromIp(ip: string): Promise<number> {
  return prisma.user.count({ where: { signupIp: ip, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } });
}
