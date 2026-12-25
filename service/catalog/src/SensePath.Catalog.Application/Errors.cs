using SensePath.Catalog.Domain;

namespace SensePath.Catalog.Application;

/// <summary>The resource does not exist or the caller may not see it (we never reveal which).</summary>
public sealed class NotFoundException(string message) : Exception(message);

/// <summary>The caller is known but lacks the role for this action.</summary>
public sealed class ForbiddenException(string message) : Exception(message);

/// <summary>Who is calling: the user id and the roles from the access token.</summary>
/// <param name="IsUser">Uses a device, so keeps personal items for it.</param>
/// <param name="IsHelper">Prepares photos for models, so keeps training datasets.</param>
/// <param name="IsAnnotator">Draws boxes on the photos of other people's datasets.</param>
public sealed record Caller(Guid UserId, bool IsAdmin = false, bool IsUser = false, bool IsHelper = false, bool IsAnnotator = false)
{
    public bool Keeps(DatasetKind kind) => kind == DatasetKind.Training ? IsHelper : IsUser;
}

/// <summary>The labeling tool failed or could not be reached; the action can be tried again.</summary>
public sealed class LabelingUnavailableException(string message) : Exception(message);

/// <summary>Some photos are not labelled yet: <paramref name="done"/> of <paramref name="total"/>.</summary>
public sealed class LabelingIncompleteException(int done, int total) : Exception($"{done} of {total} photos are labelled.")
{
    public int Done { get; } = done;

    public int Total { get; } = total;
}

/// <summary>No box shows these classes: the model would list them and never find them.</summary>
/// <param name="names">Their names, for the user.</param>
public sealed class ClassWithoutPhotosException(IReadOnlyList<string> names) : Exception($"No photo shows: {string.Join(", ", names)}.")
{
    public IReadOnlyList<string> Names { get; } = names;
}
