using SensePath.Catalog.Domain;

namespace SensePath.Catalog.UnitTests;

public sealed class ImageProcessingTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");

    private static DatasetImage Uploaded()
    {
        var image = DatasetImage.Start(Dataset.Create(Owner, "Дім", null, [], Now), "image/jpeg", "keys.jpg", Now);
        image.MarkUploaded(5_000, Now);
        return image;
    }

    private static ProcessedPhoto Result(DatasetImage image, ulong hash = 0xF0F0_F0F0_F0F0_F0F0) =>
        new($"{image.ObjectKey}.clean", "image/jpeg", 4_000, 640, 480, $"{image.ObjectKey}.thumb", hash, 1);

    [Fact]
    public void Processed_photo_points_at_the_clean_copy_and_keeps_its_description()
    {
        var image = Uploaded();

        image.MarkProcessed(Result(image), Now.AddSeconds(3)).ShouldBeTrue();

        image.Status.ShouldBe(ImageStatus.Processed);
        image.StoredKey.ShouldBe($"{image.ObjectKey}.clean");
        image.ThumbnailKey.ShouldBe($"{image.ObjectKey}.thumb");
        image.SizeBytes.ShouldBe(4_000);
        (image.Width, image.Height).ShouldBe((640, 480));
        image.PerceptualHash.ShouldBe(0xF0F0_F0F0_F0F0_F0F0);
        image.FacesBlurred.ShouldBe(1);
        image.ProcessedAt.ShouldBe(Now.AddSeconds(3));
    }

    [Fact]
    public void Before_processing_the_upload_itself_is_stored()
    {
        var image = Uploaded();
        image.StoredKey.ShouldBe(image.ObjectKey);
    }

    [Fact]
    public void A_repeated_or_late_result_changes_nothing()
    {
        var image = Uploaded();
        image.MarkProcessed(Result(image), Now).ShouldBeTrue();

        image.MarkProcessed(Result(image, hash: 1), Now.AddHours(1)).ShouldBeFalse();
        image.MarkRejected(PhotoRejection.Unreadable, Now.AddHours(1)).ShouldBeFalse();

        image.PerceptualHash.ShouldBe(0xF0F0_F0F0_F0F0_F0F0);
        image.Status.ShouldBe(ImageStatus.Processed);
    }

    [Fact]
    public void Rejected_photo_keeps_the_reason_and_has_no_file()
    {
        var image = Uploaded();

        image.MarkRejected(PhotoRejection.TooSmall, Now).ShouldBeTrue();

        image.Status.ShouldBe(ImageStatus.Rejected);
        image.Rejection.ShouldBe(PhotoRejection.TooSmall);
        image.StoredKey.ShouldBeNull();
    }

    [Fact]
    public void All_files_of_a_photo_are_known_for_deletion()
    {
        var image = Uploaded();
        image.AllKeys.ShouldBe([image.ObjectKey, $"{image.ObjectKey}.clean", $"{image.ObjectKey}.thumb"]);
    }

    [Theory]
    [InlineData(0xFFFF_FFFF_FFFF_FFFFUL, 0xFFFF_FFFF_FFFF_FFF0UL, true)]   // 4 bits differ
    [InlineData(0xFFFF_FFFF_FFFF_FFFFUL, 0xFFFF_FFFF_FFFF_FFC0UL, false)]  // 6 bits differ
    public void Photos_whose_hashes_differ_in_at_most_five_bits_look_the_same(ulong a, ulong b, bool same) =>
        DatasetImage.LooksAlike(a, b).ShouldBe(same);

    [Fact]
    public void A_photo_is_marked_as_a_copy_of_the_earliest_look_alike()
    {
        var first = Uploaded();
        first.MarkProcessed(Result(first, hash: 0b1111), Now);
        var second = Uploaded();
        second.MarkProcessed(Result(second, hash: 0b1111), Now.AddMinutes(1));
        var different = Uploaded();
        different.MarkProcessed(Result(different, hash: ~0UL), Now.AddMinutes(2));
        var copy = Uploaded();
        copy.MarkProcessed(Result(copy, hash: 0b1110), Now.AddMinutes(3));

        copy.FindOriginal([different, second, first, copy]);

        copy.DuplicateOfId.ShouldBe(first.Id);
        first.FindOriginal([first, second, copy]);
        first.DuplicateOfId.ShouldBeNull();
    }
}
