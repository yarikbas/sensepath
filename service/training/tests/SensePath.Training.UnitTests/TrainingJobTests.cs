using SensePath.Training.Domain;

namespace SensePath.Training.UnitTests;

public sealed class TrainingJobTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 14, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");
    private static readonly ModelMetrics Good = new(0.81, 0.55, 0.9, 0.75);

    private static TrainableDataset Dataset() =>
        TrainableDataset.FromReady(Guid.NewGuid(), Owner, "Дім", ["keys", "uah-500"], 40, 95, "catalog-images", "exports/d/manifest.json", Now);

    private static TrainingJob Running()
    {
        var job = TrainingJob.Queue(Dataset(), epochs: 50, Now);
        job.Start("local-gtx1050", Now.AddMinutes(1)).ShouldBeTrue();
        return job;
    }

    [Fact]
    public void Queued_job_copies_what_the_worker_needs_from_the_dataset()
    {
        var dataset = Dataset();

        var job = TrainingJob.Queue(dataset, epochs: 50, Now);

        job.Status.ShouldBe(JobStatus.Queued);
        job.DatasetId.ShouldBe(dataset.DatasetId);
        job.OwnerId.ShouldBe(Owner);
        job.Labels.ShouldBe(["keys", "uah-500"]);
        job.Epochs.ShouldBe(50);
        job.IsActive.ShouldBeTrue();
        job.ArtifactPrefix.ShouldBe($"jobs/{job.Id}/");
    }

    [Fact]
    public void Epochs_are_limited()
    {
        Should.Throw<DomainException>(() => TrainingJob.Queue(Dataset(), epochs: 0, Now)).Code.ShouldBe("InvalidEpochs");
        Should.Throw<DomainException>(() => TrainingJob.Queue(Dataset(), epochs: 301, Now)).Code.ShouldBe("InvalidEpochs");
    }

    [Fact]
    public void Progress_is_recorded_per_epoch_and_late_or_repeated_reports_are_ignored()
    {
        var job = Running();

        job.Progress(1, 50, 2.5, 0.10, Now).ShouldBeTrue();
        job.Progress(2, 50, 1.9, 0.25, Now).ShouldBeTrue();
        job.Progress(2, 50, 1.9, 0.25, Now).ShouldBeFalse();
        job.Progress(1, 50, 9.9, 0.01, Now).ShouldBeFalse();

        job.Epoch.ShouldBe(2);
        job.History.Select(p => (p.Epoch, p.Loss, p.Map50)).ShouldBe([(1, 2.5, 0.10), (2, 1.9, 0.25)]);
        job.ProgressFraction.ShouldBe(0.04);
    }

    [Fact]
    public void Every_finished_epoch_is_a_sign_of_life_but_starting_over_again_and_again_is_not()
    {
        var job = Running();
        job.LastSignAt.ShouldBe(Now.AddMinutes(1));
        job.Progress(1, 50, 2.5, 0.10, Now.AddMinutes(20));
        job.LastSignAt.ShouldBe(Now.AddMinutes(20));

        job.Start("local-gtx1050", Now.AddHours(2)).ShouldBeFalse();
        job.LastSignAt.ShouldBe(Now.AddMinutes(20)); // a job that crashes its worker each time must end some day
        job.Progress(1, 50, 2.5, 0.10, Now.AddHours(3)).ShouldBeFalse();
        job.LastSignAt.ShouldBe(Now.AddHours(3));

        job.Progress(2, 50, 2.5, 0.10, Now.AddHours(1)); // came late
        job.LastSignAt.ShouldBe(Now.AddHours(3));
    }

    [Fact]
    public void Success_creates_the_next_model_version()
    {
        var job = Running();

        var model = job.Succeed(Good, "jobs/x/model.onnx", "jobs/x/model.blob", version: 3, Now.AddHours(1), "Дім");

        model.ShouldNotBeNull();
        job.Status.ShouldBe(JobStatus.Succeeded);
        job.Metrics.ShouldBe(Good);
        job.ModelId.ShouldBe(model.Id);
        job.FinishedAt.ShouldBe(Now.AddHours(1));
        model.Version.ShouldBe(3);
        model.Labels.ShouldBe(["keys", "uah-500"]);
        model.OnnxKey.ShouldBe("jobs/x/model.onnx");
        model.IsPublished.ShouldBeFalse();
        job.IsActive.ShouldBeFalse();
    }

    [Fact]
    public void Failure_keeps_the_reason()
    {
        var job = Running();

        job.Fail("CUDA out of memory", Now).ShouldBeTrue();

        job.Status.ShouldBe(JobStatus.Failed);
        job.Error.ShouldBe("CUDA out of memory");
    }

    [Fact]
    public void Worker_news_about_a_cancelled_job_changes_nothing()
    {
        var job = TrainingJob.Queue(Dataset(), 50, Now);
        job.Cancel(Now);

        job.Start("w", Now).ShouldBeFalse();
        job.Progress(1, 50, 1, 0.1, Now).ShouldBeFalse();
        job.Succeed(Good, "a", null, 1, Now, "Дім").ShouldBeNull();
        job.Fail("x", Now).ShouldBeFalse();
        job.Status.ShouldBe(JobStatus.Cancelled);
        Should.Throw<DomainException>(() => job.Cancel(Now)).Code.ShouldBe("WrongStatus");
    }

    [Fact]
    public void Metrics_are_fractions()
    {
        Should.Throw<DomainException>(() => new ModelMetrics(1.2, 0, 0, 0).Validate()).Code.ShouldBe("InvalidMetrics");
        Should.NotThrow(() => Good.Validate());
    }

    [Fact]
    public void Model_is_published_and_unpublished_by_an_admin_decision()
    {
        var model = Running().Succeed(Good, "a", null, 1, Now, "Дім")!;

        model.Publish(Now).ShouldBeTrue();
        model.Publish(Now).ShouldBeFalse();
        model.IsPublished.ShouldBeTrue();
        model.PublishedAt.ShouldBe(Now);

        model.Unpublish().ShouldBeTrue();
        model.IsPublished.ShouldBeFalse();
    }

    [Fact]
    public void Dataset_approved_again_replaces_the_old_facts()
    {
        var dataset = Dataset();

        dataset.Update("Дім 2", ["keys"], 50, 120, "catalog-images", "exports/d/manifest.json", Now.AddDays(1));

        dataset.Name.ShouldBe("Дім 2");
        dataset.Labels.ShouldBe(["keys"]);
        dataset.ImageCount.ShouldBe(50);
        dataset.ReadyAt.ShouldBe(Now.AddDays(1));
    }
}
