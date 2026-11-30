# ADR-0007: Billing service with contributor credits

Status: accepted (2026-11-30)

## Context
The user pays once for the device and monthly for the service (creating, changing and downloading configurations), with a free trial. Foundations may pay subscriptions for other people. People who upload labelled photos or verify annotations earn a discount (1 cent per item) that they can also give to someone else's subscription.

## Decision
A separate `billing` service (C#) owns plans, subscriptions, trials, payments and a contribution-credit ledger. It consumes contribution events from Kafka (`catalog.annotation-verified`, `catalog.labelled-image-uploaded`) idempotently and exposes entitlements over gRPC; other services check entitlements instead of knowing about money. Payments go through `IPaymentProvider`; the first adapter is a LiqPay/WayForPay sandbox.

## Consequences
Money logic is isolated and auditable (append-only ledger). Credits are integer minor units (cents) to avoid rounding errors. Real payouts are not needed because credits only reduce subscription prices.
