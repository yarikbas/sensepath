using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http;

namespace SensePath.ServiceDefaults;

/// <summary>
/// A request ASP.NET cannot read (broken JSON, an empty body, an unknown enum value, a body that is too large) is the
/// caller's mistake, so it keeps the status ASP.NET gave it. The exception names our types, so its text is not sent.
/// </summary>
internal sealed class BadRequestHandler(IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        if (exception is not BadHttpRequestException { StatusCode: var status })
        {
            return false;
        }

        httpContext.Response.StatusCode = status;
        return await problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = httpContext,
            ProblemDetails = { Status = status, Title = "The request cannot be read.", Extensions = { ["code"] = "InvalidRequest" } },
        });
    }
}
