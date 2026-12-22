# ADR-0007: Billing service with contributor credits

Status: accepted (2026-11-30)

## Context
The user pays once for the device and monthly for the service (creating, changing and downloading configurations), with a free trial. Foundations may pay subscriptions for other people. People who upload labelled photos or verify annotations earn a discount (1 cent per item) that they can also give to someone else's subscription.

## Decision
A separate `billing` service (C#) owns plans, subscriptions, trials, payments and a contribution-credit ledger. It consumes contribution events from Kafka (`catalog.annotation-verified`, `catalog.labelled-image-uploaded`) idempotently and exposes entitlements over gRPC; other services check entitlements instead of knowing about money. Payments go through `IPaymentProvider`; the first adapter is a LiqPay/WayForPay sandbox.

Update 2026-12-22: Stripe Checkout in test mode was added to show a complete payment (provider's page, test cards, signed callbacks, refunds) without money. It is a single payment for the chosen number of months, not Stripe's own subscription: months are paid in advance, may be a gift and may be lowered by credits, and nothing is renewed without the payer. Keys that take real money are refused.

## Rules (confirmed 2026-11-30)
- Free trial: 1 month for new users; the length is configurable by admins.
- Without an active subscription the device keeps working with its last installed package; only creating/changing configurations, training and downloading new packages are blocked.
- Contribution credit: 1 US cent per item, granted only after the item passes review; total discount capped at 100% of the subscription price.

## Consequences
Money logic is isolated and auditable (append-only ledger). Credits are integer minor units (cents) to avoid rounding errors. Real payouts are not needed because credits only reduce subscription prices.
