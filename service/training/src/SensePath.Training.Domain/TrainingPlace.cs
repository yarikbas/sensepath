namespace SensePath.Training.Domain;

/// <summary>Where a user's models are trained; chosen in the settings.</summary>
public enum TrainingPlace
{
    /// <summary>The shared machine with a GPU: a PC connected by an admin, or a worker in the cluster.</summary>
    RemoteServer = 0,

    /// <summary>A computer the user connected, e.g. the laptop the site is open on.</summary>
    OwnComputer = 1,
}

/// <summary>A user's choice of where to train. Users without one train on the remote server.</summary>
public sealed class TrainingPreference
{
    private TrainingPreference()
    {
    }

    public Guid UserId { get; private set; }

    public TrainingPlace Place { get; private set; }

    public static TrainingPreference Create(Guid userId, TrainingPlace place) => new() { UserId = userId, Place = place };

    public void Choose(TrainingPlace place) => Place = place;
}
