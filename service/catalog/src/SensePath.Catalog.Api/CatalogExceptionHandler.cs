using Microsoft.AspNetCore.Diagnostics;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Api;

/// <summary>Turns business errors into problem details with a stable <c>code</c> the web app translates.</summary>
internal sealed class CatalogExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    private static readonly HashSet<string> Conflicts = new(StringComparer.Ordinal) { "ClassKeyTaken", "ClassInUse", "DatasetLocked", "UploadMissing", "WrongStatus", "ConsentRequired", "NoBoxes" };

    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        var (status, code) = exception switch
        {
            DomainException { Code: "NotLabeling" } e => (StatusCodes.Status404NotFound, e.Code),
            DomainException e => (Conflicts.Contains(e.Code) ? StatusCodes.Status409Conflict : StatusCodes.Status400BadRequest, e.Code),
            NotFoundException => (StatusCodes.Status404NotFound, "NotFound"),
            ForbiddenException => (StatusCodes.Status403Forbidden, "Forbidden"),
            LabelingIncompleteException => (StatusCodes.Status409Conflict, "LabelingIncomplete"),
            ClassWithoutPhotosException => (StatusCodes.Status409Conflict, "ClassWithoutPhotos"),
            LabelingUnavailableException => (StatusCodes.Status502BadGateway, "LabelingUnavailable"),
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
        if (exception is LabelingIncompleteException incomplete)
        {
            context.ProblemDetails.Extensions["done"] = incomplete.Done;
            context.ProblemDetails.Extensions["total"] = incomplete.Total;
        }

        if (exception is ClassWithoutPhotosException empty)
        {
            context.ProblemDetails.Extensions["classes"] = empty.Names;
        }

        return await problems.TryWriteAsync(context);
    }
}
