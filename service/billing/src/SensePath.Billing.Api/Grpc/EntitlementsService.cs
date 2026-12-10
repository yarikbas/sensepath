using Google.Protobuf.WellKnownTypes;
using Grpc.Core;
using SensePath.Billing.Application;
using SensePath.Contracts.Billing.V1;
using Status = SensePath.Billing.Domain.SubscriptionStatus;

namespace SensePath.Billing.Api.Grpc;

/// <summary>gRPC answer to "may this user configure, train or download packages?" (port 8081, HTTP/2).</summary>
internal sealed class EntitlementsService(BillingService billing) : Entitlements.EntitlementsBase
{
    public override async Task<CheckEntitlementResponse> Check(CheckEntitlementRequest request, ServerCallContext context)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(context);
        if (!Guid.TryParse(request.UserId, out var userId))
        {
            throw new RpcException(new global::Grpc.Core.Status(StatusCode.InvalidArgument, "user_id must be a UUID"));
        }

        var (active, status, until) = await billing.EntitlementAsync(userId, context.CancellationToken);
        var response = new CheckEntitlementResponse
        {
            Active = active,
            Status = status switch
            {
                Status.Trial => SubscriptionStatus.Trial,
                Status.Active => SubscriptionStatus.Active,
                _ => SubscriptionStatus.Expired,
            },
        };
        if (until is { } end)
        {
            response.ActiveUntil = Timestamp.FromDateTimeOffset(end);
        }

        return response;
    }
}
