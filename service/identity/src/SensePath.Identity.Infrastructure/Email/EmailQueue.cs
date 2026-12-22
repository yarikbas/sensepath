using System.Threading.Channels;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Email;

/// <summary>
/// Sends letters in the background. A mail server takes a second or more; if callers waited for it, the time
/// of the answer would tell which addresses have an account. A letter that fails can be asked for again.
/// </summary>
internal sealed partial class EmailQueue(IEmailSender mailServer, ILogger<EmailQueue> logger) : BackgroundService, IEmailSender
{
    private readonly Channel<EmailMessage> _letters = Channel.CreateBounded<EmailMessage>(1000);

    public Task SendAsync(EmailMessage message, CancellationToken cancellationToken) =>
        _letters.Writer.WriteAsync(message, cancellationToken).AsTask();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var letter in _letters.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await mailServer.SendAsync(letter, stoppingToken);
            }
#pragma warning disable CA1031 // One failed letter must not stop the ones behind it.
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
#pragma warning restore CA1031
            {
                LogLetterFailed(logger, ex);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Could not send a letter")]
    private static partial void LogLetterFailed(ILogger logger, Exception exception);
}
