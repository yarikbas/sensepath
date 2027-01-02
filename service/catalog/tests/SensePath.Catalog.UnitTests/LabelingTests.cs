using SensePath.Catalog.Domain;

namespace SensePath.Catalog.UnitTests;

public sealed class LabelingTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");
    private static readonly Guid Annotator = Guid.NewGuid();
    private static readonly ObjectClass Keys = ObjectClass.CreatePersonal(Owner, "keys", "Ключі", Now);

    private static Dataset Draft() => Dataset.Create(Owner, "Дім", null, [Keys], Now);

    private static Dataset Sent()
    {
        var dataset = Draft();
        dataset.SendToCheck(publish: false, Now);
        return dataset;
    }

    private static DatasetImage Photo(Dataset dataset, bool cleaned = true)
    {
        var photo = DatasetImage.Start(dataset, "image/jpeg", "a.jpg", Now, Keys.Id);
        photo.MarkUploaded(100, Now);
        if (cleaned)
        {
            photo.MarkProcessed(new ProcessedPhoto("k.clean", "image/jpeg", 90, 640, 480, "k.thumb", 1, 0), Now);
        }

        return photo;
    }

    [Fact]
    public void Only_a_draft_with_classes_can_be_sent()
    {
        Should.Throw<DomainException>(() => Dataset.Create(Owner, "Дім", null, [], Now).SendToCheck(publish: false, Now)).Code.ShouldBe("NoClasses");
        Should.Throw<DomainException>(() => Sent().SendToCheck(publish: false, Now)).Code.ShouldBe("DatasetLocked");
        Sent().Status.ShouldBe(DatasetStatus.Labeling);
    }

    [Fact]
    public void One_annotator_decides()
    {
        var dataset = Sent();

        dataset.Approve(Now.AddHours(1));

        (dataset.Status, dataset.UpdatedAt).ShouldBe((DatasetStatus.Ready, Now.AddHours(1)));
        Should.Throw<DomainException>(() => dataset.Approve(Now)).Code.ShouldBe("WrongStatus");
        Should.Throw<DomainException>(() => Draft().Approve(Now)).Code.ShouldBe("WrongStatus");
    }

    [Fact]
    public void A_returned_dataset_is_a_draft_that_names_the_empty_classes_until_it_is_sent_again()
    {
        var dataset = Sent();

        dataset.Return(["Ключі", "Парасоля"], Now);

        (dataset.Status, dataset.ReviewNote, dataset.IsReturned).ShouldBe((DatasetStatus.Draft, "Ключі, Парасоля", true));
        dataset.SendToCheck(publish: false, Now);
        (dataset.ReviewNote, dataset.IsReturned).ShouldBe((null, false));
    }

    [Fact]
    public void A_long_note_is_not_cut_in_the_middle_of_an_emoji()
    {
        var dataset = Sent();

        dataset.Return([new string('я', Dataset.MaxReviewNoteLength - 2) + "😀😀"], Now);

        dataset.ReviewNote.ShouldBe(new string('я', Dataset.MaxReviewNoteLength - 2) + "…");
    }

    [Fact]
    public void The_owner_can_take_back_what_was_sent()
    {
        var sent = Sent();
        var ready = Sent();
        ready.Approve(Now);

        sent.Reopen(Now);
        ready.Reopen(Now);

        (sent.Status, ready.Status).ShouldBe((DatasetStatus.Draft, DatasetStatus.Draft));
        Should.Throw<DomainException>(() => sent.Reopen(Now)).Code.ShouldBe("WrongStatus");
    }

    [Fact]
    public void A_class_is_replaced_until_the_dataset_is_ready()
    {
        var phone = ObjectClass.CreateLibrary("phone", "Телефон", Now);
        var dataset = Sent();

        var ready = Sent();
        ready.Approve(Now);

        Should.Throw<DomainException>(() => ready.ReplaceClass(Keys.Id, phone, Now)).Code.ShouldBe("WrongStatus");
        Should.Throw<DomainException>(() => dataset.ReplaceClass(phone.Id, Keys, Now)).Code.ShouldBe("ClassNotFound");
        Should.Throw<DomainException>(() => dataset.ReplaceClass(Keys.Id, ObjectClass.CreatePersonal(Guid.NewGuid(), "x", "Чуже", Now), Now)).Code.ShouldBe("ClassNotFound");
        dataset.ReplaceClass(Keys.Id, phone, Now);

        dataset.ClassIds.ShouldBe([phone.Id]);
    }

    [Fact]
    public void A_photo_says_what_it_shows_and_can_be_decided_about_again()
    {
        var dataset = Draft();
        var photo = Photo(dataset);
        (photo.ClassId, photo.Check, photo.IsUsable).ShouldBe((Keys.Id, PhotoCheck.Waiting, true));

        photo.Refuse(PhotoRefusal.Unclear, "зайве", Annotator, Now);
        (photo.Check, photo.Refusal, photo.RefusalNote, photo.IsUsable).ShouldBe((PhotoCheck.Refused, PhotoRefusal.Unclear, null, false));
        photo.Accept(Annotator, Now.AddMinutes(1));
        (photo.Check, photo.Refusal, photo.IsUsable).ShouldBe((PhotoCheck.Accepted, null, true));
        (photo.CheckedById, photo.CheckedAt).ShouldBe((Annotator, Now.AddMinutes(1)));

        Should.Throw<DomainException>(() => DatasetImage.Start(dataset, "image/jpeg", "a.jpg", Now, Guid.NewGuid())).Code.ShouldBe("ClassNotFound");
        Should.Throw<DomainException>(() => Photo(dataset, cleaned: false).Accept(Annotator, Now)).Code.ShouldBe("PhotoNotChecked");
    }

    [Fact]
    public void Another_reason_is_written_in_words()
    {
        var photo = Photo(Draft());

        Should.Throw<DomainException>(() => photo.Refuse(PhotoRefusal.Other, " ", Annotator, Now)).Code.ShouldBe("InvalidNote");
        photo.Refuse(PhotoRefusal.Other, " Це малюнок ", Annotator, Now);

        photo.RefusalNote.ShouldBe("Це малюнок");
    }

    [Fact]
    public void The_first_annotator_decides_and_only_they_can_change_it()
    {
        var photo = Photo(Draft());
        photo.Accept(Annotator, Now);

        Should.Throw<DomainException>(() => photo.Refuse(PhotoRefusal.Unclear, null, Guid.NewGuid(), Now)).Code.ShouldBe("PhotoTaken");
        photo.Check.ShouldBe(PhotoCheck.Accepted);
    }

    [Fact]
    public void Only_an_accepted_photo_is_published_and_a_copy_of_it_tells_nothing_about_people()
    {
        var photo = Photo(Draft());
        Should.Throw<InvalidOperationException>(() => photo.Publish(Now));
        photo.Accept(Annotator, Now);
        photo.Publish(Now);

        var copy = DatasetImage.CopyFromCatalogue(photo, Dataset.Create(Guid.NewGuid(), "Чужий", null, [ObjectClass.CreateLibrary("keys", "Ключі", Now)], Now), Now);

        (copy.SharesFiles, copy.StoredKey, copy.Check).ShouldBe((true, photo.StoredKey, PhotoCheck.Accepted));
        (copy.FileName, copy.CheckedById, copy.PublishedAt).ShouldBe((null, null, null));
        copy.Leftovers(Now).ShouldBeEmpty();
    }

    [Fact]
    public void Two_classes_with_one_label_do_not_fit_in_a_dataset() =>
        Should.Throw<DomainException>(() => Dataset.Create(Owner, "Дім", null, [Keys, ObjectClass.CreateLibrary("keys", "Ключі", Now)], Now)).Code.ShouldBe("SameClassTwice");

    [Fact]
    public void Classes_of_the_catalogue_keep_their_names() =>
        Should.Throw<DomainException>(() => ObjectClass.CreateLibrary("phone", "Телефон", Now).Rename("Мобілка")).Code.ShouldBe("LibraryClass");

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
        // Drawing rounds, so 0.7 + 0.30000001 must not be refused.
        var box = Annotation.Create(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), 0.7, 0, 0.3000001, 1.0000001);

        (box.X + box.Width).ShouldBeLessThanOrEqualTo(1);
        box.Height.ShouldBe(1);
    }
}
