using System.Security.Claims;
using SensePath.ServiceDefaults;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Api.Endpoints;

/// <param name="Place"><c>RemoteServer</c> or <c>OwnComputer</c>.</param>
public sealed record PreferencesRequest(string? Place = null);

public sealed record PreferencesResponse(string Place);

public sealed record ConnectComputerRequest(string? Name = null, string? Place = null);

/// <param name="Key">Shown only this once; the program on the computer signs in with it.</param>
public sealed record ConnectedComputerResponse(Guid Id, string Name, string Place, string Key);

public sealed record ComputerResponse(Guid Id, string Name, string Place, bool Online, DateTimeOffset ConnectedAt, DateTimeOffset? LastSeenAt);

public sealed record ComputerJobResponse(Guid Id, Guid DatasetId, IReadOnlyList<string> Labels, int Epochs);

public sealed record ComputerJobStateResponse(bool Active);

public sealed record ProgressRequest(int Epoch, int Epochs, double Loss, double Map50);

public sealed record SucceededRequest(MetricsRequest? Metrics = null, ModelEvaluation? Evaluation = null);

public sealed record MetricsRequest(double Map50, double Map50To95, double Precision, double Recall);

public sealed record FailedRequest(string? Reason = null);

internal static class ComputerEndpoints
{
    public static void MapComputerEndpoints(this IEndpointRouteBuilder app)
    {
        // Where models are trained is a matter of the site: everyone else only sees that a training goes on.
        MapPeople(app.MapGroup("/").RequireAnyRole(SiteRoles.Admin).WithTags("Computers"));

        // The program on the computer has a key, not a user account, so it has its own check instead of the JWT.
        MapProgram(app.MapGroup("/computer").AllowAnonymous().AddEndpointFilter<ComputerAuthFilter>().WithTags("Computer program"));
    }

    private static void MapPeople(RouteGroupBuilder api)
    {
        api.MapGet("/preferences", async (ClaimsPrincipal user, ComputersService computers, CancellationToken ct) =>
            new PreferencesResponse((await computers.PlaceAsync(user.ToCaller(), ct)).ToString()));

        api.MapPut("/preferences", async (PreferencesRequest request, ClaimsPrincipal user, ComputersService computers, CancellationToken ct) =>
        {
            var place = ParsePlace(request.Place);
            await computers.ChooseAsync(user.ToCaller(), place, ct);
            return new PreferencesResponse(place.ToString());
        });

        api.MapGet("/computers", async (ClaimsPrincipal user, ComputersService computers, TimeProvider clock, CancellationToken ct) =>
            (await computers.ComputersAsync(user.ToCaller(), ct))
                .Select(c => new ComputerResponse(c.Id, c.Name, c.Place.ToString(), c.IsOnline(clock.GetUtcNow()), c.ConnectedAt, c.LastSeenAt)).ToList());

        api.MapPost("/computers", async (ConnectComputerRequest request, ClaimsPrincipal user, ComputersService computers, CancellationToken ct) =>
        {
            var (computer, key) = await computers.ConnectAsync(user.ToCaller(), request.Name, ParsePlace(request.Place), ct);
            return Results.Created((string?)null, new ConnectedComputerResponse(computer.Id, computer.Name, computer.Place.ToString(), key));
        });

        api.MapDelete("/computers/{id:guid}", async (Guid id, ClaimsPrincipal user, ComputersService computers, CancellationToken ct) =>
        {
            await computers.DisconnectAsync(user.ToCaller(), id, ct);
            return Results.NoContent();
        });
    }

    private static void MapProgram(RouteGroupBuilder api)
    {
        api.MapPost("/jobs/next", async (HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
            await jobs.NextAsync(http.Computer(), ct) is { } job
                ? Results.Ok(new ComputerJobResponse(job.Id, job.DatasetId, job.Labels, job.Epochs))
                : Results.NoContent());

        // Asked every few seconds during a training: shows the computer is on and tells it about a cancel.
        api.MapGet("/jobs/{id:guid}", async (Guid id, HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
            new ComputerJobStateResponse((await jobs.JobAsync(http.Computer(), id, ct)).IsActive));

        api.MapGet("/jobs/{id:guid}/manifest", async (Guid id, HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
            Results.Stream(await jobs.ManifestAsync(http.Computer(), id, ct), "application/json"));

        api.MapGet("/jobs/{id:guid}/photo", async (Guid id, string? key, HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
            Results.Stream(await jobs.PhotoAsync(http.Computer(), id, key, ct), "application/octet-stream"));

        api.MapPut("/jobs/{id:guid}/files/{file}", async (Guid id, string file, HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
        {
            await jobs.UploadAsync(http.Computer(), id, file, http.Request.Body, ct);
            return Results.NoContent();
        });

        api.MapPost("/jobs/{id:guid}/progress", async (Guid id, ProgressRequest p, HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
        {
            await jobs.ProgressAsync(http.Computer(), id, p.Epoch, p.Epochs, p.Loss, p.Map50, ct);
            return Results.NoContent();
        });

        api.MapPost("/jobs/{id:guid}/succeeded", async (Guid id, SucceededRequest request, HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
        {
            var m = request.Metrics ?? throw new DomainException("InvalidMetrics", "Metrics are required.");
            await jobs.SucceededAsync(http.Computer(), id, new ModelMetrics(m.Map50, m.Map50To95, m.Precision, m.Recall), request.Evaluation, ct);
            return Results.NoContent();
        });

        api.MapPost("/jobs/{id:guid}/failed", async (Guid id, FailedRequest request, HttpContext http, ComputerJobs jobs, CancellationToken ct) =>
        {
            await jobs.FailedAsync(http.Computer(), id, request.Reason, ct);
            return Results.NoContent();
        });
    }

    private static TrainingPlace ParsePlace(string? place) => place switch
    {
        nameof(TrainingPlace.RemoteServer) => TrainingPlace.RemoteServer,
        nameof(TrainingPlace.OwnComputer) => TrainingPlace.OwnComputer,
        _ => throw new DomainException("UnknownPlace", "Place must be RemoteServer or OwnComputer."),
    };
}

/// <summary>Computers sign in with <c>Authorization: Computer &lt;key&gt;</c>; a disconnected one is refused at once.</summary>
internal sealed class ComputerAuthFilter(ComputerJobs jobs) : IEndpointFilter
{
    private const string Scheme = "Computer ";

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        var header = http.Request.Headers.Authorization.ToString();
        var key = header.StartsWith(Scheme, StringComparison.Ordinal) ? header[Scheme.Length..].Trim() : string.Empty;
        if (await jobs.AuthenticateAsync(key, http.RequestAborted) is not { } computer)
        {
            return Results.Unauthorized();
        }

        // A blocked account is kept out, but its key is still valid: 403 (not 401) tells the connected
        // computer the block is temporary, so it waits and retries instead of giving up and asking to reconnect.
        if (await jobs.IsOwnerBlockedAsync(computer.OwnerId, http.RequestAborted))
        {
            return Results.StatusCode(StatusCodes.Status403Forbidden);
        }

        http.Items[typeof(TrainingComputer)] = computer;
        return await next(context);
    }
}

internal static class ComputerContextExtensions
{
    public static TrainingComputer Computer(this HttpContext context) => (TrainingComputer)context.Items[typeof(TrainingComputer)]!;
}
