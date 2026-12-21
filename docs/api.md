# API

Base URL `http://localhost:3000`. JSON in, JSON out, `Content-Type: application/json`.
Times are UTC epoch milliseconds in payloads (`startsAtUtc`) plus clinic-local strings
(`startsAtLocal`, `startsAtDisplay`, `timeDisplay`). Money is integer piasters.

Every error uses one envelope:

```json
{ "code": "SLOT_TAKEN", "messageAr": "…", "retryable": false,
  "fields": { "phone": "…" }, "alternatives": [ { "date": "…", "start": "16:30" } ] }
```

| code | status | when |
| --- | --- | --- |
| `BAD_JSON` | 400 | the body is not valid JSON |
| `PAYLOAD_TOO_LARGE` | 413 | the body is over the limit (100 KB JSON, 64 KB webhook) |
| `UNAVAILABLE` | 503 | the database cannot be written right now (read-only file, full disk) |
| `VALIDATION` | 422 | a field is missing or malformed; `fields` names them |
| `SLOT_TAKEN` | 409 | the slot went while the patient was deciding; `alternatives` has three |
| `HOLD_EXPIRED` | 410 | the hold ran out; pick a new time |
| `NO_AVAILABILITY` | 409 | the clinic is closed that day, or the time is off its grid |
| `PAYMENT_FAILED` | 402 | provider declined, no money taken |
| `PAYMENT_PENDING` | 409 | a payment is in flight; do not retry |
| `PROVIDER_UNAVAILABLE` | 503 | method not enabled |
| `RATE_LIMITED` | 429 | too many attempts; `Retry-After` is set |
| `UNAUTHORIZED` | 401 | no or expired session |
| `FORBIDDEN` | 403 | wrong role, wrong CSRF token, bad webhook signature |
| `NOT_FOUND` | 404 | unknown booking, payment or patient |
| `CONFLICT` | 409 | state does not allow the action |
| `INTERNAL` | 500 | unexpected |

## Public

`GET /api/catalog` — the clinic (name, address, landmark, phone, last appointment and its
seven weekday hour rows), policy text, deposit settings, payment methods, the four
bookable services with their deposit, doctors, treatments with price lines. There is no
branch collection: the clinic is the location.

`GET /api/availability?service=root-canal&date=2026-12-26` — the clinic's grid for that
day. Each slot: `start`, `startUtc`, `state` (`available` | `booked` | `closed`),
`doctorId`.

`GET /api/availability/days?service=&from=&days=7` — day strip with
`isOpen`, `opens`, `closes`, `availableCount`.

`GET /api/policy` — policy lines and deposit settings on their own.

## Booking

`POST /api/bookings` — header `Idempotency-Key` (8+ chars) required.
Body `{ service, date, time }`. Creates the HELD hold and returns the public booking,
which carries the clinic block rather than a branch. Replaying the same key with the same body returns the same booking and sets
`Idempotency-Replayed: true`.

`GET /api/bookings/:code` — public state of a booking (no patient identity).

`PATCH /api/bookings/:code/details` — `{ fullName, phone, notes?, intake? }`. Replaces
the provisional patient with the real one and stores the intake form.

`POST /api/bookings/:code/deposit` — header `Idempotency-Key` required.
Body `{ method: "instapay" | "vodafone_cash" | "card" }`. Returns the payment and the
`payUrl` of the demo provider page. Extends the hold once.

`GET /api/bookings/:code/deposit` — booking plus `deposit: { state, icon, labelAr,
sentenceAr, amountPiasters, deadline, remainingMinutes }`.

`GET /api/payments/:providerRef` — payment status for polling.

`POST /api/payments/:provider/callback` — provider webhook. Raw body, HMAC in
`x-demo-signature`. This is the only path to PAID.

## The booking object

Every booking response carries the same shape (see the `Booking` schema in
`docs/openapi.yaml`): `code`, `status`, `version`, `currency`, the UTC and clinic-local
start, `durationMinutes`, `pricePiasters` and `depositPiasters` snapshotted at creation,
`holdExpiresAt` with `holdRemainingMinutes`, `refundDeadlineAt` with
`refundDeadlineDisplay`, the `service`, `clinic`, `doctor` and `patient` blocks (the
patient block carries `verified: false` while the row is provisional), the `payment`, the
`deposit` state object and `actions` (`canCancel`, `canReschedule`, `canPay`).

The deposit state object is `{ state, icon, labelAr, sentenceAr, amountPiasters,
deadline, deadlineDisplay, remainingMinutes }` and `state` is one of `pending`,
`processing`, `failed`, `confirmed`, `expired`, `paid_after_expiry`, `cancelled`,
`forfeited`, `refunded`.

## Patient manage

`POST /api/manage/session` — `{ code, phone, otp }`. The demo verification code is fixed
and returned as `demoVerifyCode` with `demo: true`. Response carries `manageToken`.

`GET /api/manage/booking` — header `x-manage-token`.
`POST /api/manage/booking/cancel` — `{ reason? }`.
`POST /api/manage/booking/reschedule` — `{ date, time }`.

## Staff

Session cookie `sinan_staff` (httpOnly, SameSite=Lax). Every mutating request needs
`x-csrf-token` equal to the session's token, from `POST /api/staff/login` or
`GET /api/staff/me`.

`POST /api/staff/login` `{ email, password }` · `POST /api/staff/logout` · `GET /api/staff/me`
`GET /api/staff/agenda?date=&doctor=` · `GET /api/staff/bookings/:code`
`GET /api/staff/patients/:id` · `GET /api/staff/settings` (admin)
`POST /api/staff/bookings/:code/verify-payment` — re-asks the provider
`POST /api/staff/bookings/:code/manual-payment` — admin, reception; needs
`method`, `receiptNumber`, `reason`
`POST /api/staff/bookings/:code/refund` — admin, reception; `{ amount?, reason }`
`POST /api/staff/bookings/:code/status` — `{ status: "ARRIVED" | "IN_CHAIR" | "DONE" }`
`POST /api/staff/bookings/:code/cancel` — clinic cancellation, always full refund
`POST /api/staff/bookings/:code/no-show` — forfeits the deposit
`POST /api/staff/patients/:id/tooth` — `{ tooth, condition, surfaces, note? }`

## Reaching a state on purpose (demo hook)

Screenshots and reviews need states that are awkward to reach by hand:

```bash
npm run demo:state -- SN-XXXXXXXX processing
npm run demo:state -- SN-XXXXXXXX failed
npm run demo:state -- SN-XXXXXXXX paid-after-expiry
npm run demo:state -- SN-XXXXXXXX cancelled      # paid + late cancel: deposit forfeited
npm run demo:state -- SN-XXXXXXXX refunded

The hook moves the clock; it never breaks a derivation. Anything the product computes from
something else keeps being computed that way in the demo: the refund deadline stays the
appointment minus the window, the payment stays before the deadline that judged it, and a
no-show is a past appointment rather than a future one. A screenshot has to survive someone
subtracting two of its timestamps.
npm run demo:state -- SN-XXXXXXXX expired
```

The hook calls the same domain code the API calls; it only writes directly where the state
is defined by a clock (an expired hold) or by a provider that has not answered yet
(`processing`).

## Pages

`/b/:code` patient confirmation and manage · `/demo/pay/:providerRef` demo provider ·
`/staff/login` · `/staff/agenda` · `/staff/bookings/:code` · `/staff/patients/:id`
