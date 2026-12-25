using System.Security.Claims;
using SensePath.ServiceDefaults;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Api.Endpoints;

public sealed record DatasetResponse(Guid Id, string Name, IReadOnlyList<string> Labels, int ImageCount, int AnnotationCount, DateTimeOffset ReadyAt, bool Starter);

public sealed record StartJobRequest(Guid DatasetId, int? Epochs = null, string? Name = null, string? Purpose = null);

/// <param name="Purpose"><c>General</c>, <c>Kitchen</c>, <c>Home</c>, <c>Yard</c> or <c>Shop</c>.</param>
public sealed record RenameModelRequest(string? Name = null, string? Purpose = null);

/// <param name="Author">The name everyone will see; without it the one the model was signed with before stays.</param>
public sealed record ShareModelRequest(string? Author = null);

public sealed record MetricsResponse(double Map50, double Map50To95, double Precision, double Recall, double F1);

public sealed record EpochResponse(int Epoch, double Loss, double Map50);

public sealed record JobResponse(
    Guid Id,
    Guid DatasetId,
    string DatasetName,
    string ModelName,
    string Purpose,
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
    string Name,
    string Purpose,
    string? Author,
    IReadOnlyList<string> Labels,
    MetricsResponse Metrics,
    bool HasBlob,
    bool Published,
    DateTimeOffset CreatedAt,
    DateTimeOffset? PublishedAt,
    bool Mine,
    DateTimeOffset? SharedAt,
    bool Starter);

/// <summary>A model with everything measured on it; the list of models leaves that out.</summary>
/// <param name="Evaluation"><c>null</c> for models trained before the counts were kept.</param>
public sealed record ModelDetailsResponse(ModelResponse Model, ModelEvaluation? Evaluation);

/// <summary>How many models an admin has not published yet; only the newest one of each dataset counts.</summary>
public sealed record WaitingModelsResponse(int Count);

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
            var job = await training.RequestAsync(user.ToCaller(), request.DatasetId, request.Epochs, request.Name, ParsePurpose(request.Purpose), ct);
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

        api.MapGet("/models/waiting", async (ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            new WaitingModelsResponse(await training.WaitingModelsAsync(user.ToCaller(), ct)));

        api.MapGet("/models/{id:guid}", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
        {
            var model = await training.ModelAsync(user.ToCaller(), id, ct);
            return new ModelDetailsResponse(ToResponse(model, user), model.Evaluation);
        });

        api.MapPut("/models/{id:guid}", async (Guid id, RenameModelRequest request, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.RenameAsync(user.ToCaller(), id, request.Name, ParsePurpose(request.Purpose), ct), user));

        api.MapPost("/models/{id:guid}/publish", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.PublishAsync(user.ToCaller(), id, ct), user));

        api.MapPost("/models/{id:guid}/unpublish", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.UnpublishAsync(user.ToCaller(), id, ct), user));

        api.MapPost("/models/{id:guid}/share", async (Guid id, ShareModelRequest? request, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.ShareAsync(user.ToCaller(), id, request?.Author, ct), user));

        api.MapPost("/models/{id:guid}/unshare", async (Guid id, ClaimsPrincipal user, TrainingService training, CancellationToken ct) =>
            ToResponse(await training.UnshareAsync(user.ToCaller(), id, ct), user));
    }

    private static MetricsResponse ToResponse(ModelMetrics m) => new(m.Map50, m.Map50To95, m.Precision, m.Recall, m.F1);

    private static ModelPurpose ParsePurpose(string? purpose) =>
        purpose is null ? ModelPurpose.General
        : Enum.GetNames<ModelPurpose>().Contains(purpose, StringComparer.Ordinal) ? Enum.Parse<ModelPurpose>(purpose)
        : throw new DomainException("UnknownPurpose", $"Purpose must be one of: {string.Join(", ", Enum.GetNames<ModelPurpose>())}.");

    /// <summary>
    /// The machine's own error text is for the person who runs the machine: an admin, or the owner when the job ran on
    /// their computer. Everyone else sees only that the training failed.
    /// </summary>
    private static JobResponse ToResponse(TrainingJob j, ClaimsPrincipal user) => new(
        j.Id,
        j.DatasetId,
        j.DatasetName,
        j.ModelName,
        j.Purpose.ToString(),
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
        m.Name,
        m.Purpose.ToString(),
        m.IsShared || m.OwnerId == user.ToCaller().UserId ? m.Author : null,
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
