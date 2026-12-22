using SensePath.Training.Domain;

namespace SensePath.Training.UnitTests;

public sealed class TrainingComputerTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 22, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");

    private static TrainingComputer Laptop() => TrainingComputer.Connect(Owner, " Ноутбук ", TrainingPlace.OwnComputer, "hash", Now);

    private static TrainingJob Waiting()
    {
        var dataset = TrainableDataset.FromReady(Guid.NewGuid(), Owner, "Дім", ["keys"], 40, 95, "catalog-images", "exports/d/manifest.json", Now);
        return TrainingJob.Queue(dataset, epochs: 50, Now, TrainingPlace.OwnComputer, waitsForComputer: true);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  ")]
    [InlineData("012345678901234567890123456789012345678901234567890")]
    public void Computer_needs_a_short_name(string? name) =>
        Should.Throw<DomainException>(() => TrainingComputer.Connect(Owner, name, TrainingPlace.OwnComputer, "hash", Now))
            .Code.ShouldBe("InvalidComputerName");

    [Fact]
    public void Computer_is_online_while_it_keeps_asking_for_work()
    {
        var laptop = Laptop();
        laptop.Name.ShouldBe("Ноутбук");
        laptop.IsOnline(Now).ShouldBeFalse(); // connected on the site, but the program has not started yet

        laptop.Seen(Now).ShouldBeTrue();
        laptop.Seen(Now.AddSeconds(5)).ShouldBeFalse(); // not worth a database write

        laptop.IsOnline(Now.AddSeconds(30)).ShouldBeTrue();
        laptop.IsOnline(Now.AddMinutes(5)).ShouldBeFalse();
    }

    [Fact]
    public void Disconnected_computer_is_never_online()
    {
        var laptop = Laptop();
        laptop.Seen(Now);

        laptop.Disconnect(Now);

        laptop.IsActive.ShouldBeFalse();
        laptop.IsOnline(Now).ShouldBeFalse();
    }

    [Fact]
    public void Taking_a_job_starts_it_and_taking_it_again_after_a_crash_keeps_it_running()
    {
        var laptop = Laptop();
        var job = Waiting();

        job.TakenBy(laptop, Now.AddMinutes(1));
        job.TakenBy(laptop, Now.AddMinutes(9));

        job.Status.ShouldBe(JobStatus.Running);
        job.Worker.ShouldBe("Ноутбук");
        job.ComputerId.ShouldBe(laptop.Id);
        job.StartedAt.ShouldBe(Now.AddMinutes(1));
    }
}
