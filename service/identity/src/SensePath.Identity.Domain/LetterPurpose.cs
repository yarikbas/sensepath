namespace SensePath.Identity.Domain;

/// <summary>What the words of a letter are good for. They work for nothing else.</summary>
public enum LetterPurpose
{
    /// <summary>To sign in after the right password, or to finish a registration.</summary>
    SignIn,

    /// <summary>To replace a forgotten password.</summary>
    Password,

    /// <summary>To delete the account.</summary>
    Deletion,
}
