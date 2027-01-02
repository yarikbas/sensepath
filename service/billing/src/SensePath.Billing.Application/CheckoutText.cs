namespace SensePath.Billing.Application;

/// <summary>What the person reads on the payment page, in the language of the site.</summary>
internal static class CheckoutText
{
    public static string Subscription(string? language, int months) =>
        string.Equals(language, "en", StringComparison.OrdinalIgnoreCase)
            ? $"SensePath subscription, {months} {(months == 1 ? "month" : "months")}"
            : $"Підписка SensePath, {months} міс.";
}
