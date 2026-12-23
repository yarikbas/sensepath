using SensePath.Billing.Domain;

namespace SensePath.Billing.UnitTests;

public sealed class AccountTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void A_new_account_starts_with_a_trial_that_ends()
    {
        var account = Account.Open(Guid.NewGuid(), "a@example.com", T0, trialDays: 30);

        account.StatusAt(T0).ShouldBe(SubscriptionStatus.Trial);
        account.ActiveUntil.ShouldBe(T0.AddDays(30));
        account.StatusAt(T0.AddDays(30)).ShouldBe(SubscriptionStatus.Expired);
    }

    [Fact]
    public void Paid_months_start_after_the_trial_or_the_paid_period()
    {
        var account = Account.Open(Guid.NewGuid(), "a@example.com", T0, trialDays: 30);

        account.Extend(1, T0.AddDays(10));
        account.PaidUntil.ShouldBe(T0.AddDays(30).AddMonths(1));
        account.StatusAt(T0.AddDays(40)).ShouldBe(SubscriptionStatus.Active);

        account.Extend(2, T0.AddDays(200));
        account.PaidUntil.ShouldBe(T0.AddDays(200).AddMonths(2));
    }

    [Fact]
    public void Credits_are_spent_at_most_up_to_what_is_asked_and_can_be_returned()
    {
        var account = Account.Open(Guid.NewGuid(), "a@example.com", T0, 30);
        account.Earn(120);

        account.TakeCredits(500).ShouldBe(120);
        account.CreditCents.ShouldBe(0);
        account.ReturnCredits(120);
        account.TakeCredits(50).ShouldBe(50);
        account.CreditCents.ShouldBe(70);
    }
}

public sealed class PaymentTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
    private static readonly BillingSettings Prices = BillingSettings.Default;

    [Fact]
    public void A_subscription_costs_months_times_the_price_minus_credits()
    {
        var payer = Guid.NewGuid();
        var payment = Payment.Subscription(payer, payer, months: 3, Prices, creditCents: 200, T0);

        payment.PriceCents.ShouldBe(3 * Prices.MonthlyCents);
        payment.CreditCents.ShouldBe(200);
        payment.AmountCents.ShouldBe((3 * Prices.MonthlyCents) - 200);
        payment.Status.ShouldBe(PaymentStatus.Pending);
    }

    [Theory]
    [InlineData(120, 0, 120)] // no minimum: everything
    [InlineData(900, 0, 500)] // never more than the price
    [InlineData(120, 50, 120)] // 380 is left to pay
    [InlineData(480, 50, 450)] // 20 would be left, and nobody charges a card for 20 cents
    [InlineData(500, 50, 500)] // nothing is left to pay
    [InlineData(480, 600, 0)] // the provider would refuse this price anyway
    public void Credits_leave_nothing_to_pay_or_enough_for_the_provider(long balance, long minimumCharge, long credits) =>
        Payment.CreditsToUse(months: 1, Prices, balance, minimumCharge).ShouldBe(credits);

    [Fact]
    public void Credits_cover_at_most_the_whole_price()
    {
        var payer = Guid.NewGuid();
        var free = Payment.Subscription(payer, payer, 1, Prices, creditCents: Prices.MonthlyCents, T0);

        free.AmountCents.ShouldBe(0);
        Should.Throw<DomainException>(() => Payment.Subscription(payer, payer, 1, Prices, Prices.MonthlyCents + 1, T0)).Code.ShouldBe("TooManyCredits");
    }

    [Theory]
    [InlineData(0)]
    [InlineData(13)]
    public void Months_are_one_to_twelve(int months)
    {
        Should.Throw<DomainException>(() => Payment.Subscription(Guid.NewGuid(), Guid.NewGuid(), months, Prices, 0, T0)).Code.ShouldBe("InvalidMonths");
    }

    [Fact]
    public void A_device_is_paid_in_full()
    {
        var payment = Payment.Device(Guid.NewGuid(), Prices, T0);

        payment.Kind.ShouldBe(PaymentKind.Device);
        payment.AmountCents.ShouldBe(Prices.DeviceCents);
        payment.CreditCents.ShouldBe(0);
    }

    [Fact]
    public void A_result_is_applied_once()
    {
        var payment = Payment.Device(Guid.NewGuid(), Prices, T0);

        payment.Succeed(T0.AddMinutes(1)).ShouldBeTrue();
        payment.Succeed(T0.AddMinutes(2)).ShouldBeFalse();
        payment.Fail("late failure", T0.AddMinutes(3)).ShouldBeFalse();
        payment.Status.ShouldBe(PaymentStatus.Succeeded);
        payment.CompletedAt.ShouldBe(T0.AddMinutes(1));
    }

    [Fact]
    public void A_second_card_can_pay_after_the_first_was_declined()
    {
        var payment = Payment.Device(Guid.NewGuid(), Prices, T0);

        payment.Fail("declined", T0.AddMinutes(1)).ShouldBeTrue();
        payment.Succeed(T0.AddMinutes(2)).ShouldBeTrue();

        payment.Status.ShouldBe(PaymentStatus.Succeeded);
        payment.FailureReason.ShouldBeNull();
        payment.CompletedAt.ShouldBe(T0.AddMinutes(2));
    }

    [Fact]
    public void Only_a_paid_payment_is_refunded_and_a_late_success_does_not_undo_it()
    {
        var payment = Payment.Device(Guid.NewGuid(), Prices, T0);

        payment.Refund(T0).ShouldBeFalse();
        payment.Succeed(T0.AddMinutes(1)).ShouldBeTrue();
        payment.Refund(T0.AddDays(1)).ShouldBeTrue();
        payment.Refund(T0.AddDays(2)).ShouldBeFalse();
        payment.Succeed(T0.AddDays(2)).ShouldBeFalse();

        payment.Status.ShouldBe(PaymentStatus.Refunded);
        payment.CompletedAt.ShouldBe(T0.AddDays(1));
    }
}

public sealed class SettingsTests
{
    [Fact]
    public void Defaults_are_a_month_of_trial_and_usd_prices()
    {
        var settings = BillingSettings.Default;
        settings.TrialDays.ShouldBe(30);
        settings.Currency.ShouldBe("USD");
        settings.MonthlyCents.ShouldBeGreaterThan(0);
    }

    [Theory]
    [InlineData(0, 500, 30, "InvalidPrice")]
    [InlineData(15000, 0, 30, "InvalidPrice")]
    [InlineData(1_000_001, 500, 30, "InvalidPrice")]
    [InlineData(15000, 1_000_001, 30, "InvalidPrice")]
    [InlineData(15000, 500, -1, "InvalidTrial")]
    [InlineData(15000, 500, 366, "InvalidTrial")]
    public void Wrong_settings_are_refused(long device, long monthly, int trial, string code)
    {
        Should.Throw<DomainException>(() => BillingSettings.Default.Change(device, monthly, trial)).Code.ShouldBe(code);
    }
}

public sealed class ContributionTests
{
    [Fact]
    public void One_cent_per_unit_and_never_for_nothing()
    {
        var c = Contribution.Earned(Guid.NewGuid(), Guid.NewGuid(), ContributionKind.VerifiedBoxes, 7, DateTimeOffset.UtcNow);
        c.CreditCents.ShouldBe(7);
        Should.Throw<ArgumentOutOfRangeException>(() => Contribution.Earned(Guid.NewGuid(), Guid.NewGuid(), ContributionKind.LabeledPhotos, 0, DateTimeOffset.UtcNow));
    }
}
