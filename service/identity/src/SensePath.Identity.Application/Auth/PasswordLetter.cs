using System.Net;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Application.Auth;

/// <summary>
/// The letter with the link that sets a password, in the person's preferred language (Ukrainian by default).
/// It repeats nothing typed at registration: a stranger could have typed it to send their own text.
/// </summary>
internal static class PasswordLetter
{
    private sealed record Texts(string Subject, string Body, string Action, string Ignore);

    private static readonly Dictionary<string, Texts> ByLanguage = new(StringComparer.OrdinalIgnoreCase)
    {
        ["uk"] = new(
            "Посилання для входу в SensePath",
            "Щоб задати пароль і увійти в SensePath, перейдіть за посиланням нижче. Воно діє 2 дні та спрацьовує один раз.",
            "Задати пароль",
            "Якщо ви цього не просили, просто проігноруйте цей лист. Без нього ніхто не змінить ваш пароль."),
        ["en"] = new(
            "Your SensePath sign-in link",
            "To set a password and sign in to SensePath, follow the link below. It is valid for 2 days and works once.",
            "Set a password",
            "If you did not ask for this, just ignore this letter. Nobody can change your password without it."),
    };

    public static EmailMessage Create(UserAccount account, Uri link)
    {
        var t = ByLanguage.GetValueOrDefault(account.PreferredLanguage) ?? ByLanguage["uk"];
        var url = link.AbsoluteUri;

        var text = $"{t.Body}\n\n{t.Action}: {url}\n\n{t.Ignore}\n";
        var html =
            $"""
            <!doctype html>
            <html lang="{WebUtility.HtmlEncode(account.PreferredLanguage)}">
            <body style="font-family: sans-serif; font-size: 18px; line-height: 1.5;">
              <p>{WebUtility.HtmlEncode(t.Body)}</p>
              <p><a href="{WebUtility.HtmlEncode(url)}">{WebUtility.HtmlEncode(t.Action)}</a></p>
              <p>{WebUtility.HtmlEncode(t.Ignore)}</p>
            </body>
            </html>
            """;
        return new EmailMessage(account.Email, t.Subject, text, html);
    }
}
