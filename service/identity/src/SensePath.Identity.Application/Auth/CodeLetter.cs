using System.Net;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Application.Auth;

/// <summary>
/// The letter with the spoken password, in the person's preferred language (Ukrainian by default). There is no link:
/// the person goes back to the site and says the words. They are in the subject too, so a phone that reads new letters
/// aloud says them at once; without the browser that asked for the letter they open nothing. A sound file says them to
/// those who have no such phone; no mail program plays it by itself.
/// It repeats nothing typed at registration: a stranger could have typed it to send their own text.
/// </summary>
internal static class CodeLetter
{
    private sealed record Texts(string Subject, string Code, string Sound, string FileName, string SignIn, string Registration, string Password, string Deletion,
        string DeletionSubject, string Body, string Ignore);

    private static readonly Dictionary<string, Texts> ByLanguage = new(StringComparer.OrdinalIgnoreCase)
    {
        ["uk"] = new(
            "Голосовий пароль SensePath",
            "Ваш голосовий пароль",
            "Щоб послухати ці слова, відкрийте файл «Послухати слова» в цьому листі.",
            "Послухати слова.mp3",
            "Ці слова потрібні, щоб увійти на сайт.",
            "Ці слова потрібні, щоб завершити реєстрацію. Якщо акаунт уже був, у нього буде новий пароль.",
            "Ці слова потрібні, щоб задати новий пароль.",
            "Увага: ці слова назавжди видалять ваш акаунт і всі ваші дані.",
            "Видалення акаунта SensePath",
            "Поверніться на сайт SensePath і скажіть ці три слова або введіть їх. Пароль діє {0} хвилин, спрацьовує один раз і лише там, де ви його просили.",
            "Нікому не кажіть цих слів. Якщо ви їх не просили, просто проігноруйте цей лист."),
        ["en"] = new(
            "SensePath spoken password",
            "Your spoken password",
            "To listen to these words, open the file “Listen to the words” in this letter.",
            "Listen to the words.mp3",
            "These words sign you in.",
            "These words finish your registration. If you already had an account, it gets a new password.",
            "These words let you set a new password.",
            "Attention: these words delete your account and all your data for good.",
            "Deleting your SensePath account",
            "Go back to the SensePath site and say these three words or type them. The password is valid for {0} minutes, works once and only where you asked for it.",
            "Tell nobody these words. If you did not ask for them, just ignore this letter."),
    };

    public static EmailMessage Create(UserAccount account, IReadOnlyList<string> words, byte[]? sound, TimeSpan lifetime, LetterPurpose purpose, bool isRegistration)
    {
        var t = ByLanguage.GetValueOrDefault(account.PreferredLanguage) ?? ByLanguage["uk"];
        var code = string.Join(", ", words);
        var body = t.Body.Replace("{0}", $"{lifetime.TotalMinutes:0}", StringComparison.Ordinal);
        var reason = purpose switch
        {
            LetterPurpose.Deletion => t.Deletion,
            LetterPurpose.Password => t.Password,
            _ => isRegistration ? t.Registration : t.SignIn,
        };
        var subject = purpose == LetterPurpose.Deletion ? t.DeletionSubject : t.Subject;
        if (sound is not null)
        {
            body = $"{t.Sound} {body}";
        }

        var text = $"{t.Code}: {code}.\n\n{reason}\n\n{body}\n\n{t.Ignore}\n";
        var html =
            $"""
            <!doctype html>
            <html lang="{WebUtility.HtmlEncode(account.PreferredLanguage)}">
            <body style="font-family: sans-serif; font-size: 18px; line-height: 1.5;">
              <p>{WebUtility.HtmlEncode(t.Code)}:</p>
              <p style="font-size: 28px; font-weight: bold;">{WebUtility.HtmlEncode(code)}.</p>
              <p>{WebUtility.HtmlEncode(reason)}</p>
              <p>{WebUtility.HtmlEncode(body)}</p>
              <p>{WebUtility.HtmlEncode(t.Ignore)}</p>
            </body>
            </html>
            """;
        return new EmailMessage(account.Email, $"{subject}: {code}", text, html, sound is null ? null : new EmailAttachment(t.FileName, "audio/mpeg", sound));
    }
}
