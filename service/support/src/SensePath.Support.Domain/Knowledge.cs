namespace SensePath.Support.Domain;

/// <summary>A question that many people ask, with its answer. The site shows them to everybody.</summary>
public sealed class FrequentQuestion
{
    public const int MaxQuestionLength = 200;

    public static readonly IReadOnlyList<string> Languages = ["uk", "en"];

    private FrequentQuestion()
    {
    }

    public Guid Id { get; private set; }

    public string Language { get; private set; } = string.Empty;

    public string Question { get; private set; } = string.Empty;

    public string Answer { get; private set; } = string.Empty;

    public DateTimeOffset CreatedAt { get; private set; }

    public static FrequentQuestion Create(string language, string question, string answer, DateTimeOffset now)
    {
        if (!Languages.Contains(language))
        {
            throw new DomainException("InvalidLanguage", $"The language must be one of: {string.Join(", ", Languages)}.");
        }

        var entry = new FrequentQuestion { Id = Guid.CreateVersion7(now), Language = language, CreatedAt = now };
        entry.Change(question, answer);
        return entry;
    }

    public void Change(string question, string answer)
    {
        Question = Texts.Checked(question, MaxQuestionLength, "InvalidQuestion");
        Answer = Texts.Checked(answer, Ticket.MaxTextLength, "InvalidText");
    }
}

/// <summary>An answer of support to a common problem: put into the reply with one press and corrected there.</summary>
public sealed class QuickReply
{
    public const int MaxTitleLength = 100;

    private QuickReply()
    {
    }

    public Guid Id { get; private set; }

    public string Title { get; private set; } = string.Empty;

    public string Text { get; private set; } = string.Empty;

    public static QuickReply Create(string title, string text, DateTimeOffset now)
    {
        var reply = new QuickReply { Id = Guid.CreateVersion7(now) };
        reply.Change(title, text);
        return reply;
    }

    public void Change(string title, string text)
    {
        Title = Texts.Checked(title, MaxTitleLength, "InvalidTitle");
        Text = Texts.Checked(text, Ticket.MaxTextLength, "InvalidText");
    }
}

/// <summary>
/// Somebody of the support team, known from the moment they first opened the queue, so that a colleague can hand
/// them a ticket. Roles live in identity; who has not come for a month is not offered.
/// </summary>
public sealed class Colleague
{
    public static readonly TimeSpan RememberedFor = TimeSpan.FromDays(30);

    /// <summary>A token that says "support" may live a little longer than the role; whoever comes later has the role again.</summary>
    public static readonly TimeSpan TokenOutlivesRole = TimeSpan.FromHours(1);

    private Colleague()
    {
    }

    public Guid Id { get; private set; }

    public string Name { get; private set; } = string.Empty;

    public DateTimeOffset SeenAt { get; private set; }

    /// <summary>When the person lost the role or was blocked; null for who belongs to the team.</summary>
    public DateTimeOffset? LeftAt { get; private set; }

    public static Colleague Create(Guid id, string name, DateTimeOffset now) => new() { Id = id, Name = name, SeenAt = now };

    public void Seen(string name, DateTimeOffset now)
    {
        Name = name;
        SeenAt = now;
    }
}

internal static class Texts
{
    public static string Checked(string? text, int most, string code)
    {
        text = text?.Trim() ?? string.Empty;
        return text.Length > 0 && text.Length <= most ? text : throw new DomainException(code, $"The text must be 1–{most} characters.");
    }
}
