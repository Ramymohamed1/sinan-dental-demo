# سنان · dental clinic booking and deposit demo

A working booking engine, deposit flow and staff side for the Sinan dental clinic demo
(المنصورة, one clinic, nine doctors, twelve treatments). The public front end is a
separate artefact; this repository is the API and the staff/patient screens behind it.

Everything is demo data. No real money moves, no payment provider is contacted, no real
patient exists, and the clinic name, doctors, prices and reviews are fictional.

## Stack, and why

**SQLite is demo-only.** It is the right choice for a demo that has to run on a laptop with
no setup, and it is not the right choice for a clinic with several receptionists, several
devices and a backup policy. The Postgres path is short because nothing depends on SQLite
beyond the driver: replace `better-sqlite3` with `pg`, translate the schema (it uses no
SQLite-only constructs except the partial unique index, which Postgres spells as a partial
unique index too), set `DB_FILE`/`DATABASE_URL`, and move the `BEGIN IMMEDIATE` transaction to
`SELECT ... FOR UPDATE` on the doctor row or a Postgres exclusion constraint with
`btree_gist`. Everything above the database - the domain, the deposit state machine, the
provider interface - is unchanged.

**Node.js + Express + SQLite (better-sqlite3).**

- Rami works in Node, so the code is his to own and change.
- SQLite means `git clone && npm install && npm run reset && npm start` and it runs, with
  no database server to install on a laptop or in a demo room.
- better-sqlite3 is synchronous, which makes every booking transaction explicit and
  short, and it still gives real database constraints (unique indexes, triggers,
  foreign keys, WAL) rather than application-side checks.

**JSON API + thin server-rendered staff and patient pages.** The API is the product: the
public front end consumes it and the deposit step is wired into it. The staff agenda,
patient file and the patient confirmation/manage screens are rendered server-side as
plain semantic HTML so they work without a build step and can be restyled later without
touching the domain code. Nothing in those pages decides money, state or permission -
they render what the API returns.

## Quick start

```bash
npm install
cp .env.example .env          # optional: defaults work for a local demo
npm run reset                 # migrate + seed the demo clinic
npm start                     # http://localhost:3000
```

`npm run reset` prints the demo staff credentials once (unless `DEMO_STAFF_PASSWORD` is
set). The public demo pages:

| Page | What it shows |
| --- | --- |
| `/demo` | links to everything below |
| `/staff/login` | staff sign-in |
| `/staff/agenda?date=YYYY-MM-DD` | day agenda with booking and deposit chips |
| `/staff/bookings/:code` | one booking, deposit verification, intake |
| `/staff/patients/:id` | patient file, payments, tooth chart |
| `/b/:code` | patient confirmation and manage screen (code + phone) |

| `/` and `/booking.html` | the clinic site itself, served from `public/` |

### The site in `public/`

`public/` is the clinic's public site: the marketing pages plus the booking page that
talks to this API on the same origin. It is **generated output**. The source is `site/`
(the generator, its data, the stylesheet, the two scripts that call the API, and the
images with their licence index) and the source is what you edit:

```bash
npm run site:build            # python3 site/build.py public
```

Never edit `public/` by hand and never commit the site as a zip. If the API contract
changes, the only front-end file that knows field names is `public/assets/api.js`, whose
source is `site/api.js`.

## Conventions

- **Money** is integer piasters everywhere (1 EGP = 100 piasters). No floats, ever. Every
  amount is computed on the server; the client never sends a price.
- **Time** is stored as UTC epoch milliseconds and rendered in `CLINIC_TIMEZONE`
  (`Africa/Cairo`) by the API and the pages. Weeks follow the Egyptian clinic week:
  Saturday to Thursday, with Friday on its own shorter rule (16:00 to 21:00).
- **Phone numbers** are normalised before storage: Arabic-Indic digits are converted,
  `+20`/`0020`/leading `0` are unified, and the stored value is the 10-digit local form
  (`01XXXXXXXXX`). The same normaliser runs on input and on lookup.
- **Booking code** is the patient-facing identifier (`SN-XXXXXX`); the numeric id is
  internal.

## States

Bookings:

