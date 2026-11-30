using System.Net;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Application.Auth;

/// <summary>The "confirm your email" letter, in the person's preferred language (Ukrainian by default).</summary>
internal static class ConfirmationLetter
{
    private sealed record Texts(string Subject, string Greeting, string Body, string Action, string Ignore);

    private static readonly Dictionary<string, Texts> ByLanguage = new(StringComparer.OrdinalIgnoreCase)
    {
        ["uk"] = new(
            "Підтвердіть пошту для SensePath",
            "Вітаємо, {0}!",
            "Щоб завершити реєстрацію в SensePath, підтвердіть адресу пошти за посиланням нижче.",
            "Підтвердити пошту",
            "Якщо ви не реєструвалися в SensePath, просто проігноруйте цей лист."),
        ["en"] = new(
            "Confirm your email for SensePath",
            "Hello, {0}!",
            "To finish signing up for SensePath, confirm your email address with the link below.",
            "Confirm email",
            "If you did not sign up for SensePath, just ignore this letter."),
    };

    public static EmailMessage Create(UserAccount account, Uri link)
    {
        var t = ByLanguage.GetValueOrDefault(account.PreferredLanguage) ?? ByLanguage["uk"];
        var greeting = string.Format(System.Globalization.CultureInfo.InvariantCulture, t.Greeting, account.DisplayName);
        var url = link.AbsoluteUri;

        var text = $"{greeting}\n\n{t.Body}\n\n{t.Action}: {url}\n\n{t.Ignore}\n";
        var html =
            $"""
            <!doctype html>
            <html lang="{WebUtility.HtmlEncode(account.PreferredLanguage)}">
            <body style="font-family: sans-serif; font-size: 18px; line-height: 1.5;">
              <p>{WebUtility.HtmlEncode(greeting)}</p>
              <p>{WebUtility.HtmlEncode(t.Body)}</p>
              <p><a href="{WebUtility.HtmlEncode(url)}">{WebUtility.HtmlEncode(t.Action)}</a></p>
              <p>{WebUtility.HtmlEncode(t.Ignore)}</p>
            </body>
            </html>
            """;
        return new EmailMessage(account.Email, t.Subject, text, html);
    }
}
