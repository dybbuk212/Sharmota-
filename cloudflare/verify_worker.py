#!/usr/bin/env python3
"""
Sharmota SMTP worker — runs on YOUR VPS (needs outbound port 25).
Polls the Cloudflare Worker queue, probes each pending email's MX
server with RCPT TO, and writes results back to D1 via HTTPS.

Setup:
    pip install requests dnspython
    export CF_WORKER_URL="https://sharmota-api.YOURACCOUNT.workers.dev"
    export WORKER_SECRET="same secret as: wrangler secret put WORKER_SECRET"
    export FROM_ADDR="verify@yourdomain.com"      # a domain you own
    export EHLO_DOMAIN="yourdomain.com"
    python3 verify_worker.py

Reply mapping: 250 -> valid | 4xx -> soft_bounce | 5xx -> hard_bounce.
Gmail/AOL throttle hard: per-domain delays below are intentional.
There is no flag that bypasses their rate limits — pace, don't hammer.
"""
import os
import random
import smtplib
import time

import requests
import dns.resolver

API_BASE = os.environ["CF_WORKER_URL"].rstrip("/")
HEADERS = {"Authorization": f"Bearer {os.environ['WORKER_SECRET']}"}
FROM_ADDR = os.environ.get("FROM_ADDR", "verify@yourdomain.com")
EHLO_DOMAIN = os.environ.get("EHLO_DOMAIN", FROM_ADDR.split("@")[-1])

# Providers that throttle unauthenticated probes get slower pacing.
SLOW_DOMAINS = ("aol.com", "yahoo.com", "aim.com", "verizon.net",
                "gmail.com", "googlemail.com")
KNOWN_MX = {
    "aol.com": "mx-aol.mail.gm0.yahoodns.net",
    "aim.com": "mx-aol.mail.gm0.yahoodns.net",
    "verizon.net": "mx-aol.mail.gm0.yahoodns.net",
    "netscape.net": "mx-aol.mail.gm0.yahoodns.net",
    "gmail.com": "gmail-smtp-in.l.google.com",
    "googlemail.com": "gmail-smtp-in.l.google.com",
}


def mx_host(domain: str) -> str:
    if domain in KNOWN_MX:
        return KNOWN_MX[domain]
    answers = sorted(dns.resolver.resolve(domain, "MX"), key=lambda r: r.preference)
    return answers[0].exchange.to_text().rstrip(".")


def check_smtp(email: str, domain: str):
    try:
        mx = mx_host(domain)
        with smtplib.SMTP(mx, 25, timeout=10) as s:
            s.ehlo(EHLO_DOMAIN)
            s.mail(FROM_ADDR)
            code, msg = s.rcpt(email)
            text = msg.decode(errors="ignore")
            if 200 <= code < 300:
                return "valid", code, text
            if 400 <= code < 500:
                return "soft_bounce", code, text
            if 500 <= code < 600:
                return "hard_bounce", code, text
            return "unknown", code, text
    except smtplib.SMTPResponseException as e:
        code = e.smtp_code
        status = "soft_bounce" if 400 <= code < 500 else "hard_bounce"
        return status, code, e.smtp_error.decode(errors="ignore")
    except Exception as e:  # connection/DNS problem = defer, don't guess hard
        return "soft_bounce", 0, f"Deferred connection error: {e}"


def main():
    print(f"Sharmota SMTP worker polling {API_BASE} ...")
    while True:
        try:
            resp = requests.get(f"{API_BASE}/api/worker/pending",
                                headers=HEADERS, params={"limit": 10}, timeout=15)
            rows = resp.json().get("items", []) if resp.ok else []
        except Exception as e:
            print("queue poll failed:", e)
            time.sleep(5)
            continue

        if not rows:
            time.sleep(3)
            continue

        for row in rows:
            status, code, reason = check_smtp(row["email"], row["domain"])
            print(row["email"], "->", status, code, reason[:80])
            try:
                requests.post(f"{API_BASE}/api/worker/result", headers=HEADERS, json={
                    "id": row["id"], "email": row["email"], "domain": row["domain"],
                    "status": status, "smtp_code": code, "reason": reason,
                }, timeout=15)
            except Exception as e:
                print("result post failed (will retry next poll):", e)

            domain = row["domain"].lower()
            if any(domain.endswith(d) for d in SLOW_DOMAINS):
                time.sleep(1.5 + random.random() * 1.5)  # Gmail/AOL: slow down
            else:
                time.sleep(0.5 + random.random() * 0.5)


if __name__ == "__main__":
    main()
