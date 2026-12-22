using System.Globalization;
using SensePath.Billing.Application;

namespace SensePath.Billing.Infrastructure.Payments;

/// <summary>Amounts as providers write them ("12.50") and as we count them (1250 cents).</summary>
internal static class Money
{
    public static string Write(long cents) => (cents / 100m).ToString("0.00", CultureInfo.InvariantCulture);

    /// <summary>An unreadable amount becomes 0, which matches no payment.</summary>
    public static Charge Read(string? amount, string? currency) => new(
        decimal.TryParse(amount, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value) && value < 1_000_000 ? (long)Math.Round(value * 100) : 0,
        currency ?? string.Empty);
}
