using Grpc.Core;
using Microsoft.Extensions.Logging;
using SensePath.Contracts.Billing.V1;
using SensePath.Devices.Application;

namespace SensePath.Devices.Infrastructure.Billing;

/// <summary>
/// billing's <c>EntitlementsService/Check</c> over gRPC. When billing cannot be reached the answer is "yes":
/// a short billing outage must not lock a blind user out of their own settings.
/// </summary>
internal sealed partial class GrpcEntitlements(EntitlementsService.EntitlementsServiceClient client, ILogger<GrpcEntitlements> logger) : IEntitlements
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(3);

    public async Task<bool> IsActiveAsync(Guid userId, CancellationToken cancellationToken)
    {
        try
        {
            var answer = await client.CheckAsync(
                new CheckRequest { UserId = userId.ToString() }, deadline: DateTime.UtcNow.Add(Timeout), cancellationToken: cancellationToken);
            return answer.Active;
        }
        catch (RpcException e) when (e.StatusCode is StatusCode.Unavailable or StatusCode.DeadlineExceeded)
        {
            LogUnavailable(logger, e.StatusCode);
            return true;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "billing is unreachable ({Status}); allowing the action")]
    private static partial void LogUnavailable(ILogger logger, StatusCode status);
}
