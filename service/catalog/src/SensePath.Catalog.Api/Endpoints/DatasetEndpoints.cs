using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;
using SensePath.ServiceDefaults;

namespace SensePath.Catalog.Api.Endpoints;

/// <summary><paramref name="Kind"/>: "training" (default), "personal" (photos of one own thing) or "wanted" (any thing of a kind, its photos are collected for the person); fixed at creation.</summary>
public sealed record SaveDatasetRequest(string Name, string? Description = null, IReadOnlyCollection<Guid>? ClassIds = null, string? Kind = null);

/// <summary><paramref name="Library"/>: a class of the catalogue, it needs no photos of the owner's.</summary>
public sealed record DatasetClassResponse(Guid Id, string Key, string Name, bool Library);

/// <param name="ReviewNote">After the check these classes (their names) had no usable photo; the owner adds some and sends again.</param>
/// <param name="PublishesPhotos">The owner agreed that checked photos are in the catalogue.</param>
public sealed record DatasetResponse(
    Guid Id,
    string Name,
    string? Description,
    string Status,
    IReadOnlyList<DatasetClassResponse> Classes,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    string? ReviewNote = null,
    string Kind = "training",
    bool PublishesPhotos = false);

/// <summary>
/// <paramref name="Returned"/>: the check left a class without photos. <paramref name="Photos"/>: the owner's
/// cleaned photos, of which an annotator has decided about <paramref name="Checked"/>;
/// <paramref name="Cover"/> is a link to the oldest photo, for a short time.
/// </summary>
public sealed record DatasetSummary(Guid Id, string Name, string Status, int ClassCount, DateTimeOffset UpdatedAt, IReadOnlyList<Guid> ClassIds, string Kind, bool Returned, IReadOnlyList<string> Classes, int Photos, int Checked, Uri? Cover);

public sealed record DatasetPage(IReadOnlyList<DatasetSummary> Items, int Total, int Page, int PageSize);

internal static class DatasetEndpoints
{
    private static readonly Dictionary<string, DatasetSort> Sorts = new(StringComparer.OrdinalIgnoreCase)
    {
        ["name"] = DatasetSort.NameAsc,
        ["-name"] = DatasetSort.NameDesc,
        ["updatedAt"] = DatasetSort.UpdatedAsc,
        ["-updatedAt"] = DatasetSort.UpdatedDesc,
        ["createdAt"] = DatasetSort.CreatedAsc,
        ["-createdAt"] = DatasetSort.CreatedDesc,
    };

    public static void MapDatasetEndpoints(this IEndpointRouteBuilder app)
    {
        var datasets = app.MapGroup("/datasets").RequireAnyRole(SiteRoles.User, SiteRoles.Helper, SiteRoles.Admin).WithTags("Datasets");

        datasets.MapGet("/", async (string? search, string? status, string? kind, string? sort, int? page, int? pageSize, ClaimsPrincipal user, CatalogService catalog, ImageService images, CancellationToken ct) =>
        {
            var errors = new Dictionary<string, string[]>();
            DatasetStatus? statusFilter = null;
            if (status is not null)
            {
                if (Enum.TryParse<DatasetStatus>(status, ignoreCase: true, out var parsed) && Enum.IsDefined(parsed))
                {
                    statusFilter = parsed;
                }
                else
                {
                    errors["status"] = ["InvalidStatus"];
                }
            }

            var order = DatasetSort.UpdatedDesc;
            if (sort is not null && !Sorts.TryGetValue(sort, out order))
            {
                errors["sort"] = ["InvalidSort"];
            }

            var (pageNumber, size) = (page ?? 1, pageSize ?? 20);
            if (pageNumber < 1)
            {
                errors["page"] = ["InvalidPage"];
            }

            if (size is < 1 or > DatasetQuery.MaxPageSize)
            {
                errors["pageSize"] = ["InvalidPageSize"];
            }

            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }

            var result = await catalog.ListDatasetsAsync(user.ToCaller(), new DatasetQuery(search, statusFilter, order, pageNumber, size, string.IsNullOrWhiteSpace(kind) ? null : ParseKind(kind)), ct);
            var (names, progress) = await catalog.OverviewAsync(result.Items, ct);
            var covers = await images.CoversAsync(result.Items, ct);
            var items = result.Items.Select(d => new DatasetSummary(
                d.Id, d.Name, d.Status.ToString(), d.Classes.Count, d.UpdatedAt, d.ClassIds, KindName(d.Kind), d.IsReturned, names[d.Id], progress[d.Id].Total, progress[d.Id].Done, covers.GetValueOrDefault(d.Id))).ToList();
            return Results.Ok(new DatasetPage(items, result.Total, pageNumber, size));
        });

        datasets.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
            await ToResponseAsync(await catalog.GetDatasetAsync(user.ToCaller(), id, ct), catalog, ct));

        datasets.MapPost("/", async (SaveDatasetRequest request, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            var created = await catalog.CreateDatasetAsync(user.ToCaller(), request.Name, request.Description, request.ClassIds ?? [], ct, ParseKind(request.Kind));
            return Results.Created($"/datasets/{created.Id}", await ToResponseAsync(created, catalog, ct));
        });

        datasets.MapPut("/{id:guid}", async (Guid id, SaveDatasetRequest request, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            var updated = await catalog.UpdateDatasetAsync(user.ToCaller(), id, request.Name, request.Description, request.ClassIds ?? [], ct);
            return Results.Ok(await ToResponseAsync(updated, catalog, ct));
        });

        datasets.MapPost("/{id:guid}/personal/ready", async (Guid id, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
            await ToResponseAsync(await catalog.MarkPersonalReadyAsync(user.ToCaller(), id, ct), catalog, ct));

        datasets.MapPost("/{id:guid}/personal/reopen", async (Guid id, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
            await ToResponseAsync(await catalog.ReopenPersonalAsync(user.ToCaller(), id, ct), catalog, ct));

        datasets.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            await catalog.DeleteDatasetAsync(user.ToCaller(), id, ct);
            return Results.NoContent();
        });
    }

    internal static async Task<DatasetResponse> ToResponseAsync(Dataset dataset, CatalogService catalog, CancellationToken ct)
    {
        var chosen = (await catalog.ClassesOfAsync(dataset, ct)).Select(c => new DatasetClassResponse(c.Id, c.Key, c.Name, c.IsLibrary)).ToList();
        return new DatasetResponse(dataset.Id, dataset.Name, dataset.Description, dataset.Status.ToString(), chosen, dataset.CreatedAt, dataset.UpdatedAt, dataset.ReviewNote, KindName(dataset.Kind), dataset.PublishesPhotos);
    }

    private static string KindName(DatasetKind kind) => kind.ToString().ToLowerInvariant();

    private static DatasetKind ParseKind(string? kind) => kind?.Trim().ToLowerInvariant() switch
    {
        null or "" or "training" => DatasetKind.Training,
        "personal" => DatasetKind.Personal,
        "wanted" => DatasetKind.Wanted,
        _ => throw new DomainException("InvalidKind", "Kind must be 'training', 'personal' or 'wanted'."),
    };
}