| State | Meaning |
| --- | --- |
| `HELD` | slot held while the patient finishes details. Does not appear in the staff queue. |
| `PENDING_DEPOSIT` | payment started; hold extended once so it cannot expire mid-payment. |
| `CONFIRMED` | deposit paid and verified by webhook. |
| `ARRIVED` | patient at the clinic. |
| `IN_CHAIR` | in treatment. |
| `DONE` | visit complete. |
| `EXPIRED` | hold ran out unpaid; the slot is free again. Patient data is kept. |
| `CANCELLED` | cancelled by patient or staff, with a refund decision recorded. |

Payments (deposits):

| State | Meaning |
| --- | --- |
| `INITIATED` | provider reference created, nothing paid. |
| `PROCESSING` | provider reports the payment is in flight. No retry allowed. |
| `PAID` | verified webhook. This is the only path to `CONFIRMED`. |
| `FAILED` | provider declined. No money was taken. |
| `REFUND_PENDING` | refund requested, not yet settled. |
| `REFUNDED` | refund settled. |

Every transition is written to `booking_events` and, for staff actions, to `audit_log`.

## Deposit and refund rules

- There is one clinic, one address, one phone and one set of working hours. There is no
  branch selection anywhere in the model, the API or the booking flow.
- The deposit is step 4 of 4 in the booking flow, and the amount is shown from step 2.
- A slot is held from the moment the patient picks it (`HELD`), not when they reach the
  deposit step. The hold is extended once when payment starts.
- Deposit amount: percentage of the service price or a fixed sum, with a floor and a cap
  at the service price. Service-level overrides exist. All of it lives in settings, not
  in the code.
- Cancelling more than `CANCELLATION_WINDOW_HOURS` (24) before the appointment refunds
  the deposit in full, automatically.
- Cancelling inside the window, and a no-show, forfeit the deposit.
- Staff can refund at any time regardless of the window; the refund row records whether
  it was `automatic` or `manual`, who did it and why.
- A clinic-side cancellation always refunds in full.
- The policy text is stored in settings and rendered from there, never typed into a view.

### The refund anchor (deliberate rule)

The cancellation window is measured from the **first appointment the patient booked**,
not from the current one. Rescheduling moves the booking but keeps the anchor, so moving
an appointment into next month cannot turn a late cancellation into a full refund. This
is a policy decision, not an implementation detail, and it lives in
`bookings.refund_anchor_at`.

### Rescheduling

Patients may move their own booking until `RESCHEDULE_MIN_LEAD_MINUTES` (default 120)
before it starts; staff can move it at any time. The deposit travels with the booking and
the new cells are taken in the same transaction that releases the old ones. The two-hour
lead is configurable and is still with the clinic owner for a decision.

## Hardening round

- **Expired holds never block.** The booking transaction releases any expired hold on the
  cells before inserting, so a dead hold does not need the sweeper to clear the way. Tested
  with no cleanup job running.
- **Cells and waste.** The grid step is 30 minutes. A booking claims `ceil(duration / 30)`
  cells: 30 and 60 minute services fill their cells exactly, a 45 minute service claims two
  cells and wastes 15 minutes of the second, a 90 minute service claims three and wastes
  nothing. All cells are written in one transaction, and a reschedule releases the old cells
  and claims the new ones in the same transaction, so a failed move leaves the original
  booking intact.
- **Codes.** Booking codes are `SN-` plus eight symbols from a 32-symbol alphabet generated
  from CSPRNG bytes: 32^8 = 2^40, about 1.1e12 possibilities. A code alone is never enough;
  managing a booking also needs the phone on it and the verification code. Session and manage
  tokens are 32 random bytes.
- **Provisional patients.** Details are stored on the booking (`contact_name`,
  `contact_phone`); the patient register is only touched when a deposit is verified, so an
  unverified visitor can neither attach to nor detect an existing patient by typing a phone
  number. Abandoned provisional rows are deleted on expiry and cancellation.
- **Hold caps.** `MAX_ACTIVE_HOLDS_PER_IP` (5) live holds per address and
  `MAX_ACTIVE_HOLDS_PER_PHONE` (2) per contact number, plus the 20-per-minute creation
  limiter.
- **Webhooks.** The HMAC covers intent, outcome, amount, currency and timestamp; the
  timestamp must be inside `WEBHOOK_TOLERANCE_SECONDS` (300); the compare is constant time;
  the amount, the currency and the payment's own booking are all checked against the server's
  record. A callback that arrives before the payment reached PROCESSING is still applied.
