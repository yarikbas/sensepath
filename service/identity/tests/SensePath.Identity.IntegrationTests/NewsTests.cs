using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Devices.V1;
using SensePath.Contracts.Support.V1;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Identity.IntegrationTests;

public sealed class NewsTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<(string Email, Guid Id)> PersonAsync()
    {
        var email = $"news-{Guid.NewGuid():N}@example.com";
        await factory.RegisterAsync(factory.CreateClient(), email);
        await using var scope = factory.Services.CreateAsyncScope();
        return (email, (await scope.ServiceProvider.GetRequiredService<IUserAccounts>().FindByEmailAsync(email, Ct))!.Id);
    }

    private async Task<InboxResult> DeliverAsync(IMessage payload, Guid? eventId = null)
    {
        var envelope = new EventEnvelope
        {
            EventId = (eventId ?? Guid.NewGuid()).ToString(),
            EventType = payload.Descriptor.FullName,
            AggregateId = "any",
            OccurredAt = Timestamp.FromDateTimeOffset(DateTimeOffset.UtcNow),
            Payload = Any.Pack(payload),
        }.ToByteArray();
        await using var scope = factory.Services.CreateAsyncScope();
        var processor = new InboxProcessor<IdentityDb>(
            scope.ServiceProvider.GetRequiredService<IdentityDb>(),
            scope.ServiceProvider,
            scope.ServiceProvider.GetRequiredService<EventHandlerRegistry>(),
            "identity",
            TimeProvider.System);
        return await processor.ProcessAsync(envelope, Ct);
    }

    [Fact]
    public async Task An_answer_of_support_comes_by_mail_once_even_when_the_event_comes_twice()
    {
        var (email, id) = await PersonAsync();
        var answered = new TicketAnswered { TicketId = Guid.NewGuid().ToString(), OwnerId = id.ToString(), Subject = "Мовчить", Answer = "Перезапустіть його." };
        var eventId = Guid.NewGuid();

        (await DeliverAsync(answered, eventId)).ShouldBe(InboxResult.Handled);
        (await DeliverAsync(answered, eventId)).ShouldNotBe(InboxResult.Handled);

        var letter = factory.Mailbox.LettersTo(email).Where(m => m.Subject == "Підтримка відповіла: «Мовчить»").ShouldHaveSingleItem();
        letter.TextBody.ShouldContain("Перезапустіть його.");
        letter.TextBody.ShouldContain($"http://localhost:8080/support/{answered.TicketId}");
    }

    [Fact]
    public async Task A_model_that_has_learned_comes_by_mail()
    {
        var (email, id) = await PersonAsync();

        (await DeliverAsync(new ConfigurationTrained { ConfigurationId = Guid.NewGuid().ToString(), OwnerId = id.ToString(), Name = "Дім", Demo = true })).ShouldBe(InboxResult.Handled);

        factory.Mailbox.LettersTo(email)[^1].Subject.ShouldBe("Демонстрація навчання завершилася: «Дім»");
    }

    [Fact]
    public async Task News_for_an_account_that_is_gone_or_with_a_broken_id_is_skipped()
    {
        (await DeliverAsync(new ConfigurationTrained { ConfigurationId = Guid.NewGuid().ToString(), OwnerId = Guid.NewGuid().ToString(), Name = "Дім" })).ShouldBe(InboxResult.Handled);
        (await DeliverAsync(new TicketAnswered { TicketId = "?", OwnerId = "?", Subject = "a", Answer = "b" })).ShouldBe(InboxResult.Handled);
    }
}
