using SensePath.Support.Domain;

namespace SensePath.Support.UnitTests;

public sealed class TicketTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.NewGuid();
    private static readonly Guid Staff = Guid.NewGuid();

    private static Ticket NewTicket() => Ticket.Open(Owner, "Olena", "Device does not speak", "After the update it is silent.", T0);

    [Fact]
    public void A_new_ticket_is_open_and_holds_the_first_message()
    {
        var ticket = NewTicket();

        ticket.Status.ShouldBe(TicketStatus.Open);
        ticket.OwnerId.ShouldBe(Owner);
        ticket.Subject.ShouldBe("Device does not speak");
        ticket.Messages.Count.ShouldBe(1);
        ticket.Messages[0].FromStaff.ShouldBeFalse();
        ticket.Messages[0].AuthorName.ShouldBe("Olena");
        ticket.UpdatedAt.ShouldBe(T0);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void A_ticket_needs_a_subject(string subject)
    {
        Should.Throw<DomainException>(() => Ticket.Open(Owner, "Olena", subject, "text", T0)).Code.ShouldBe("InvalidSubject");
    }

    [Fact]
    public void Subject_and_text_have_limits()
    {
        Should.Throw<DomainException>(() => Ticket.Open(Owner, "Olena", new string('a', Ticket.MaxSubjectLength + 1), "text", T0))
            .Code.ShouldBe("InvalidSubject");
        Should.Throw<DomainException>(() => Ticket.Open(Owner, "Olena", "subject", new string('a', Ticket.MaxTextLength + 1), T0))
            .Code.ShouldBe("InvalidText");
        Should.Throw<DomainException>(() => Ticket.Open(Owner, "Olena", "subject", " ", T0)).Code.ShouldBe("InvalidText");
    }

    [Fact]
    public void A_staff_reply_answers_the_ticket_and_a_user_reply_opens_it_again()
    {
        var ticket = NewTicket();

        ticket.Reply(Staff, "Support", fromStaff: true, "Please restart it.", T0.AddHours(1));
        ticket.Status.ShouldBe(TicketStatus.Answered);
        ticket.UpdatedAt.ShouldBe(T0.AddHours(1));

        ticket.Reply(Owner, "Olena", fromStaff: false, "Still silent.", T0.AddHours(2));
        ticket.Status.ShouldBe(TicketStatus.Open);
        ticket.Messages.Count.ShouldBe(3);
    }

    [Fact]
    public void A_closed_ticket_reopens_when_its_owner_writes_but_not_when_staff_writes()
    {
        var ticket = NewTicket();
        ticket.Close(T0.AddHours(1));
        ticket.Status.ShouldBe(TicketStatus.Closed);
        ticket.ClosedAt.ShouldBe(T0.AddHours(1));

        Should.Throw<DomainException>(() => ticket.Reply(Staff, "Support", fromStaff: true, "ok", T0.AddHours(2))).Code.ShouldBe("TicketClosed");

        ticket.Reply(Owner, "Olena", fromStaff: false, "It broke again.", T0.AddHours(3));
        ticket.Status.ShouldBe(TicketStatus.Open);
        ticket.ClosedAt.ShouldBeNull();
    }

    [Fact]
    public void Closing_twice_keeps_the_first_close_time()
    {
        var ticket = NewTicket();
        ticket.Close(T0.AddHours(1));
        ticket.Close(T0.AddHours(5));

        ticket.ClosedAt.ShouldBe(T0.AddHours(1));
    }

    [Fact]
    public void A_reply_needs_text()
    {
        Should.Throw<DomainException>(() => NewTicket().Reply(Owner, "Olena", false, "", T0)).Code.ShouldBe("InvalidText");
    }
}