- **Reconciliation.** A payment stuck in PROCESSING past `RECONCILE_AFTER_MINUTES` (10) is
  re-queried at the provider by a sweep, and staff can press the verify button for one
  payment.
- **Money.** Price and deposit are snapshotted on the booking. Percentage deposits round the
  piaster result with `Math.round`, then up to the next whole pound, then clamp between the
  floor and the service price.
- **Refund deadline.** Stored on the booking as start minus the clinic window. A reschedule
  moves it only while it has not already passed, so moving an appointment cannot manufacture
  a refund.

## Arabic digits and direction

One rule, everywhere: **digits are Latin (0-9), never Arabic-Indic, and every number sits
in its own element, isolated from the sentence around it.** The API's display strings are
localised Arabic for the words, and a view converts the digits to Latin before writing
them (`latin()` in `src/views/layout.js`); the element that holds a number is the last run
in its container, wrapped in `<bdi>` where a table cell or an RTL paragraph could reorder
it.

Why one rule rather than a rule per screen: Arabic-Indic digits are a different Unicode
class from Latin digits, and inside an RTL cell the class boundary is where a number gets
split, so "03:00" written in Arabic-Indic digits can paint with its leading zero detached and
read as a different time at
native pixels even though the text is correct. A single convention means a new screen
cannot invent the bug again, and the patient page - the surface a customer pays on - is the
one that has been correct since it was built.

The rule covers static copy as well as interpolated values. Policy text, banner sentences,
error messages and the demo walkthrough are copy: a "24 hours" written with Arabic-Indic
digits in a template is the same defect as a formatted time, and it is the harder one to
notice because nothing computes it. When you add a number to a sentence, type it in Latin.

## Contention

SQLite reports BUSY when another connection holds the write lock, and the default deferred
transaction has a second trap: a transaction that reads and then writes can fail with
`SQLITE_BUSY_SNAPSHOT` if another connection committed in between, and the busy handler
cannot wait that one out. So every write path in the domain opens its transaction with
`.immediate()`, which takes the write lock up front and lets `busy_timeout` (5 s) do its
job, and each booking or payment write is wrapped in a bounded retry for the BUSY codes
that still surface. A lock conflict that survives the retries is answered as `CONFLICT` 409
with `retryable: true`, never as a 500: it is contention, not a fault, and the caller can
act on it. `test/concurrency.test.js` races eight separate connections for one slot ten
times over, so a regression fails there instead of in front of a patient.

## Double-booking

Availability is never "check then insert". A booking occupies one row per 30-minute grid
cell in `booking_slots`, and a partial unique index on `(doctor_id, cell_start)` for
active rows makes an overlapping booking impossible at the database level. The insert
happens inside a `BEGIN IMMEDIATE` transaction, so two concurrent requests cannot both
win; the loser gets `SLOT_TAKEN` (409) with alternative slots. Stale holds are released
inside the same transaction before the insert, so an unswept expired hold never blocks a
new patient.

## API

The contract is in `docs/openapi.yaml` (added with the docs batch) and summarised in
`docs/api.md`. Error responses use one envelope:

```json
{ "code": "SLOT_TAKEN", "messageAr": "الميعاد ده اتحجز قبل ما نأكده.", "retryable": false,
  "fields": {}, "alternatives": [ { "start": "...", "doctorId": 3 } ] }
```

Codes: `VALIDATION`, `SLOT_TAKEN`, `HOLD_EXPIRED`, `NO_AVAILABILITY`, `PAYMENT_FAILED`,
`PAYMENT_PENDING`, `PROVIDER_UNAVAILABLE`, `RATE_LIMITED`, `UNAUTHORIZED`, `FORBIDDEN`,
`NOT_FOUND`, `CONFLICT`, `INTERNAL`.

## Security

- Staff passwords are hashed with scrypt; sessions are random tokens stored hashed, sent
  as an httpOnly, SameSite=Lax cookie, with a CSRF token required on every mutating
  staff request.
- Roles: `admin`, `reception`, `doctor`. Doctors only ever see their own agenda and their
  own patients.
- Webhooks are verified with an HMAC from the environment; a payment is never confirmed
  from a browser redirect.
- No card data is stored or logged. No PII in logs: the request logger writes method,
  path, status and duration only.
- `npm run secret-scan` fails the build if a credential-shaped string is committed, and
  CI runs it.

## Demo data

Every figure below is invented for this demo. A real clinic replaces all of it before
launch, and nothing here should be shown to a clinic as if it were real:

