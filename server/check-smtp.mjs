// ─────────────────────────────────────────────────────────────
// OPTIONAL self-hosted SMTP probe (NOT for Cloudflare Pages/Workers)
// Run on your own VPS/server with Node 18+:
//   node server/check-smtp.mjs john@gmail.com
//   node server/check-smtp.mjs --from you@yourdomain.com sarah@aol.com
//
// WARNINGS (read before using):
// • Gmail/AOL block port 25 from most cloud IPs, greylist unknown
//   senders, and often ACCEPT mail then bounce it later — so an SMTP
//   probe is a hint, never proof. A 250 acceptance ≠ inbox delivery.
// • Never probe addresses you didn't collect legitimately, keep it
//   slow, and expect ISPs to rate-limit/block you.
// • This is why the main app is client-side (MX + syntax + risk)
//   and deployable free on Cloudflare Workers static assets.
// ─────────────────────────────────────────────────────────────
import net from 'node:net';
import dns from 'node:dns/promises';

const args = process.argv.slice(2);
let from = 'bounce-check@yourdomain.com';
const emails = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--from') from = args[++i];
  else emails.push(args[i]);
}
if (!emails.length) {
  console.error('Usage: node server/check-smtp.mjs [--from you@domain.com] email...');
  process.exit(1);
}

function smtpProbe(email, mxHost) {
  return new Promise((resolve) => {
    const domain = email.split('@')[1];
    const sock = net.connect({ host: mxHost, port: 25, timeout: 15000 });
    let step = 0;
    let buffer = '';
    const done = (result) => { try { sock.destroy(); } catch {} resolve(result); };
    sock.setTimeout(15000, () => done({ email, verdict: 'soft/timeout', detail: 'Connection timed out (often blocked/greylisted)' }));
    sock.on('error', (e) => done({ email, verdict: 'soft/unreachable', detail: String(e.message || e) }));
    sock.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] || '';
      if (/^\d{3}[- ]/.test(last) && last[3] !== ' ') return; // multiline reply, wait
      const code = parseInt(last.slice(0, 3), 10);
      buffer = '';
      if (code >= 400 && code < 500) return done({ email, verdict: 'soft (4xx)', detail: last });
      if (code >= 500) return done({ email, verdict: 'hard/rejected (5xx)', detail: last });
      if (step === 0) { step = 1; sock.write(`EHLO ${domain}\r\n`); }
      else if (step === 1) { step = 2; sock.write(`MAIL FROM:<${from}>\r\n`); }
      else if (step === 2) { step = 3; sock.write(`RCPT TO:<${email}>\r\n`); }
      else if (step === 3) {
        sock.write('QUIT\r\n');
        return done({
          email,
          verdict: code >= 200 && code < 300 ? 'accepted (2xx) — may still bounce later' : last,
          detail: last,
        });
      }
    });
  });
}

for (const email of emails) {
  const domain = email.split('@')[1];
  if (!domain) { console.log(email, '→ invalid syntax'); continue; }
  try {
    const mx = await dns.resolveMx(domain);
    if (!mx.length) { console.log(email, '→ hard: no MX records'); continue; }
    mx.sort((a, b) => a.priority - b.priority);
    const r = await smtpProbe(email, mx[0].exchange);
    console.log(`${r.email} → ${r.verdict} | ${r.detail}`);
  } catch (e) {
    console.log(email, '→ hard/soft unknown:', e.code || e.message);
  }
}
