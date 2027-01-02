namespace SensePath.Support.Application;

/// <summary>The resource does not exist or the caller may not see it (we never reveal which).</summary>
public sealed class NotFoundException(string message) : Exception(message);

/// <summary>The caller is known but lacks the role for this action.</summary>
public sealed class ForbiddenException(string message) : Exception(message);

/// <summary>Who is calling: the user id and name from the access token.</summary>
/// <param name="IsSupport">Answers tickets.</param>
/// <param name="IsAdmin">Reads and answers only the tickets that support asked an admin about.</param>
public sealed record Caller(Guid UserId, string Name, bool IsSupport, bool IsAdmin)
{
    public bool IsStaff => IsSupport || IsAdmin;
}
