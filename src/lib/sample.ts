import { DISPOSABLE, FREE_PROVIDERS, fnv, ROLE_PREFIXES, TYPEDOMAINS } from "./checker";

const FIRST = [
  "james","mary","robert","patricia","john","jennifer","michael","linda","david","elizabeth","william","barbara",
  "richard","susan","joseph","jessica","thomas","sarah","charles","karen","christopher","nancy","daniel","lisa",
  "matthew","betty","anthony","sandra","mark","margaret","donald","ashley","steven","kimberly","paul","emily",
  "andrew","donna","joshua","michelle","kenneth","carol","kevin","amanda","brian","melissa","george","deborah",
  "timothy","stephanie","ronald","rebecca","edward","sharon","jason","laura","jeffrey","cynthia","ryan","amy",
  "aisha","omar","khalid","fatima","youssef","layla","hassan","noor","tariq","hana","marcus","tanya","devon",
  "jared","allison","brad","monica","clifford","sharmuta","trevor","peggy","lynne","dustin","carla","ervin",
];

const LAST = [
  "smith","johnson","williams","brown","jones","garcia","miller","davis","rodriguez","martinez","hernandez",
  "lopez","gonzalez","wilson","anderson","thomas","taylor","moore","jackson","martin","lee","perez","thompson",
  "white","harris","sanchez","clark","ramirez","lewis","robinson","walker","young","allen","king","wright",
  "scott","torres","nguyen","hill","flores","green","adams","nelson","baker","hall","rivera","campbell",
  "mitchell","carter","roberts","gomez","phillips","evans","turner","diaz","parker","cruz","edwards","collins",
  "reyes","stewart","morris","morales","murphy","cook","rogers","gutierrez","ortiz","morgan","cooper","peterson",
];

const DOMAINS = [
  "gmail.com","gmail.com","gmail.com","aol.com","aol.com","outlook.com","yahoo.com","hotmail.com","icloud.com",
  "proton.me","comcast.net","att.net","sbcglobal.net","bellsouth.net","verizon.net","charter.net","cox.net",
  "earthlink.net","zoho.com","gmx.com","acmeparts.co","brightlane.io","northwind-logistics.com","heliosmed.dev",
  "bluecrest-financial.com","oakandiron.shop","vantagehcm.com","stellarforge.net","pioneerdispatch.com",
];

const BROKEN: [string, string][] = [
  ["gmial.com", "gmail.com"], ["gmai.com", "gmail.com"], ["gnail.com", "gmail.com"],
  ["hotmial.com", "hotmail.com"], ["aol.co", "aol.com"], ["aol.comn", "aol.com"],
  ["outlok.com", "outlook.com"], ["yaho.com", "yahoo.com"], ["iclod.com", "icloud.com"],
];

export function sampleCsv(rows = 640): string {
  const lines = ["email,full_name,company,signup_date,list_source,country"];
  for (let i = 0; i < rows; i++) {
    const first = FIRST[Math.floor(fnv("first" + i) * FIRST.length)];
    const last = LAST[Math.floor(fnv("last" + i) * LAST.length)];
    const domain = DOMAINS[Math.floor(fnv("dom" + i) * DOMAINS.length)];
    let email = `${first}.${last}@${domain}`;
    const roll = fnv("roll" + i);
    if (roll > 0.93) email = `${first}${Math.floor(fnv("n" + i) * 90)}@${domain}`;
    if (roll > 0.96 && roll < 0.975) {
      const b = BROKEN[Math.floor(fnv("brk" + i) * BROKEN.length)];
      email = `${first}.${last}@${b[0]}`;
    }
    if (roll > 0.978) {
      email = `${ROLE_PREFIXES[Math.floor(fnv("role" + i) * ROLE_PREFIXES.length)]}@${domain}`;
    }
    if (roll > 0.988) {
      email = `${first}${Math.floor(fnv("d2" + i) * 900)}@${DISPOSABLE[Math.floor(fnv("disp" + i) * DISPOSABLE.length)]}`;
    }

    if (roll < 0.012) email = `${first}..${last}@${domain}`;
    if (roll < 0.006) email = `${first}${last}@no-such-domain-${i % 7}.xyz`;
    const company = ["Acme Parts", "Brightlane", "Northwind", "Helios Med", "Bluecrest", "Oak & Iron"][i % 6];
    const day = 1 + (i % 28);
    const src = ["webinar-mar", "us-aol-dump", "trade-show", "newsletter-2026"][i % 4];
    lines.push(
      `${email},"${cap(first)} ${cap(last)}","${company}",2026-02-${String(day).padStart(2, "0")},${src},"USA"`,
    );
  }
  return lines.join("\n");
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function knownProviderCount() {
  return Object.keys(FREE_PROVIDERS).length + TYPEDOMAINS.length;
}
