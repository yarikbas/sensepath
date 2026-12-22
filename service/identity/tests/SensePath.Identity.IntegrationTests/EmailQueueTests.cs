using System.Threading.Channels;
using Microsoft.Extensions.Logging.Abstractions;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Infrastructure.Email;

namespace SensePath.Identity.IntegrationTests;

public class EmailQueueTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Callers_do_not_wait_for_the_mail_server_and_one_failed_letter_does_not_stop_the_next()
    {
        var server = new SlowServer();
        using var queue = new EmailQueue(server, NullLogger<EmailQueue>.Instance);
        await queue.StartAsync(Ct);

        await queue.SendAsync(Letter("broken@example.com"), Ct);
        await queue.SendAsync(Letter("olena@example.com"), Ct);
        server.Delivered.Reader.TryPeek(out _).ShouldBeFalse(); // both calls returned while the server was still busy

        server.Ready.SetResult();
        (await server.Delivered.Reader.ReadAsync(Ct)).ShouldBe("olena@example.com");
        await queue.StopAsync(Ct);
    }

    private static EmailMessage Letter(string to) => new(to, "Subject", "Text", "<p>Text</p>");

    private sealed class SlowServer : IEmailSender
    {
        public TaskCompletionSource Ready { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Channel<string> Delivered { get; } = Channel.CreateUnbounded<string>();

        public async Task SendAsync(EmailMessage message, CancellationToken cancellationToken)
        {
            await Ready.Task.WaitAsync(cancellationToken);
            if (message.To.StartsWith("broken", StringComparison.Ordinal))
            {
                throw new InvalidOperationException("SMTP refused the letter");
            }

            await Delivered.Writer.WriteAsync(message.To, cancellationToken);
        }
    }
}
