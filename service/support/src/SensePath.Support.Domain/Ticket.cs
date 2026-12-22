namespace SensePath.Support.Domain;

public enum TicketStatus
{
    /// <summary>Waiting for support.</summary>
    Open,

    /// <summary>Support replied; waiting for the user.</summary>
    Answered,

    Closed,
}

/// <summary>
/// A user's question to support. A staff reply marks it answered; the owner's reply opens it
/// again, even after it was closed, so a user never has to start over to say "it broke again".
/// </summary>
public sealed class Ticket
{
    public const int MaxSubjectLength = 150;
    public const int MaxTextLength = 4000;
    public const int MaxNameLength = 200;

    private readonly List<TicketMessage> _messages = [];

    private Ticket()
    {
    }

    public Guid Id { get; private set; }

    public Guid OwnerId { get; private set; }

    public string OwnerName { get; private set; } = string.Empty;

    public string Subject { get; private set; } = string.Empty;

    public TicketStatus Status { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset UpdatedAt { get; private set; }

    public DateTimeOffset? ClosedAt { get; private set; }

    public IReadOnlyList<TicketMessage> Messages => _messages;

    public static Ticket Open(Guid ownerId, string ownerName, string subject, string text, DateTimeOffset now)
    {
        subject = subject?.Trim() ?? string.Empty;
        if (subject.Length == 0 || subject.Length > MaxSubjectLength)
        {
            throw new DomainException("InvalidSubject", $"The subject must be 1–{MaxSubjectLength} characters.");
        }

        var ticket = new Ticket
        {
            Id = Guid.CreateVersion7(now),
            OwnerId = ownerId,
            OwnerName = Name(ownerName),
            Subject = subject,
            Status = TicketStatus.Open,
            CreatedAt = now,
            UpdatedAt = now,
        };
        ticket._messages.Add(TicketMessage.Create(ticket.Id, ownerId, ticket.OwnerName, fromStaff: false, text, now));
        return ticket;
    }

    public TicketMessage Reply(Guid authorId, string authorName, bool fromStaff, string text, DateTimeOffset now)
    {
        if (Status == TicketStatus.Closed && fromStaff)
        {
            throw new DomainException("TicketClosed", "The ticket is closed.");
        }

        var message = TicketMessage.Create(Id, authorId, Name(authorName), fromStaff, text, now);
        _messages.Add(message);
        Status = fromStaff ? TicketStatus.Answered : TicketStatus.Open;
        ClosedAt = null;
        UpdatedAt = now;
        return message;
    }

    public void Close(DateTimeOffset now)
    {
        if (Status == TicketStatus.Closed)
        {
            return;
        }

        Status = TicketStatus.Closed;
        ClosedAt = now;
        UpdatedAt = now;
    }

    private static string Name(string? name)
    {
        name = name?.Trim() ?? string.Empty;
        return name.Length > MaxNameLength ? name[..MaxNameLength] : name;
    }
}

/// <summary>One message in a ticket, from its owner or from support.</summary>
public sealed class TicketMessage
{
    private TicketMessage()
    {
    }

    public Guid Id { get; private set; }

    public Guid TicketId { get; private set; }

    public Guid AuthorId { get; private set; }

    public string AuthorName { get; private set; } = string.Empty;

    public bool FromStaff { get; private set; }

    public string Text { get; private set; } = string.Empty;

    public DateTimeOffset SentAt { get; private set; }

    internal static TicketMessage Create(Guid ticketId, Guid authorId, string authorName, bool fromStaff, string text, DateTimeOffset now)
    {
        text = text?.Trim() ?? string.Empty;
        if (text.Length == 0 || text.Length > Ticket.MaxTextLength)
        {
            throw new DomainException("InvalidText", $"The message must be 1–{Ticket.MaxTextLength} characters.");
        }

        return new TicketMessage
        {
            Id = Guid.CreateVersion7(now),
            TicketId = ticketId,
            AuthorId = authorId,
            AuthorName = authorName,
            FromStaff = fromStaff,
            Text = text,
            SentAt = now,
        };
    }
}
