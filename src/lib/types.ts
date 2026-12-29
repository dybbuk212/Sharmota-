export type Status = "deliverable" | "risky_soft" | "hard_bounce" | "invalid" | "unchecked";

export interface Row {
  id: number;
  email: string;
  extra: Record<string, string>;
  // results
  status: Status;
  score: number;
  provider: string;
  domain: string;
  local: string;
  reason: string;
  mx: string | null;
  disposable: boolean;
  role: boolean;
  typo: string | null;
  freeProvider: boolean;
  dup: boolean;
  cached: boolean;
  probed: boolean;
}

export const STATUS_META: Record<
  Status,
  { label: string; short: string; color: string; text: string; desc: string }
> = {
  deliverable: {
    label: "Deliverable",
    short: "OK",
    color: "#4fd693",
    text: "#0b1f16",
    desc: "Valid syntax + live MX. Safe to send.",
  },
  risky_soft: {
    label: "Risky / Soft bounce",
    short: "RISKY",
    color: "#f0b429",
    text: "#241a00",
    desc: "4xx greylist, role-based, disposable or typo. Retry / clean before sending.",
  },
  hard_bounce: {
    label: "Hard bounce",
    short: "HARD",
    color: "#e8552d",
    text: "#1e0900",
    desc: "550 class — mailbox or domain does not accept mail. Remove permanently.",
  },
  invalid: {
    label: "Invalid",
    short: "BAD",
    color: "#e8552d",
    text: "#1e0900",
    desc: "Fails syntax / structure. Never sendable.",
  },
  unchecked: {
    label: "Unchecked",
    short: "—",
    color: "#8ba7b0",
    text: "#0b1a20",
    desc: "Not verified yet.",
  },
};

export const STATUS_ORDER: Status[] = [
  "deliverable",
  "risky_soft",
  "hard_bounce",
  "invalid",
  "unchecked",
];
