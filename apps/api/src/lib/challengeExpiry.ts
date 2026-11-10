/** A participant who never accepted or declined before the question closed
 * can't act on the challenge anymore — treated as EXPIRED everywhere a
 * participant's status is read or written. */
export function isStaleParticipant(status: string, questionClosesAt: Date, now: Date = new Date()): boolean {
  return status === "OPENED" && questionClosesAt <= now;
}
