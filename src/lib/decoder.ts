export interface Decoded {
  code: string;
  class: "hard" | "soft" | "block" | "unknown";
  title: string;
  detail: string;
  advice: string;
  source: string;
}

const TABLE: (Decoded & { test: RegExp })[] = [
  { test: /550\s*5\.1\.?1|550\s*5\.1\.10/, code: "550 5.1.1", class: "hard", title: "Mailbox not found (user unknown)", detail: "The receiving server confirmed the mailbox does not exist. Gmail returns this as “The email account that you tried to reach does not exist”.", advice: "Hard bounce — remove the address immediately, never retry.", source: "Gmail / generic RCPT TO" },
  { test: /55[0-4]\s*5\.7\.?1/, code: "550 5.7.1", class: "block", title: "Rejected by policy / spam filter", detail: "Message refused by the recipient's security policy — content, IP reputation or authentication (SPF/DKIM/DMARC) failed.", advice: "Do not retry from the same IP. Fix authentication and reputation first.", source: "Gmail / Outlook / AOL" },
  { test: /554\s*5\.7\.?9/, code: "554 5.7.9", class: "block", title: "Message rejected for policy reasons", detail: "Gmail's DMARC-related rejection: message not accepted due to policy (unauthenticated / spoofed sender).", advice: "Set up SPF + DKIM + a compliant From domain before mailing again.", source: "Gmail" },
  { test: /552\s*5\.2\.?2/, code: "552 5.2.2", class: "soft", title: "Mailbox full (over quota)", detail: "Recipient's storage is exhausted. Gmail returns “The email account that you tried to reach is over quota”.", advice: "Soft bounce — retry after 3–7 days; treat as hard only after repeated failures.", source: "Gmail / generic" },
  { test: /452\s*4\.2\.?2/, code: "452 4.2.2", class: "soft", title: "Temporary storage / too many recipients", detail: "Server is out of temporary resources or the per-message recipient limit was exceeded.", advice: "Retry with backoff and smaller batches.", source: "Generic" },
  { test: /421\s*4\.7\.?0/, code: "421 4.7.0", class: "soft", title: "Try again later — throttled", detail: "Gmail's classic greylisting response: too much traffic or too many connections from your IP.", advice: "Soft bounce — pace your sending, never guess hard. Retry after ~5–30 min.", source: "Gmail" },
  { test: /421\s*4\.7\.?1/, code: "421 4.7.1", class: "soft", title: "Rate limited (AOL / Yahoo)", detail: "AOL/Yahoo throttle unauthenticated probes and bulk senders. Codes like [DL300]/[RL03] appear here.", advice: "Soft bounce — reduce concurrency to ≤1 RCPT per domain per few seconds.", source: "AOL / Yahoo" },
  { test: /421\s*4\.4\.?5/, code: "421 4.4.5", class: "soft", title: "Too many connections", detail: "Connection limit exceeded on the inbound MX.", advice: "Back off and retry; lower your per-domain concurrency.", source: "Generic / AOL" },
  { test: /421\s*4\.3\.?2/, code: "421 4.3.2", class: "soft", title: "Service temporarily unavailable", detail: "Server is deferring mail — usually maintenance or overload.", advice: "Retry with exponential backoff.", source: "Generic" },
  { test: /45[01]\s*4\.2\.?1/, code: "450 4.2.1", class: "soft", title: "Mailbox temporarily unavailable", detail: "Greylisting or the mailbox is suspended for a short period.", advice: "Soft bounce — retry in 1–24 h.", source: "Generic" },
  { test: /554\s*5\.2\.?1/, code: "554 5.2.1", class: "block", title: "AOL blocked — [RL01]/[RL03]", detail: "AOL rate/reputation block. Sender IP is limited because of volume or complaints.", advice: "Pause the campaign, warm the IP, check AOL's Postmaster page.", source: "AOL" },
  { test: /554\s*(RLY|DNS)/, code: "554 RLY:B1 / DNS:NG", class: "block", title: "AOL relay / DNS block", detail: "AOL refuses the transaction: reverse DNS missing or the IP is on a block list.", advice: "Add correct PTR/rDNS and request delisting before retrying.", source: "AOL" },
  { test: /55[0-9]\s*5\.1\.?10/, code: "550 5.1.10", class: "hard", title: "Recipient rejected (BFI)", detail: "Gmail's “user not found” variant issued before the data phase.", advice: "Hard bounce — scrub the list.", source: "Gmail" },
  { test: /55[0-9]\s*5\.4\.?1/, code: "550 5.4.1", class: "hard", title: "Relay access denied", detail: "The domain has no valid mail route, or you are not allowed to relay.", advice: "Verify the domain's MX/DNS and your outbound relay config.", source: "Gmail / generic" },
  { test: /^5\d\d/, code: "5xx", class: "hard", title: "Permanent failure (5xx)", detail: "Any 5xx response is permanent for this transaction: bad address, policy block or rejected content.", advice: "Treat as a hard bounce unless the text clearly names a policy block.", source: "SMTP" },
  { test: /^4\d\d/, code: "4xx", class: "soft", title: "Temporary failure (4xx)", detail: "Anything 4xx is transient: greylisting, throttling, temporary DNS problems.", advice: "Soft bounce — retry with backoff. Never mark as hard on the first 4xx.", source: "SMTP" },
];

export function decode(input: string): Decoded[] {
  const raw = input.trim();
  if (!raw) return [];
  const norm = raw.toLowerCase().replace(/\s+/g, " ");
  const hits = TABLE.filter((t) => t.test.test(norm));
  if (hits.length) return hits.slice(0, 6);
  // keyword fallback
  const kw = norm.match(/over quota|user unknown|no such|greylist|throttl|block|spam|policy|quota|disabled|unknown/i);
  if (kw) {
    return [
      {
        code: raw.slice(0, 40),
        class: "soft",
        title: `Matched keyword “${kw[0]}”`,
        detail: "The response text hints at a temporary or policy condition rather than a missing mailbox.",
        advice: "Classify as a soft bounce and retry with pacing.",
        source: "Text heuristic",
      },
    ];
  }
  return [
    {
      code: raw.slice(0, 40),
      class: "unknown",
      title: "Unrecognised response",
      detail: "No signature match in the Sharmota decoder table. Paste the full SMTP transcript for a better guess.",
      advice: "If it starts with 4 treat as soft, with 5 treat as hard — then confirm manually.",
      source: "Fallback",
    },
  ];
}
