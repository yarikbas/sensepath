using System.Security.Claims;
using SensePath.ServiceDefaults;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Api.Endpoints;

public sealed record DatasetResponse(Guid Id, string Name, IReadOnlyList<string> Labels, int ImageCount, int AnnotationCount, DateTimeOffset ReadyAt, bool Starter);

public sealed record StartJobRequest(Guid DatasetId, int? Epochs = null);

public sealed record MetricsResponse(double Map50, double Map50To95, double Precision, double Recall);

public sealed record EpochResponse(int Epoch, double Loss, double Map50);

public sealed record JobResponse(
    Guid Id,
    Guid DatasetId,
    string DatasetName,
    string Status,
    int Epoch,
    int Epochs,
    double Progress,
    string Place,
    string? Worker,
    string? Error,
    MetricsResponse? Metrics,
    Guid? ModelId,
    IReadOnlyList<EpochResponse> History,
    DateTimeOffset CreatedAt,
    DateTimeOffset? StartedAt,
    DateTimeOffset? FinishedAt);

public sealed record ModelResponse(
    Guid Id,
    Guid DatasetId,
    string DatasetName,
    int Version,
    IReadOnlyList<string> Labels,
    MetricsResponse Metrics,
    bool HasBlob,
    bool Published,
    DateTimeOffset CreatedAt,
    DateTimeOffset? PublishedAt,
    bool Mine,
    DateTimeOffset? SharedAt,
    bool Starter);

internal static class TrainingEndpoints
{
    public static void MapTrainingEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/").RequireAnyRole(SiteRoles.Helper, SiteRoles.Admin).WithTags("Training");

        api.MapGet("/datasets", async (ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            (await training.DatasetsAsync(user.ToCaller(), ct))
                .Select(d => new DatasetResponse(d.DatasetId, d.Name, d.Labels, d.ImageCount, d.AnnotationCount, d.ReadyAt, d.IsStarter))
                .ToList());

        api.MapPost("/jobs", async (StartJobRequest request, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
        {
            var job = await training.RequestAsync(user.ToCaller(), request.DatasetId, request.Epochs, ct);
            return Results.Created($"/jobs/{job.Id}", ToResponse(job, user));
        });

        api.MapGet("/jobs", async (ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            (await training.JobsAsync(user.ToCaller(), ct)).Select(j => ToResponse(j, user)).ToList());

        api.MapGet("/jobs/{id:guid}", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.JobAsync(user.ToCaller(), id, ct), user));

        api.MapPost("/jobs/{id:guid}/cancel", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.CancelAsync(user.ToCaller(), id, ct), user));

        api.MapGet("/models", async (ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            (await training.ModelsAsync(user.ToCaller(), ct)).Select(m => ToResponse(m, user)).ToList());

        api.MapPost("/models/{id:guid}/publish", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.PublishAsync(user.ToCaller(), id, ct), user));

        api.MapPost("/models/{id:guid}/unpublish", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.UnpublishAsync(user.ToCaller(), id, ct), user));

        api.MapPost("/models/{id:guid}/share", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.ShareAsync(user.ToCaller(), id, true, ct), user));

        api.MapPost("/models/{id:guid}/unshare", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.ShareAsync(user.ToCaller(), id, false, ct), user));
    }

    private static MetricsResponse ToResponse(ModelMetrics m) => new(m.Map50, m.Map50To95, m.Precision, m.Recall);

    /// <summary>
    /// The machine's own error text is for the person who runs the machine: an admin, or the owner when the job ran on
    /// their computer. Everyone else sees only that the training failed.
    /// </summary>
    private static JobResponse ToResponse(TrainingJob j, ClaimsPrincipal user) => new(
        j.Id,
        j.DatasetId,
        j.DatasetName,
        j.Status.ToString(),
        j.Epoch,
        j.Epochs,
        j.ProgressFraction,
        j.Place.ToString(),
        j.Worker,
        j.Place == TrainingPlace.OwnComputer || user.IsInRole("admin") || FailureCodes.Contains(j.Error) ? j.Error : null,
        j.Metrics is null ? null : ToResponse(j.Metrics),
        j.ModelId,
        [.. j.History.Select(p => new EpochResponse(p.Epoch, p.Loss, p.Map50))],
        j.CreatedAt,
        j.StartedAt,
        j.FinishedAt);

    private static ModelResponse ToResponse(ModelVersion m, ClaimsPrincipal user) => new(
        m.Id,
        m.DatasetId,
        m.DatasetName,
        m.Version,
        m.Labels,
        ToResponse(m.Metrics),
        m.BlobKey is not null,
        m.IsPublished,
        m.CreatedAt,
        m.PublishedAt,
        m.OwnerId == user.ToCaller().UserId,
        m.SharedAt,
        m.IsStarter);
}
