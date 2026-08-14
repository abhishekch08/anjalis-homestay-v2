# Anjali's Homestay Booking Manager

A private, PIN-protected booking calendar for six independently listed rooms: 101, 201, 301, 401, 402, and 403. It combines Airbnb, MakeMyTrip, Booking.com, and manual reservations in one master calendar and creates manual OTA block/unblock actionables.

## Main features

- Month, week, and day calendar views
- Room, platform, status, and sorting filters
- Conflict detection with an explicit replacement workflow
- Active, Cancelled, and Replaced booking history
- OTA block, update, and unblock checklist with overdue indicators
- Guarded permanent deletion for wrong or test entries
- Responsive laptop, tablet, and mobile layouts
- Cloudflare D1 persistence

## Security model

- Six-digit PIN is stored only as a hosted runtime secret and is never committed
- PIN characters are masked in the browser
- Signed `HttpOnly`, `Secure`, `SameSite=Strict` session cookies
- Existing sessions are invalidated whenever the PIN changes
- Persistent per-client login throttling after repeated failed attempts
- Server-side authentication on every booking and actionable API
- Same-origin checks, JSON/content-size validation, and strict input validation
- CSP, clickjacking, MIME-sniffing, referrer, permissions, and cache-control headers
- Prepared/parameterized database queries

No application can be guaranteed to be impossible to hack. Keep the repository free of real `.env` or `.dev.vars` files, use a long random `SESSION_SECRET`, and rotate the PIN if it is shared outside the family.

## Runtime configuration

The hosted environment requires:

```text
HOMESTAY_PIN=<six digits>
SESSION_SECRET=<long random value>
```

Use `.env.example` only as a template. Local and hosted secret files are ignored by Git.

## Development

Requirements: Node.js 22.13 or newer and the dependencies locked in `package-lock.json`.

```bash
npm ci
npm run dev
npm run lint
npm test
```

Database schema changes are defined in `db/schema.ts`. Generate a migration with:

```bash
npm run db:generate
```

The deployment build emits a Cloudflare-compatible Vinext worker and includes the Drizzle migrations declared through `.openai/hosting.json`.
