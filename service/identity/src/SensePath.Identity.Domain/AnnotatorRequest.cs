namespace SensePath.Identity.Domain;

/// <summary>A person's wish to check other people's photos. Only an admin gives that role.</summary>
public enum AnnotatorRequest
{
    Waiting,

    /// <summary>An admin said no; the person sees that and may ask again.</summary>
    Declined,
}
