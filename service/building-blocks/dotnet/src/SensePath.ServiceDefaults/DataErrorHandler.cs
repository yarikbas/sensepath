using System.Data.Common;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace SensePath.ServiceDefaults;

/// <summary>
/// Database refusals every service can meet: a value PostgreSQL cannot store is the caller's mistake (400),
/// two people changing the same row or taking the same name at once is a conflict (409). Everything else stays a 500.
/// </summary>
internal sealed class DataErrorHandler(IProblemDetailsService problems) : IExceptionHandler
{
    // https://www.postgresql.org/docs/current/errcodes-appendix.html
    private const string UniqueViolation = "23505";
    private const string SerializationFailure = "40001";
    private const string DeadlockDetected = "40P01";
    private const string TextTooLong = "22001";
    private const string InvalidByteSequence = "22021";
    private const string UntranslatableCharacter = "22P05";

    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        var state = exception is DbUpdateConcurrencyException
            ? SerializationFailure
            : (exception as DbException ?? exception.InnerException as DbException)?.SqlState;
        var (status, code, title) = state switch
        {
            UniqueViolation or SerializationFailure or DeadlockDetected =>
                (StatusCodes.Status409Conflict, "Conflict", "Someone changed this at the same time."),
            TextTooLong or InvalidByteSequence or UntranslatableCharacter =>
                (StatusCodes.Status400BadRequest, "InvalidValue", "A value cannot be stored."),
            _ => (0, string.Empty, string.Empty),
        };
        if (status == 0)
        {
            return false;
        }

        httpContext.Response.StatusCode = status;
        return await problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = httpContext,
            Exception = exception,
            ProblemDetails = { Status = status, Title = title, Extensions = { ["code"] = code } },
        });
    }
}
