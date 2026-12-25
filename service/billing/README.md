# billing

Trials, subscriptions, the one-time device purchase, sponsored subscriptions and the contributor
discount. Other services ask it over gRPC whether a user may make new configurations, train models
or download packages. Without a subscription the device keeps working with its last package.

| | |
|---|---|
| REST (through the gateway, `/api/billing`) | `GET /prices` (public), `GET /account`, `POST /subscription`, `POST /device`, `GET /payments`, `POST /payments/confirm` (the payer is back from the provider's page), `PUT /admin/prices` (admin; without `deviceCents` the price of the device stays), `GET /admin/journal` (admin: who changed the prices), `POST /payments/callback` (provider, public) |
| gRPC (port 8081, HTTP/2) | `sensepath.billing.v1.EntitlementsService/Check` (`service/contracts/proto/sensepath/billing/v1/entitlements_api.proto`) |
| Consumes | `identity.user-events` (`UserRegistered` opens an account with a trial; `UserDeleted` deletes the account, its credits and unpaid payments, while paid and refunded ones stay for the books) |
| Database | `billing` (settings, accounts, payments, inbox) |

## Rules

- A new user gets a trial of `TrialDays` (30 by default; an admin changes it with the prices).
- Paid months start when the trial or the previous paid period ends, so nothing is lost by paying early.
- Credits (US cents earned by contributions) lower a subscription price by up to 100%. They are
  reserved when the checkout starts and returned if the payment fails. A price fully covered by
  credits is completed at once without the provider.
- A sponsor pays for someone else by their email; the sponsor's credits are used. One person can start
  20 checkouts an hour (`Checkout__AttemptsPerHour`), so the answer "no such user" cannot be used to
  test a list of addresses.
- A provider may refuse very small sums (`MinimumCents`; Stripe: 0.50 USD). Then a few credits stay
  on the account, so that the rest is either zero or enough to charge.
- Prices are in US cents (`USD`), the same unit as the 1-cent contributor credit.

## Payment providers (`IPaymentProvider`)

- `Fake` (default): no money moves. The checkout form points at the web app's test page, which posts
  `order_id` and `status=success|failure` back to the callback. There is no signature, so the callback
  accepts it only from the signed-in payer. Everyone can still choose "paid" for themselves: switch to
  a real provider before selling anything.
- `Stripe`: Stripe's own payment page in test mode. No money moves; the payer types a
  [test card](https://docs.stripe.com/testing), e.g. `4242 4242 4242 4242`, any future date, any CVC. A
  key that takes real money is refused at start. See below.
- `LiqPay`: API v3 checkout. Set `Payments__Provider=LiqPay`, `Payments__LiqPayPublicKey`,
  `Payments__LiqPayPrivateKey` and a public `Payments__CallbackUrl`. Sandbox mode is on unless
  `Payments__LiqPaySandbox=false`.

### Stripe in test mode

```mermaid
sequenceDiagram
  participant P as Payer
  participant B as billing
  participant S as Stripe
  P->>B: POST /subscription
  B->>S: create a Checkout Session (key sk_test_…)
  B-->>P: address of Stripe's page
  P->>S: pays with a test card
  S-->>P: back to /billing?session_id=…
  P->>B: POST /payments/confirm
  B->>S: what happened to this session?
  B-->>P: paid until …
  S->>B: signed event on /payments/callback (also when the tab was closed)
```

Turn it on with `service/deploy/stripe.sh` (`stripe.ps1` on Windows); `off` returns to the test page.
It asks for a secret test key and keeps it only in the cluster. Where to get one:

- a free Stripe account: <https://dashboard.stripe.com/test/apikeys>, or
- without an account: `stripe sandbox create` in the
  [Stripe CLI](https://docs.stripe.com/cli/sandbox). Such a key works for 7 days unless it is claimed.

Settings: `Payments__Provider=Stripe`, `Payments__StripeSecretKey`, `Payments__ResultUrl` and, optionally,
`Payments__StripeWebhookSecret`.

The key alone is enough for a computer at home: billing asks Stripe when the payer comes back. The webhook
adds what the payer's browser cannot tell: the tab was closed after paying, or the money was returned.
Without it such a payment is closed as failed after a day.

- On a public site add an endpoint `https://<site>/api/billing/payments/callback` in Stripe with the events
  `checkout.session.completed`, `checkout.session.expired` and `charge.refunded`, and give the script its
  `whsec_…`.
- At home: `stripe listen --forward-to localhost:8080/api/billing/payments/callback` prints a `whsec_…`.

This is a model of selling, not a way to sell: Ukraine is not among the
[countries where a business can use Stripe](https://stripe.com/global). For real sales use LiqPay.

## Run and test

```bash
dotnet test                         # unit + integration (PostgreSQL in Testcontainers)
dotnet run --project src/SensePath.Billing.Api   # REST on :8080, gRPC on :8081
```
