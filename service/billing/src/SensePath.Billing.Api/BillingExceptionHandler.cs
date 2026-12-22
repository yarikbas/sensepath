using Microsoft.AspNetCore.Diagnostics;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;

namespace SensePath.Billing.Api;

/// <summary>Turns business errors into problem details with a stable <c>code</c> the web app translates.</summary>
internal sealed class BillingExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    private static readonly HashSet<string> Conflicts = new(StringComparer.Ordinal);

    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        var (status, code) = exception switch
        {
            DomainException e => (Conflicts.Contains(e.Code) ? StatusCodes.Status409Conflict : StatusCodes.Status400BadRequest, e.Code),
            NotFoundException => (StatusCodes.Status404NotFound, "NotFound"),
            ForbiddenException => (StatusCodes.Status403Forbidden, "Forbidden"),
            PaymentProviderException => (StatusCodes.Status503ServiceUnavailable, "PaymentProviderUnavailable"),
            _ => (0, string.Empty),
        };
        if (status == 0)
        {
            return false;
        }

        httpContext.Response.StatusCode = status;
        var context = new ProblemDetailsContext
        {
            HttpContext = httpContext,
            Exception = exception,
            ProblemDetails = { Status = status, Title = exception.Message, Extensions = { ["code"] = code } },
        };
        return await problems.TryWriteAsync(context);
    }
}
