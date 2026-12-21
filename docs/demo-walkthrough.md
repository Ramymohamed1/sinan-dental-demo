# Demo walkthrough

Five minutes, from a clean checkout. Everything below is fictional demo data.

```bash
npm install
npm run reset          # migrate + seed; prints the staff password once
npm start              # http://localhost:3000
```

## 1. Book a slot and watch the hold

```bash
curl -s http://localhost:3000/api/catalog | jq '.services[] | {slug, pricePiasters, depositPiasters}'
```

Pick the first slot the clinic actually offers rather than typing a time: the clinic opens
at 10:00 on most days and at 16:00 on Friday, and a fixed `10:00` on a Friday comes back
`NO_AVAILABILITY`.

```bash
DATE=$(curl -s "http://localhost:3000/api/availability/days?service=root-canal&days=7" \
  | jq -r '.days[] | select(.isOpen and .availableCount > 0) | .date' | head -1)
TIME=$(curl -s "http://localhost:3000/api/availability?service=root-canal&date=$DATE" \
  | jq -r '.slots[] | select(.state == "available") | .start' | head -1)
echo "$DATE $TIME"

curl -s -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' -H 'Idempotency-Key: walkthrough-0001' \
  -d "{\"service\":\"root-canal\",\"date\":\"$DATE\",\"time\":\"$TIME\",\"phone\":\"01012345678\"}" \
  | jq '{code,status,depositPiasters,holdRemainingMinutes}'
```

`phone` is required here, not at the details step: it is the second factor every later
read or change of this booking needs, so it has to exist from the first row. Without it
the answer is `422`.

The booking is `HELD`: the slot is claimed before any details or money exist. Repeat the
same request with the same `Idempotency-Key` and you get the same booking back with
`Idempotency-Replayed: true`. Repeat it with a new key and you get `409 SLOT_TAKEN` with
three alternatives.

Every code-scoped request below carries `X-Booking-Phone: 01012345678`. Leave it out and
you get the same `404` an unknown code gets: the API never says whether a code exists.

## 2. Details, then the deposit

```bash
CODE=<the code from step 1>
PHONE=01012345678
curl -s -X PATCH http://localhost:3000/api/bookings/$CODE/details \
  -H 'content-type: application/json' -H "X-Booking-Phone: $PHONE" \
  -d '{"fullName":"مريم فؤاد","phone":"01012345678","intake":{"chiefComplaint":"ألم"}}' | jq '{status}'
curl -s -X POST http://localhost:3000/api/bookings/$CODE/deposit \
  -H 'content-type: application/json' -H "X-Booking-Phone: $PHONE" \
  -H 'Idempotency-Key: walkthrough-pay-0001' \
  -d '{"method":"instapay"}' | jq '{payment,payUrl}'
```

The hold is extended once here, so it cannot expire while the patient is paying.

## 3. The three deposit states, in a browser

Open the `payUrl` from step 2. It is the demo provider page: **أكد الدفع (تجريبي)** signs
a webhook with the HMAC secret and posts it to the callback; **خلي الدفع يفشل (تجريبي)**
sends `failed`. Nothing contacts a network and no money moves.

Then open `http://localhost:3000/b/$CODE`, enter the phone `01012345678` and the demo
code `1234` (the API flags it as `demo: true`).

- **pending** — right after starting the deposit: chip «مستني الدفع», the amount, the
  deadline with a countdown, the policy lines, the pay form.
- **confirmed** — after the demo provider confirms: chip «متأكد», the pay form is gone,
  cancel and reschedule remain.
- **expired** — force it without waiting:

```bash
sqlite3 data/clinic.db "UPDATE bookings SET hold_expires_at = strftime('%s','now')*1000 - 5000 WHERE code='$CODE';"
curl -s -H "X-Booking-Phone: $PHONE" http://localhost:3000/api/bookings/$CODE/deposit | jq '.deposit.state'   # "expired"
```

The slot is free again and the patient record is kept.

## 4. Refunds

- Cancel more than 24 hours out (from the patient page, or `POST
  /api/manage/booking/cancel`) → automatic full refund, `refunds.kind = automatic`.
- Cancel inside 24 hours → the deposit is forfeited, no refund row.
- Clinic cancellation (`POST /api/staff/bookings/:code/cancel`) → always a full refund,
  `kind = manual`.
- Staff refund at any time (`POST /api/staff/bookings/:code/refund`) → `kind = manual`,
  capped at paid minus already refunded.

## 5. The staff side

`http://localhost:3000/staff/login` with `admin@sinan.demo` (or `reception@sinan.demo`,
`omar@sinan.demo`) and the password printed by `npm run reset`.

- The agenda shows a booking chip and a deposit chip per row, and leaves `HELD` rows out.
- A booking page carries the deposit history, **تحقق من الدفع عند المزود** (re-asks the
  provider), manual payment recording (reception/admin, receipt + reason, audited), the
  staff refund, the visit flow, clinic cancellation and no-show.
- The patient file shows the payments with method, reference, time and status history,
  and the FDI tooth chart.

## 6. What to look at twice

- The tooth chart is new work: the built site has no odontogram. It needs a dentist's
  review before anyone shows it as finished.
- The tooth chart has no clinical review and no radiograph link; it is a data model with a
  grid on it.