- the clinic name «سنان», the tagline «عيادة أسنان · المنصورة» and the founding year 2014
- the rating 4.8 out of 5 with 312 reviews, and the 6,400 patients figure
- the nine doctors, their names, specialties and years of experience
- the clinic address, landmark, floor note and the phone number 050 000 0000
- the twelve treatments, every price and price unit, the 150 EGP consultation and the
  6-month instalment offer
- the four bookable services and their durations
- the three demo patients and their bookings
- the tooth chart sample data

The payment providers are demo implementations: no network, no credentials, no money.
The patient verification code is fixed at 1234 and flagged `demo: true` in the API.

## Tests

`npm test` runs the node:test suite against throwaway databases. Current result: **25
tests, 25 pass, 0 fail**, in about 11 seconds, and the process exits on its own.

It covers the clinic hours and the Friday rule, the 20:30 last appointment, that a time
off the grid is refused rather than silently accepted, that the contract carries no
branch selection, eight parallel
holds on one slot in separate workers with exactly one winner, replayed booking requests,
replayed webhooks, bad signatures, expiry and release, paid-after-expiry in both
directions, a failed payment, the server-side deposit arithmetic, refunds and forfeits
(automatic outside the window, forfeit inside it, clinic cancellation always full),
staff sign-in, CSRF, doctor scope, manual payment with receipt and reason, and the FDI
tooth chart.

## Documentation

- `docs/api.md` - the API in prose, with the error codes
- `docs/openapi.yaml` - the same contract as OpenAPI 3
- `docs/demo-walkthrough.md` - a five-minute path through the demo

## Batches

1. `chore` - scaffold, README, .gitignore, .env.example, secret scan, CI skeleton
2. `feat(db)` - schema, migrations, slot-cell uniqueness, demo seed
3. `feat(auth)` - staff auth and roles, audit, rate limit, error envelope
4. `feat(booking)` - services, doctors, availability, hold, booking, manage
5. `feat(deposit)` - provider interface, demo providers, webhook, expiry
6. `feat(staff)` - agenda, deposit chips, intake, patient file, tooth chart
7. `feat(frontend)` - the public front end and deposit screens (separate owner)
8. `test/docs` - end-to-end paths, OpenAPI, demo walkthrough, tag `v0.1.0-demo`

## Demo versus real

Demo: payment providers (no network call, no credentials, no money), the patient
verification code, the seed clinic and all its content, the outbound WhatsApp/phone
links, and the absence of SMS or email delivery.

Real: the schema and constraints, the booking transaction and its concurrency guarantee,
the deposit state machine and its idempotency, refund arithmetic and caps, auth, roles,
audit and validation.

## Going live: what a clinic changes

The honest list, shortest first.

1. **A real payment provider.** Replace the three sandbox providers with one real
   integration (Paymob, Fawry or the clinic's bank), keep the same interface, set
   `PAYMENT_WEBHOOK_SECRET` from the provider, and test the callback against their
   sandbox. Nothing else in the deposit flow changes.
2. **Delivery.** Real SMS or WhatsApp for the booking code and the confirmation; the
   demo sends nothing.
3. **Identity.** Replace the fixed verification code with a real OTP, and decide whether
   patients sign in at all.
4. **Their data.** Their services, prices, deposit rule, cancellation window, policy
   text, hours, doctors and staff accounts. The seed is a demo, not a starting
   point to ship.
5. **Their content.** The public front end still carries demo figures; the README of the
   front end lists them.
6. **Operations.** Backups of the SQLite file (or move to Postgres for concurrency beyond
   one process), HTTPS with `COOKIE_SECURE=true`, log retention, and a support phone for
   the failed-payment path.
7. **A real booking UI for the patient page.** Rescheduling there takes a raw
   `YYYY-MM-DD` and `HH:MM` in native inputs, which is fine for a staff tool and not for
   a patient. It needs the day strip and slot picker wired to `/api/availability`.
8. **The tooth chart reviewed by a dentist** before it is shown to a clinic as finished.

## Known gaps

- The tooth chart is drawn here for the first time: the built site has no odontogram, so
  this is new work to review, not a port. It uses FDI numbering (not mirrored) and the
  surfaces are recorded per tooth.
- No insurance, instalments, e-invoice or multi-tenancy. Settings are single-clinic.
