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

    [Fact]
    public void One_person_of_the_team_holds_a_ticket()
    {
        var (ticket, other) = (NewTicket(), Guid.NewGuid());
        ticket.Take(Staff, T0);
        ticket.Take(Staff, T0.AddHours(1));
        ticket.AssignedAt.ShouldBe(T0);

        Should.Throw<DomainException>(() => ticket.Take(other, T0.AddHours(1))).Code.ShouldBe("TicketTaken");
        Should.Throw<DomainException>(() => ticket.HandOver(other, other, T0.AddHours(1))).Code.ShouldBe("TicketTaken");

        ticket.HandOver(Staff, other, T0.AddHours(2));
        ticket.AssigneeId.ShouldBe(other);
        ticket.HandOver(other, null, T0.AddHours(3));
        ticket.AssigneeId.ShouldBeNull();
        ticket.Take(Staff, T0.AddHours(4));
        ticket.AssigneeId.ShouldBe(Staff);
    }

    [Fact]
    public void A_ticket_that_nobody_answers_for_a_day_can_be_taken_over()
    {
        var (ticket, other) = (NewTicket(), Guid.NewGuid());
        ticket.Take(Staff, T0);
        ticket.Reply(Staff, "Support", fromStaff: true, "Restart it.", T0.AddHours(1));

        // Answered: it waits for the owner, not for support.
        Should.Throw<DomainException>(() => ticket.Take(other, T0.AddDays(5))).Code.ShouldBe("TicketTaken");

        ticket.Reply(Owner, "Olena", fromStaff: false, "Still silent.", T0.AddDays(5));
        Should.Throw<DomainException>(() => ticket.Take(other, T0.AddDays(5).AddHours(1))).Code.ShouldBe("TicketTaken");
        ticket.HolderFor(other, T0.AddDays(5).AddHours(1)).ShouldBe(Staff);

        ticket.HolderFor(other, T0.AddDays(7)).ShouldBeNull();
        ticket.HolderFor(Staff, T0.AddDays(7)).ShouldBe(Staff);
        ticket.Take(other, T0.AddDays(7));
        ticket.AssigneeId.ShouldBe(other);
        ticket.HolderFor(Staff, T0.AddDays(7)).ShouldBe(other);
    }

    [Fact]
    public void A_question_to_an_admin_waits_until_an_admin_answers()
    {
        var ticket = NewTicket();
        ticket.WaitsForAdmin.ShouldBeFalse();

        ticket.AskAdmin(Staff, "Support", "Is it a known fault?", T0.AddHours(1)).Internal.ShouldBeTrue();
        ticket.WaitsForAdmin.ShouldBeTrue();
        ticket.Status.ShouldBe(TicketStatus.Open);
        ticket.UpdatedAt.ShouldBe(T0); // the person has waited since then

        ticket.AdminAnswered(T0.AddHours(2));
        ticket.WaitsForAdmin.ShouldBeFalse();
        ticket.AskAdmin(Staff, "Support", "And now?", T0.AddHours(3));
        ticket.WaitsForAdmin.ShouldBeTrue();
    }

    [Fact]
    public void The_owner_says_whether_it_helped_after_the_end()
    {
        var ticket = NewTicket();
        Should.Throw<DomainException>(() => ticket.Rate(true)).Code.ShouldBe("TicketNotClosed");

        ticket.Close(T0);
        ticket.Rate(true);
        ticket.Helped.ShouldBe(true);

        ticket.Reply(Owner, "Olena", fromStaff: false, "Broke again.", T0.AddHours(1));
        ticket.Helped.ShouldBeNull();
    }

    [Fact]
    public void A_recording_is_a_short_sound_and_there_is_one_for_a_message()
    {
        var message = NewTicket().Messages[0];
        foreach (var (type, size) in new[] { ("text/html", 10), ("audio/webm", 0), ("audio/webm", TicketRecording.MaxBytes + 1) })
        {
            Should.Throw<DomainException>(() => TicketRecording.Create(message, type, new byte[size])).Code.ShouldBe("InvalidRecording");
        }

        TicketRecording.Create(message, "audio/webm;codecs=opus", [1, 2]).ContentType.ShouldBe("audio/webm");
        message.Spoken.ShouldBeTrue();
        Should.Throw<DomainException>(() => TicketRecording.Create(message, "audio/webm", [1])).Code.ShouldBe("InvalidRecording");
    }
}
