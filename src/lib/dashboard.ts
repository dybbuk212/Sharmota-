import { fnv } from "./checker";

export interface Pt {
  label: string;
  value: number;
}

export interface Campaign {
  name: string;
  sent: number;
  opens: number;
  clicks: number;
  bounces: number;
  unsubs: number;
}

export interface RateCard {
  id: string;
  label: string;
  tone: "flame" | "lagoon";
  value: number;
  unit: string;
  day: number;
  week: number;
  seriesA: number[];
  seriesB: number[];
  labels: string[];
}

function rnd(seed: string) {
  let x = fnv(seed) * 2 ** 32;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthDay = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;

/* Subscribers growth curve — matches the Feb 7 → Feb 21 slide shape */
function subscriberSeries(days: number, seed: string): Pt[] {
  const r = rnd(seed);
  const start = 5000 + Math.round(r() * 60);
  const pts: number[] = [];
  let v = start;
  for (let i = 0; i < days; i++) {
    const drift = (r() - 0.42) * 55;
    const jump = i > days * 0.55 && r() > 0.72 ? 120 + r() * 90 : 0;
    v = Math.max(start - 40, v + drift + jump);
    pts.push(Math.round(v));
  }
  return pts.map((p, i) => ({
    label: monthDay(new Date(2026, 1, 7 + i)),
    value: p,
  }));
}

export function buildDashboard(range: 15 | 21 | 30) {
  const subs = subscriberSeries(range, `subs-${range}`);
  const total = subs[subs.length - 1].value;
  const dayDelta = subs[subs.length - 1].value - subs[subs.length - 2].value;
  const weekDelta = total - subs[Math.max(0, subs.length - 8)].value;

  const campaigns: Campaign[] = [
    { name: "Weekly Newsletter", sent: 4452, opens: 933, clicks: 68, bounces: 27, unsubs: 19 },
    { name: "Summer Promo", sent: 4429, opens: 903, clicks: 85, bounces: 23, unsubs: 38 },
    { name: "Product Update", sent: 4238, opens: 880, clicks: 40, bounces: 30, unsubs: 31 },
    { name: "Solo Send: Special Offers", sent: 4272, opens: 905, clicks: 70, bounces: 39, unsubs: 35 },
    { name: "Weekly Newsletter", sent: 3998, opens: 944, clicks: 47, bounces: 20, unsubs: 22 },
    { name: "VIP Announcement", sent: 4010, opens: 872, clicks: 100, bounces: 26, unsubs: 28 },
  ];

  const labels = subs.map((s) => s.label);

  const cards: RateCard[] = [
    mkCard("bounce", "Overall Bounce Rate", "flame", 1.4, "+4", "+6", labels, range, 0.6, 1.1),
    mkCard("unsub", "Overall UNSUB Rate", "lagoon", 0.68, "-4", "+4", labels, range, 0.15, 0.55),
    mkCard("open", "Overall Open Rate", "flame", 24.2, "+0.1", "+1.5", labels, range, 18, 25),
    mkCard("click", "Overall Click Rate", "flame", 3.1, "+1", "+1.9", labels, range, 1.4, 3.6),
  ];

  return { subs, total, dayDelta, weekDelta, campaigns, cards, labels };
}

function mkCard(
  id: string,
  label: string,
  tone: "flame" | "lagoon",
  value: number,
  day: string,
  week: string,
  labels: string[],
  range: number,
  lo: number,
  hi: number,
): RateCard {
  const r = rnd(id + range);
  const n = Math.min(range - 1, 7);
  const a: number[] = [];
  const b: number[] = [];
  const span = hi - lo;
  for (let i = 0; i < n; i++) {
    a.push(+(lo + span * (0.35 + r() * 0.6)).toFixed(2));
    b.push(+(lo + span * (0.05 + r() * 0.7)).toFixed(2));
  }
  a[n - 1] = +value.toFixed(2);
  return {
    id,
    label,
    tone,
    value,
    unit: "%",
    day: +day.replace("+", "").replace("-", "") * (day.startsWith("-") ? -1 : 1),
    week: +week.replace("+", "").replace("-", "") * (week.startsWith("-") ? -1 : 1),
    seriesA: a,
    seriesB: b,
    labels: labels.slice(-n),
  };
}

export const SAMPLE_DOMAINS = [
  "gmail.com",
  "aol.com",
  "outlook.com",
  "yahoo.com",
  "hotmail.com",
  "icloud.com",
  "proton.me",
  "comcast.net",
];
