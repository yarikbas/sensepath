using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Application.News;

/// <summary>
/// The texts of the letters about news, in the person's preferred language (Ukrainian by default). The news itself
/// comes first, also in the subject: a phone reads that aloud. An answer of support is in the letter as a whole, so
/// nobody has to come to the site only to hear it.
/// </summary>
internal static class NewsLetter
{
    private sealed record Texts(
        string Language,
        string LearnedSubject,
        string Learned,
        string LearnedNext,
        string DemoSubject,
        string DemoLearned,
        string LearnedDemo,
        string OpenConfiguration,
        string AnsweredSubject,
        string Answered,
        string OpenTicket,
        string NoReply);

    private static readonly Texts Ukrainian = new(
        "uk",
        "Модель навчилася: «{0}»",
        "Модель конфігурації «{0}» завершила навчання.",
        "Щоб пристрій почав шукати нові речі, завантажте конфігурацію на пристрій.",
        "Демонстрація навчання завершилася: «{0}»",
        "Демонстраційне навчання для конфігурації «{0}» завершилося.",
        "Це демонстрація: справжнє навчання запрацює пізніше, тому пристрій ще не вміє шукати нові речі.",
        "Відкрити конфігурацію",
        "Підтримка відповіла: «{0}»",
        "Підтримка відповіла на ваше звернення «{0}»:",
        "Відкрити розмову й написати ще",
        "Цей лист надіслано автоматично. Відповідь на нього ніхто не прочитає, тому пишіть нам на сайті.");

    private static readonly Dictionary<string, Texts> ByLanguage = new(StringComparer.OrdinalIgnoreCase)
    {
        ["uk"] = Ukrainian,
        ["en"] = new(
            "en",
            "The model has learned: “{0}”",
            "The model of the configuration “{0}” has finished learning.",
            "Load the configuration onto the device, so that it starts to look for the new things.",
            "The demonstration of learning is over: “{0}”",
            "The demonstration of learning for the configuration “{0}” is over.",
            "This is a demonstration: real training will work later, so the device cannot look for the new things yet.",
            "Open the configuration",
            "Support answered: “{0}”",
            "Support answered your request “{0}”:",
            "Open the conversation and write more",
            "This letter was sent automatically. Nobody reads replies to it, so please write to us on the site."),
    };

    public static EmailMessage ModelLearned(UserAccount account, string name, bool demo, string? link)
    {
        var t = For(account);
        return demo
            ? Create(account, t, With(t.DemoSubject, name), [With(t.DemoLearned, name), t.LearnedDemo], t.OpenConfiguration, link)
            : Create(account, t, With(t.LearnedSubject, name), [With(t.Learned, name), t.LearnedNext], t.OpenConfiguration, link);
    }

    public static EmailMessage SupportAnswered(UserAccount account, string subject, string answer, string? link)
    {
        var t = For(account);
        return Create(account, t, With(t.AnsweredSubject, subject), [With(t.Answered, subject), .. Paragraphs(answer)], t.OpenTicket, link);
    }

    private static Texts For(UserAccount account) => ByLanguage.GetValueOrDefault(account.PreferredLanguage) ?? Ukrainian;

    /// <summary>Words of a person inside our sentence: one line, whatever they contain.</summary>
    private static string With(string text, string words) =>
        text.Replace("{0}", string.Join(' ', words.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)), StringComparison.Ordinal);

    private static string[] Paragraphs(string text) =>
        text.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    private static EmailMessage Create(UserAccount account, Texts t, string subject, IReadOnlyList<string> paragraphs, string open, string? link)
    {
        List<string> text = [.. paragraphs];
        List<string> html = [.. paragraphs.Select(LetterLook.Paragraph)];
        if (link is not null)
        {
            text.Add($"{open}: {link}");
            html.Add(LetterLook.Link(open, link));
        }

        text.Add(t.NoReply);
        html.Add(LetterLook.Paragraph(t.NoReply));
        return new EmailMessage(
            account.Email,
            subject,
            string.Join("\n\n", text) + "\n",
            LetterLook.Page(t.Language, html));
    }
}
