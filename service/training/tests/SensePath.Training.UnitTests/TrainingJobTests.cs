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

        job.Progress(1, 2.5, 0.10, Now).ShouldBeTrue();
        job.Progress(2, 1.9, 0.25, Now).ShouldBeTrue();
        job.Progress(2, 1.9, 0.25, Now).ShouldBeFalse();
        job.Progress(1, 9.9, 0.01, Now).ShouldBeFalse();
        job.Progress(0, 9.9, 0.01, Now).ShouldBeFalse();

        job.Epoch.ShouldBe(2);
        job.History.Select(p => (p.Epoch, p.Loss, p.Map50)).ShouldBe([(1, 2.5, 0.10), (2, 1.9, 0.25)]);
        job.ProgressFraction.ShouldBe(0.04);
    }

    [Fact]
    public void Every_finished_epoch_is_a_sign_of_life_but_starting_over_again_and_again_is_not()
    {
        var job = Running();
        job.LastSignAt.ShouldBe(Now.AddMinutes(1));
        job.Progress(1, 2.5, 0.10, Now.AddMinutes(20));
        job.LastSignAt.ShouldBe(Now.AddMinutes(20));

        job.Start("local-gtx1050", Now.AddHours(2)).ShouldBeFalse();
        job.LastSignAt.ShouldBe(Now.AddMinutes(20)); // a job that crashes its worker each time must end some day
        job.Progress(1, 2.5, 0.10, Now.AddHours(3)).ShouldBeFalse();
        job.LastSignAt.ShouldBe(Now.AddHours(3));

        job.Progress(2, 2.5, 0.10, Now.AddHours(1)); // came late
        job.LastSignAt.ShouldBe(Now.AddHours(3));
    }

    [Fact]
    public void A_training_that_started_over_is_shown_from_its_first_epoch()
    {
        var job = Running();
        job.Progress(1, 2.5, 0.10, Now.AddMinutes(2));
        job.Progress(2, 1.9, 0.25, Now.AddMinutes(3));

        job.Progress(1, 2.6, 0.08, Now.AddMinutes(9)).ShouldBeTrue();

        job.Epoch.ShouldBe(1);
        job.History.Select(p => (p.Epoch, p.Loss)).ShouldBe([(1, 2.6)]);
        job.Progress(2, 1.8, 0.2, Now.AddMinutes(10)).ShouldBeTrue();
    }

    [Fact]
    public void A_worker_does_not_change_the_number_of_epochs_and_numbers_that_cannot_be_drawn_are_left_out()
    {
        var job = Running();

        job.Progress(51, 1, 0.1, Now.AddMinutes(2)).ShouldBeFalse();
        job.Progress(1, double.NaN, 0.1, Now.AddMinutes(3)).ShouldBeTrue();
        job.Progress(2, 1, 1.5, Now.AddMinutes(4)).ShouldBeTrue();
        job.Progress(3, 1, 0.1, Now.AddMinutes(5)).ShouldBeTrue();

        (job.Epoch, job.Epochs).ShouldBe((3, 50));
        job.History.Select(p => p.Epoch).ShouldBe([3]);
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
        job.Progress(1, 1, 0.1, Now).ShouldBeFalse();
        job.Succeed(Good, "a", null, 1, Now, "Дім").ShouldBeNull();
        job.Fail("x", Now).ShouldBeFalse();
        job.Status.ShouldBe(JobStatus.Cancelled);
        Should.Throw<DomainException>(() => job.Cancel(Now)).Code.ShouldBe("WrongStatus");
    }

    [Fact]
    public void Metrics_are_fractions()
    {
        Should.Throw<DomainException>(() => new ModelMetrics(1.2, 0, 0, 0).Validate()).Code.ShouldBe("InvalidMetrics");
        Should.Throw<DomainException>(() => new ModelMetrics(0.4, 0.9, 0, 0).Validate()).Code.ShouldBe("InvalidMetrics");
        Should.NotThrow(() => Good.Validate());
    }

    [Fact]
    public void An_admin_publishes_a_model_and_takes_it_down_with_a_reason()
    {
        var model = Measured(objects: 10, found: 8, named: 10);
        Should.Throw<DomainException>(() => model.Publish(Now)).Code.ShouldBe("NotShared");

        model.Release("Олена", Now);
        model.Publish(Now).ShouldBeFalse();
        model.IsPublished.ShouldBeTrue();
        model.PublishedAt.ShouldBe(Now);

        Should.Throw<DomainException>(() => model.TakeDown(" ")).Code.ShouldBe("InvalidReason");
        model.TakeDown(" Плутає купюри ").ShouldBeTrue();
        model.TakeDown("ще раз").ShouldBeFalse();
        (model.IsPublished, model.TakenDownReason).ShouldBe((false, "Плутає купюри"));
        model.Publish(Now);
        (model.IsPublished, model.TakenDownReason).ShouldBe((true, null));
    }

    [Fact]
    public void A_model_that_its_owner_withdrew_is_not_given_back_to_people_by_an_admin()
    {
        var model = Measured(objects: 10, found: 8, named: 10);
        model.Release("Олена", Now);
        model.TakeDown("Плутає купюри");
        model.Withdraw();

        model.Publish(Now).ShouldBeTrue();

        (model.IsPublished, model.IsShared, model.TakenDownReason).ShouldBe((false, false, null));
        model.Release("Олена", Now).ShouldBeTrue();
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

    [Fact]
    public void Model_is_called_what_its_maker_chose_or_after_the_dataset()
    {
        var named = TrainingJob.Queue(Dataset(), 50, Now, modelName: "  Моя \n кухня ", purpose: ModelPurpose.Kitchen).Succeed(Good, "a", null, 1, Now, "Дім")!;
        var unnamed = TrainingJob.Queue(Dataset(), 50, Now, modelName: " ").Succeed(Good, "a", null, 1, Now, "Дім")!;

        (named.Name, named.Purpose).ShouldBe(("Моя кухня", ModelPurpose.Kitchen));
        (unnamed.Name, unnamed.Purpose).ShouldBe(("Дім", ModelPurpose.General));
        Should.Throw<DomainException>(() => TrainingJob.Queue(Dataset(), 50, Now, modelName: new string('я', 61))).Code.ShouldBe("InvalidModelName");
    }

    [Fact]
    public void Dataset_with_a_long_name_can_be_trained_without_naming_the_model()
    {
        var dataset = TrainableDataset.FromReady(Guid.NewGuid(), Owner, new string('я', 100), ["keys"], 40, 95, "b", "k", Now);

        TrainingJob.Queue(dataset, 50, Now).ModelName.Length.ShouldBe(ModelCard.MaxNameLength);

        var smiling = TrainableDataset.FromReady(Guid.NewGuid(), Owner, new string('я', ModelCard.MaxNameLength - 1) + "😀", ["keys"], 40, 95, "b", "k", Now);
        TrainingJob.Queue(smiling, 50, Now).ModelName.ShouldBe(new string('я', ModelCard.MaxNameLength - 1), "half an emoji cannot be stored");
    }

    [Fact]
    public void Precision_and_recall_follow_from_the_counts()
    {
        var evaluation = Evaluation(found: 3, named: 4);

        var model = Running().Succeed(Good, "a", null, 1, Now, "Дім", evaluation)!;

        (model.Metrics.Map50, model.Metrics.Precision, model.Metrics.Recall).ShouldBe((0.81, 0.75, 0.5));
        model.Metrics.F1.ShouldBe(0.6, 1e-9);
        model.Evaluation.ShouldBe(evaluation);
    }

    [Fact]
    public void F1_of_a_model_that_finds_nothing_is_zero() => new ModelMetrics(0, 0, 0, 0).F1.ShouldBe(0);

    /// <summary>The computer that trained the model may belong to anybody.</summary>
    [Fact]
    public void Evaluation_that_cannot_be_true_is_refused()
    {
        var good = Evaluation(found: 3, named: 4);
        ModelEvaluation[] impossible =
        [
            good with { Classes = [good.Classes[0]] },
            good with { Classes = [.. good.Classes.Reverse()] },
            good with { Classes = [good.Classes[0] with { Found = 5 }, good.Classes[1]] },
            good with { Classes = [good.Classes[0] with { Found = -1 }, good.Classes[1]] },
            good with { Classes = [good.Classes[0] with { Ap50 = double.NaN }, good.Classes[1]] },
            good with { Classes = null! },
            good with { Photos = -1 },
            good with { Map75 = 1.1 },
            good with { Curve = [new(0.5, 1, 1), new(0.5, 1, 1)] },
            good with { Curve = [new(0.5, 2, 1)] },
            good with { Curve = [new(0.5, 7, 7)] },
            good with { Confusions = [new("keys", "door", 1)] },
            good with { Confusions = [new("keys", "keys", 1)] },
            good with { Confusions = [new("keys", "uah-500", 0)] },
            good with { Confusions = [new("keys", "uah-500", 1), new("keys", "uah-500", 2)] },
        ];

        Should.NotThrow(() => good.Validate(["keys", "uah-500"]));
        foreach (var evaluation in impossible)
        {
            Should.Throw<DomainException>(() => evaluation.Validate(["keys", "uah-500"])).Code.ShouldBe("InvalidMetrics");
        }
    }

    [Fact]
    public void Model_is_released_only_with_a_signature_and_the_signature_can_be_changed()
    {
        var model = Measured(objects: 10, found: 8, named: 10);

        Should.Throw<DomainException>(() => model.Release(null, Now)).Code.ShouldBe("AuthorRequired");
        (model.IsShared, model.IsPublished).ShouldBe((false, false));
        model.Release(" Олена ", Now).ShouldBeTrue();
        (model.IsShared, model.IsPublished).ShouldBe((true, true));
        model.Release("Олена", Now.AddDays(1)).ShouldBeFalse();
        model.Release("Олена К.", Now.AddDays(1)).ShouldBeTrue();
        (model.Author, model.SharedAt, model.PublishedAt).ShouldBe(("Олена К.", Now, Now));

        model.Withdraw().ShouldBeTrue();
        (model.IsShared, model.IsPublished).ShouldBe((false, false));
        model.Withdraw().ShouldBeFalse();
        model.Release(null, Now.AddDays(2)).ShouldBeTrue();
        (model.Author, model.SharedAt, model.PublishedAt).ShouldBe(("Олена К.", Now.AddDays(2), Now.AddDays(2)));
    }

    [Theory]
    [InlineData(10, 5, 7, true)] // finds half, right in 5 of 7
    [InlineData(100, 70, 100, true)] // exactly 70 % right
    [InlineData(100, 69, 100, false)] // wrong too often
    [InlineData(100, 50, 50, true)] // exactly half found
    [InlineData(100, 49, 49, false)] // misses too much
    [InlineData(10, 0, 0, false)]
    public void Model_is_good_enough_when_it_is_right_and_finds_things(int objects, int found, int named, bool enough)
    {
        var model = Measured(objects, found, named);

        model.IsGoodEnough.ShouldBe(enough);
        if (!enough)
        {
            Should.Throw<DomainException>(() => model.Release("Олена", Now)).Code.ShouldBe("QualityTooLow");
            model.IsPublished.ShouldBeFalse();
        }
    }

    [Fact]
    public void Model_nobody_checked_on_unseen_photos_is_not_released()
    {
        var unmeasured = Running().Succeed(Good, "a", null, 1, Now, "Дім")!;
        var noPhotos = Measured(objects: 10, found: 10, named: 10, photos: 0);

        Should.Throw<DomainException>(() => unmeasured.Release("Олена", Now)).Code.ShouldBe("QualityTooLow");
        Should.Throw<DomainException>(() => noPhotos.Release("Олена", Now)).Code.ShouldBe("QualityTooLow");
    }

    [Theory]
    [InlineData("")]
    [InlineData("olena@example.com")]
    [InlineData("Команда SensePath")]
    [InlineData("a\u0007b")]
    public void Address_or_the_name_of_the_service_is_no_signature(string author) =>
        Should.Throw<DomainException>(() => ModelCard.Author(author)).Code.ShouldBe("InvalidAuthor");

    private static ModelVersion Measured(int objects, int found, int named, int photos = 8) =>
        Running().Succeed(Good, "a", null, 1, Now, "Дім", new(0.5, photos, 0.4, [new("keys", objects, found, named, 0.8), new("uah-500", 0, 0, 0, 0)], [], []))!;

    private static ModelEvaluation Evaluation(int found, int named) => new(
        0.5,
        8,
        0.4,
        [new("keys", 4, found, named, 0.8), new("uah-500", 2, 0, 0, 0)],
        [new(0.3, found, named + 1), new(0.5, found, named)],
        [new("uah-500", "keys", 1)]);
}
