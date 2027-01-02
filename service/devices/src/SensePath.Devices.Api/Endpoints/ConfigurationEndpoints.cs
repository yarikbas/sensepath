using System.Security.Claims;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;

namespace SensePath.Devices.Api.Endpoints;

/// <param name="Things">Class keys of the catalogue.</param>
/// <param name="Items">Own things of the person.</param>
/// <param name="ChangedFrom"><c>updatedAt</c> of the version that was changed. If there is a newer one, the answer is a 409 <c>ConfigurationChanged</c>.</param>
public sealed record SaveConfiguration(string Name, Guid ModelId, IReadOnlyList<string> Things, IReadOnlyList<ConfigurationItem> Items, DateTimeOffset? ChangedFrom = null);

/// <param name="Things">Class keys that the model did not know.</param>
/// <param name="FinishedAt"><c>null</c> while the model is learning.</param>
/// <param name="Demo">The service only pretends to teach the model.</param>
public sealed record TrainingResponse(IReadOnlyList<string> Things, DateTimeOffset ExpectedAt, DateTimeOffset? FinishedAt, bool Demo);

/// <param name="ModelName"><c>null</c> when the ready model is no longer there; then the configuration needs another one.</param>
/// <param name="Unknown">Class keys of the things that the device cannot look for yet, because the ready model does not know them.</param>
/// <param name="Revision">Packages say which one is inside.</param>
public sealed record ConfigurationResponse(
    Guid Id,
    string Name,
    Guid ModelId,
    string? ModelName,
    IReadOnlyList<string> Things,
    IReadOnlyList<ConfigurationItem> Items,
    IReadOnlyList<string> Unknown,
    int Revision,
    DateTimeOffset UpdatedAt,
    TrainingResponse? Training);

internal static class ConfigurationEndpoints
{
    public static void MapConfigurations(this RouteGroupBuilder api)
    {
        var configurations = api.MapGroup("/configurations");

        configurations.MapGet("/", async (ClaimsPrincipal user, ConfigurationsService service, IModelTrainer trainer, CancellationToken ct) =>
            (await service.ListAsync(user.ToCaller(), ct)).Select(c => ToResponse(c, trainer)).ToList());

        configurations.MapPost("/", async (SaveConfiguration request, ClaimsPrincipal user, ConfigurationsService service, IModelTrainer trainer, CancellationToken ct) =>
        {
            var created = await service.CreateAsync(user.ToCaller(), ToDraft(request), ct);
            return Results.Created((string?)null, ToResponse(created, trainer));
        });

        configurations.MapPut("/{id:guid}", async (Guid id, SaveConfiguration request, ClaimsPrincipal user, ConfigurationsService service, IModelTrainer trainer, CancellationToken ct) =>
            ToResponse(await service.ChangeAsync(user.ToCaller(), id, ToDraft(request), ct), trainer));

        configurations.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal user, ConfigurationsService service, CancellationToken ct) =>
        {
            await service.DeleteAsync(user.ToCaller(), id, ct);
            return Results.NoContent();
        });
    }

    private static ConfigurationDraft ToDraft(SaveConfiguration r) => new(r.Name, r.ModelId, r.Things, r.Items, r.ChangedFrom);

    private static ConfigurationResponse ToResponse(ConfigurationWithModel found, IModelTrainer trainer)
    {
        var (c, model) = found;
        var training = c.Training is { } t ? new TrainingResponse(t.Things, t.ExpectedAt, t.FinishedAt, trainer.IsDemo) : null;
        return new(c.Id, c.Name, c.ModelId, model?.DisplayName, c.Things, c.Items, model is null ? [] : c.UnknownTo(model), c.Revision, c.UpdatedAt, training);
    }
}
