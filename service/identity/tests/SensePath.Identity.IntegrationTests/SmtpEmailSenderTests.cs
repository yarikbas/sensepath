using System.Net.Http.Json;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Infrastructure.Email;

namespace SensePath.Identity.IntegrationTests;

/// <summary>Sends a real letter through the SMTP adapter to Mailpit (the same mail catcher used locally).</summary>
public sealed class SmtpEmailSenderTests : IAsyncLifetime
{
    private const int SmtpPort = 1025;
    private const int ApiPort = 8025;

    private readonly IContainer _mailpit = new ContainerBuilder("axllent/mailpit:v1.27")
        .WithPortBinding(SmtpPort, assignRandomHostPort: true)
        .WithPortBinding(ApiPort, assignRandomHostPort: true)
        .WithWaitStrategy(Wait.ForUnixContainer().UntilHttpRequestIsSucceeded(r => r.ForPort(ApiPort).ForPath("/livez")))
        .Build();

    public async ValueTask InitializeAsync() => await _mailpit.StartAsync(TestContext.Current.CancellationToken);

    public async ValueTask DisposeAsync() => await _mailpit.DisposeAsync();

    [Fact]
    public async Task Letter_arrives_with_subject_sender_both_bodies_and_the_sound()
    {
        var sender = new SmtpEmailSender(Options.Create(new EmailOptions
        {
            SmtpHost = _mailpit.Hostname,
            SmtpPort = _mailpit.GetMappedPublicPort(SmtpPort),
            FromAddress = "no-reply@sensepath.test",
        }));

        await sender.SendAsync(
            new EmailMessage("olena@example.com", "Підтвердіть пошту", "Текст листа", "<p>Текст листа</p>", new EmailAttachment("Голосовий пароль.mp3", "audio/mpeg", [1, 2, 3])),
            TestContext.Current.CancellationToken);

        using var api = new HttpClient { BaseAddress = new Uri($"http://{_mailpit.Hostname}:{_mailpit.GetMappedPublicPort(ApiPort)}") };
        var list = await api.GetFromJsonAsync<MessageList>("/api/v1/messages", TestContext.Current.CancellationToken);
        var message = list!.Messages.ShouldHaveSingleItem();
        message.Subject.ShouldBe("Підтвердіть пошту");
        message.From.Address.ShouldBe("no-reply@sensepath.test");
        message.To.ShouldHaveSingleItem().Address.ShouldBe("olena@example.com");

        var letter = await api.GetFromJsonAsync<Letter>($"/api/v1/message/{message.ID}", TestContext.Current.CancellationToken);
        letter!.Text.ShouldContain("Текст листа");
        letter.HTML.ShouldContain("<p>Текст листа</p>");
        letter.Attachments.ShouldHaveSingleItem().ShouldBe(new Attachment("Голосовий пароль.mp3", "audio/mpeg", 3));
    }

    private sealed record MessageList(IReadOnlyList<MessageSummary> Messages);

    private sealed record MessageSummary(string ID, string Subject, Mailbox From, IReadOnlyList<Mailbox> To);

    private sealed record Letter(string Text, string HTML, IReadOnlyList<Attachment> Attachments);

    private sealed record Attachment(string FileName, string ContentType, int Size);

    private sealed record Mailbox(string Address);
}
