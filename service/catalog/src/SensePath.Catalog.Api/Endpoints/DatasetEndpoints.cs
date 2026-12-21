using System.Security.Claims;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Api.Endpoints;

public sealed record SaveDatasetRequest(string Name, string? Description, IReadOnlyCollection<Guid>? ClassIds);

public sealed record DatasetClassResponse(Guid Id, string Key, string Name);

public sealed record DatasetResponse(
    Guid Id,
    string Name,
    string? Description,
    string Status,
    IReadOnlyList<DatasetClassResponse> Classes,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    string? ReviewNote = null);

public sealed record DatasetSummary(Guid Id, string Name, string Status, int ClassCount, DateTimeOffset UpdatedAt);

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
        var datasets = app.MapGroup("/datasets").RequireAuthorization().WithTags("Datasets");

        datasets.MapGet("/", async (string? search, string? status, string? sort, int? page, int? pageSize, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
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

            var result = await catalog.ListDatasetsAsync(user.ToCaller(), new DatasetQuery(search, statusFilter, order, pageNumber, size), ct);
            var items = result.Items.Select(d => new DatasetSummary(d.Id, d.Name, d.Status.ToString(), d.Classes.Count, d.UpdatedAt)).ToList();
            return Results.Ok(new DatasetPage(items, result.Total, pageNumber, size));
        });

        datasets.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
            await ToResponseAsync(await catalog.GetDatasetAsync(user.ToCaller(), id, ct), catalog, ct));

        datasets.MapPost("/", async (SaveDatasetRequest request, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            var created = await catalog.CreateDatasetAsync(user.ToCaller(), request.Name, request.Description, request.ClassIds ?? [], ct);
            return Results.Created($"/datasets/{created.Id}", await ToResponseAsync(created, catalog, ct));
        });

        datasets.MapPut("/{id:guid}", async (Guid id, SaveDatasetRequest request, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            var updated = await catalog.UpdateDatasetAsync(user.ToCaller(), id, request.Name, request.Description, request.ClassIds ?? [], ct);
            return Results.Ok(await ToResponseAsync(updated, catalog, ct));
        });

        datasets.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal user, CatalogService catalog, CancellationToken ct) =>
        {
            await catalog.DeleteDatasetAsync(user.ToCaller(), id, ct);
            return Results.NoContent();
        });
    }

    internal static async Task<DatasetResponse> ToResponseAsync(Dataset dataset, CatalogService catalog, CancellationToken ct)
    {
        var chosen = (await catalog.ClassesOfAsync(dataset, ct)).Select(c => new DatasetClassResponse(c.Id, c.Key, c.Name)).ToList();
        return new DatasetResponse(dataset.Id, dataset.Name, dataset.Description, dataset.Status.ToString(), chosen, dataset.CreatedAt, dataset.UpdatedAt, dataset.ReviewNote);
    }
}
