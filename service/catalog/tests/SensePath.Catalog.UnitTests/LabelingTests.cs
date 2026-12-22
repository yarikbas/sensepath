using SensePath.Catalog.Domain;

namespace SensePath.Catalog.UnitTests;

public sealed class LabelingTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");

    private static Dataset Draft(bool withClass = true) =>
        Dataset.Create(Owner, "Дім", null, withClass ? [ObjectClass.CreatePersonal(Owner, "keys", "Ключі", Now)] : [], Now);

    private static Dataset InReview()
    {
        var dataset = Draft();
        dataset.StartLabeling("7", Now);
        dataset.SubmitForReview(Now);
        return dataset;
    }

    [Fact]
    public void Labeling_starts_from_a_draft_with_classes_and_remembers_the_project()
    {
        var dataset = Draft();

        dataset.StartLabeling("7", Now.AddHours(1));

        dataset.Status.ShouldBe(DatasetStatus.Labeling);
        dataset.LabelingProjectId.ShouldBe("7");
        dataset.UpdatedAt.ShouldBe(Now.AddHours(1));
    }

    [Fact]
    public void Labeling_needs_classes_and_a_draft()
    {
        Should.Throw<DomainException>(() => Draft(withClass: false).EnsureCanStartLabeling(photos: 1, processing: 0)).Code.ShouldBe("NoClasses");
        Should.Throw<DomainException>(() => Draft().EnsureCanStartLabeling(photos: 0, processing: 0)).Code.ShouldBe("NoPhotos");
        Should.Throw<DomainException>(() => Draft().EnsureCanStartLabeling(photos: 3, processing: 1)).Code.ShouldBe("PhotosProcessing");
        Should.Throw<DomainException>(() => InReview().EnsureCanStartLabeling(photos: 1, processing: 0)).Code.ShouldBe("DatasetLocked");
        Should.NotThrow(() => Draft().EnsureCanStartLabeling(photos: 1, processing: 0));
    }

    [Fact]
    public void Review_follows_labeling_and_ends_ready()
    {
        var dataset = InReview();
        dataset.Status.ShouldBe(DatasetStatus.InReview);

        dataset.Approve(Now);

        dataset.Status.ShouldBe(DatasetStatus.Ready);
        Should.Throw<DomainException>(() => dataset.Approve(Now)).Code.ShouldBe("WrongStatus");
        Should.Throw<DomainException>(() => Draft().SubmitForReview(Now)).Code.ShouldBe("WrongStatus");
    }

    [Fact]
    public void Rejection_returns_the_dataset_to_labeling_with_a_note()
    {
        var dataset = InReview();

        Should.Throw<DomainException>(() => dataset.Reject("  ", Now)).Code.ShouldBe("InvalidNote");
        dataset.Reject(" Рамки надто широкі ", Now);

        dataset.Status.ShouldBe(DatasetStatus.Labeling);
        dataset.ReviewNote.ShouldBe("Рамки надто широкі");
        dataset.IsReturned.ShouldBeTrue();
        dataset.SubmitForReview(Now);
        dataset.IsReturned.ShouldBeFalse();
        dataset.Approve(Now);
        dataset.ReviewNote.ShouldBeNull();
    }

    [Fact]
    public void Box_is_kept_inside_the_photo_in_fractions()
    {
        var image = Guid.NewGuid();
        var cls = Guid.NewGuid();

        var box = Annotation.Create(Guid.NewGuid(), image, cls, 0.1, 0.2, 0.3, 0.4);

        box.ImageId.ShouldBe(image);
        box.ClassId.ShouldBe(cls);
        (box.X, box.Y, box.Width, box.Height).ShouldBe((0.1, 0.2, 0.3, 0.4));
        Should.Throw<DomainException>(() => Annotation.Create(Guid.NewGuid(), image, cls, -0.1, 0, 0.5, 0.5)).Code.ShouldBe("InvalidBox");
        Should.Throw<DomainException>(() => Annotation.Create(Guid.NewGuid(), image, cls, 0.8, 0, 0.5, 0.5)).Code.ShouldBe("InvalidBox");
        Should.Throw<DomainException>(() => Annotation.Create(Guid.NewGuid(), image, cls, 0, 0, 0, 0.5)).Code.ShouldBe("InvalidBox");
    }

    [Fact]
    public void Box_slightly_over_the_edge_is_clipped()
    {
        // Labeling tools round to a few decimals, so 0.7 + 0.30000001 must not be refused.
        var box = Annotation.Create(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), 0.7, 0, 0.3000001, 1.0000001);

        (box.X + box.Width).ShouldBeLessThanOrEqualTo(1);
        box.Height.ShouldBe(1);
    }
}
