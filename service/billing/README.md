# billing

Trials, subscriptions, the one-time device purchase, sponsored subscriptions and the contributor
discount. Other services ask it over gRPC whether a user may make new configurations, train models
or download packages. Without a subscription the device keeps working with its last package.

| | |
|---|---|
| REST (through the gateway, `/api/billing`) | `GET /prices` (public), `GET /account`, `POST /subscription`, `POST /device`, `GET /payments`, `PUT /admin/prices` (admin), `POST /payments/callback` (provider, public) |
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
  20 subscription checkouts an hour (`Checkout__AttemptsPerHour`), so the answer "no such user" cannot
  be used to test a list of addresses.
- Prices are in US cents (`USD`), the same unit as the 1-cent contributor credit.

## Payment providers (`IPaymentProvider`)

- `Fake` (default): no money moves. The checkout form points at the web app's test page, which posts
  `order_id` and `status=success|failure` back to the callback. There is no signature, so the callback
  accepts it only from the signed-in payer. Everyone can still choose "paid" for themselves: switch to
  LiqPay before selling anything.
- `LiqPay`: API v3 checkout. Set `Payments__Provider=LiqPay`, `Payments__LiqPayPublicKey`,
  `Payments__LiqPayPrivateKey` and a public `Payments__CallbackUrl`. Sandbox mode is on unless
  `Payments__LiqPaySandbox=false`.

## Run and test

```bash
dotnet test                         # unit + integration (PostgreSQL in Testcontainers)
dotnet run --project src/SensePath.Billing.Api   # REST on :8080, gRPC on :8081
```
