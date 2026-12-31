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

        account.PaidBy([(1, T0.AddDays(10))]);
        account.PaidUntil.ShouldBe(T0.AddDays(30).AddMonths(1));
        account.StatusAt(T0.AddDays(40)).ShouldBe(SubscriptionStatus.Active);

        account.PaidBy([(2, T0.AddDays(200)), (1, T0.AddDays(10))]);
        account.PaidUntil.ShouldBe(T0.AddDays(200).AddMonths(2));
    }

    [Fact]
    public void Months_paid_one_by_one_are_as_long_as_paid_at_once()
    {
        var account = Account.Open(Guid.NewGuid(), "a@example.com", new(2027, 1, 1, 12, 0, 0, TimeSpan.Zero), trialDays: 30);
        account.TrialEndsAt.Day.ShouldBe(31);

        account.PaidBy([(1, T0.AddDays(23)), (1, T0.AddDays(24)), (1, T0.AddDays(70))]);

        account.PaidUntil.ShouldBe(new DateTimeOffset(2027, 4, 30, 12, 0, 0, TimeSpan.Zero));
    }

    [Fact]
    public void A_payment_given_back_leaves_what_the_others_bought()
    {
        var account = Account.Open(Guid.NewGuid(), "a@example.com", T0, trialDays: 30);
        account.PaidBy([(1, T0), (3, T0.AddDays(5))]);

        account.PaidBy([(3, T0.AddDays(5))]);
        account.PaidUntil.ShouldBe(T0.AddDays(30).AddMonths(3));

        account.PaidBy([]);
        account.PaidUntil.ShouldBeNull();
        account.StatusAt(T0.AddDays(10)).ShouldBe(SubscriptionStatus.Trial, "the trial was free");
        account.StatusAt(T0.AddDays(31)).ShouldBe(SubscriptionStatus.Expired);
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

    private static Payment Month() => Payment.Subscription(Guid.NewGuid(), Guid.NewGuid(), 1, Prices, 0, T0);

    [Fact]
    public void A_result_is_applied_once()
    {
        var payment = Month();

        payment.Succeed(T0.AddMinutes(1)).ShouldBeTrue();
        payment.Succeed(T0.AddMinutes(2)).ShouldBeFalse();
        payment.Fail("late failure", T0.AddMinutes(3)).ShouldBeFalse();
        payment.Status.ShouldBe(PaymentStatus.Succeeded);
        payment.CompletedAt.ShouldBe(T0.AddMinutes(1));
    }

    [Fact]
    public void A_second_card_can_pay_after_the_first_was_declined()
    {
        var payment = Month();

        payment.Fail("declined", T0.AddMinutes(1)).ShouldBeTrue();
        payment.Succeed(T0.AddMinutes(2)).ShouldBeTrue();

        payment.Status.ShouldBe(PaymentStatus.Succeeded);
        payment.FailureReason.ShouldBeNull();
        payment.CompletedAt.ShouldBe(T0.AddMinutes(2));
    }

    [Fact]
    public void Only_a_paid_payment_is_refunded_and_a_late_success_does_not_undo_it()
    {
        var payment = Month();

        payment.Refund(T0).ShouldBeFalse();
        payment.Succeed(T0.AddMinutes(1)).ShouldBeTrue();
        payment.Refund(T0.AddDays(1)).ShouldBeTrue();
        payment.Refund(T0.AddDays(2)).ShouldBeFalse();
        payment.Succeed(T0.AddDays(2)).ShouldBeFalse();

        payment.Status.ShouldBe(PaymentStatus.Refunded);
        payment.CompletedAt.ShouldBe(T0.AddDays(1));
        payment.RefundedCents.ShouldBe(payment.AmountCents);
    }

    [Fact]
    public void A_part_given_back_is_counted_and_the_payment_stands()
    {
        var payment = Month();
        payment.RefundPart(100);
        payment.RefundedCents.ShouldBe(0, "nothing is paid yet");
        payment.Succeed(T0);

        payment.RefundPart(100);
        payment.RefundPart(40); // an old notice that comes late

        payment.RefundedCents.ShouldBe(100);
        payment.Status.ShouldBe(PaymentStatus.Succeeded);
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
    [InlineData(0, 30, "InvalidPrice")]
    [InlineData(1_000_001, 30, "InvalidPrice")]
    [InlineData(500, -1, "InvalidTrial")]
    [InlineData(500, 366, "InvalidTrial")]
    public void Wrong_settings_are_refused(long monthly, int trial, string code)
    {
        Should.Throw<DomainException>(() => BillingSettings.Default.Change(monthly, trial)).Code.ShouldBe(code);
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
