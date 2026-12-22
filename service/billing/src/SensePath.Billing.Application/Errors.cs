namespace SensePath.Billing.Application;

/// <summary>The resource does not exist or the caller may not see it (we never reveal which).</summary>
public sealed class NotFoundException(string message) : Exception(message);

/// <summary>The caller is known but lacks the role for this action.</summary>
public sealed class ForbiddenException(string message) : Exception(message);

/// <summary>The payment provider does not answer or refuses the request. Nothing was charged.</summary>
public sealed class PaymentProviderException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>Who is calling: the user id from the access token and whether they are an admin.</summary>
public sealed record Caller(Guid UserId, bool IsAdmin);
