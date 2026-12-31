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
/// One person of the support team holds a ticket, so nobody answers it twice.
/// </summary>
public sealed class Ticket
{
    public const int MaxSubjectLength = 150;
    public const int MaxTextLength = 4000;
    public const int MaxNameLength = 200;

    /// <summary>After this long without an answer anybody else of the team may take the ticket.</summary>
    public static readonly TimeSpan HoldsFor = TimeSpan.FromHours(24);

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

    /// <summary>The device does not work at all: goes before everything else.</summary>
    public bool Urgent { get; private set; }

    /// <summary>Who of the support team answers; <c>null</c> while nobody has taken it.</summary>
    public Guid? AssigneeId { get; private set; }

    public DateTimeOffset? AssignedAt { get; private set; }

    /// <summary>Support asked an admin. From then on admins may read this ticket and no other.</summary>
    public DateTimeOffset? AdminAskedAt { get; private set; }

    public DateTimeOffset? AdminAnsweredAt { get; private set; }

    /// <summary>What the owner said after the ticket was closed.</summary>
    public bool? Helped { get; private set; }

    public bool WaitsForAdmin => AdminAskedAt is not null && AdminAnsweredAt is null && Status != TicketStatus.Closed;

    public IReadOnlyList<TicketMessage> Messages => _messages;

    public static Ticket Open(Guid ownerId, string ownerName, string subject, string text, DateTimeOffset now, bool urgent = false)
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
            Urgent = urgent,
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
        Helped = null;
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

    /// <summary>One person of the team begins to answer. Asking again is fine; somebody else's ticket is not taken away.</summary>
    public void Take(Guid staffId, DateTimeOffset now)
    {
        if (AssigneeId == staffId)
        {
            return;
        }

        if (IsHeldFrom(staffId, now))
        {
            throw new DomainException("TicketTaken", "Somebody else is answering this ticket.");
        }

        AssigneeId = staffId;
        AssignedAt = now;
    }

    /// <summary>Who answers, as this person of the team sees it: nobody when they may take the ticket over.</summary>
    public Guid? HolderFor(Guid staffId, DateTimeOffset now) => AssigneeId == staffId || IsHeldFrom(staffId, now) ? AssigneeId : null;

    /// <summary>To a colleague, or with <c>null</c> back to everybody.</summary>
    public void HandOver(Guid staffId, Guid? to, DateTimeOffset now)
    {
        Take(staffId, now);
        AssigneeId = to;
        AssignedAt = to is null ? null : now;
    }

    public void MarkUrgent(bool urgent) => Urgent = urgent;

    /// <summary>A note between support and admins. The owner never sees it.</summary>
    public TicketMessage Note(Guid authorId, string authorName, string text, DateTimeOffset now)
    {
        var note = TicketMessage.Create(Id, authorId, Name(authorName), fromStaff: true, text, now, isInternal: true);
        _messages.Add(note);
        return note;
    }

    /// <summary>Support does not know the answer: the question goes to the admins, together with the conversation.</summary>
    public TicketMessage AskAdmin(Guid staffId, string staffName, string question, DateTimeOffset now)
    {
        if (Status == TicketStatus.Closed)
        {
            throw new DomainException("TicketClosed", "The ticket is closed.");
        }

        Take(staffId, now);
        var note = Note(staffId, staffName, question, now);
        AdminAskedAt = now;
        AdminAnsweredAt = null;
        return note;
    }

    public void AdminAnswered(DateTimeOffset now)
    {
        if (WaitsForAdmin)
        {
            AdminAnsweredAt = now;
        }
    }

    /// <summary>One question after the end: did it help?</summary>
    public void Rate(bool helped)
    {
        if (Status != TicketStatus.Closed)
        {
            throw new DomainException("TicketNotClosed", "The ticket is not closed yet.");
        }

        Helped = helped;
    }

    private bool IsHeldFrom(Guid staffId, DateTimeOffset now) =>
        AssigneeId is { } holder && holder != staffId && !(Status == TicketStatus.Open && now - Max(AssignedAt!.Value, UpdatedAt) > HoldsFor);

    private static DateTimeOffset Max(DateTimeOffset a, DateTimeOffset b) => a > b ? a : b;

    private static string Name(string? name)
    {
        name = name?.Trim() ?? string.Empty;
        // Never half an emoji: the database refuses such a text.
        return name.Length > MaxNameLength ? name[..(char.IsHighSurrogate(name[MaxNameLength - 1]) ? MaxNameLength - 1 : MaxNameLength)] : name;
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

    /// <summary>A note of the team that the owner of the ticket does not see.</summary>
    public bool Internal { get; private set; }

    /// <summary>The message was spoken, and <see cref="TicketRecording"/> has the sound.</summary>
    public bool Spoken { get; private set; }

    public string Text { get; private set; } = string.Empty;

    public DateTimeOffset SentAt { get; private set; }

    internal static TicketMessage Create(Guid ticketId, Guid authorId, string authorName, bool fromStaff, string text, DateTimeOffset now, bool isInternal = false)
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
            Internal = isInternal,
        };
    }

    internal void HasRecording() => Spoken = true;
}

/// <summary>The sound of a spoken message: the text comes from speech recognition, which can mishear.</summary>
public sealed class TicketRecording
{
    /// <summary>About two minutes of speech as browsers record it.</summary>
    public const int MaxBytes = 2 * 1024 * 1024;

    private static readonly string[] Types = ["audio/webm", "audio/ogg", "audio/mp4"];

    private TicketRecording()
    {
    }

    public Guid MessageId { get; private set; }

    public string ContentType { get; private set; } = string.Empty;

    public byte[] Data { get; private set; } = [];

    public static TicketRecording Create(TicketMessage message, string? contentType, byte[] data)
    {
        ArgumentNullException.ThrowIfNull(message);
        ArgumentNullException.ThrowIfNull(data);
        var type = contentType?.Split(';')[0].Trim().ToLowerInvariant();
        if (type is null || !Types.Contains(type) || data.Length is 0 or > MaxBytes || message.Spoken)
        {
            throw new DomainException("InvalidRecording", $"One recording of at most {MaxBytes} bytes: {string.Join(", ", Types)}.");
        }

        message.HasRecording();
        return new TicketRecording { MessageId = message.Id, ContentType = type, Data = data };
    }
}
