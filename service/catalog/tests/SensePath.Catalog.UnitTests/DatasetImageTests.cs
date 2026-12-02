using SensePath.Catalog.Domain;

namespace SensePath.Catalog.UnitTests;

public sealed class DatasetImageTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 3, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");

    private static Dataset Draft() => Dataset.Create(Owner, "Дім", null, [], Now);

    [Fact]
    public void Upload_starts_with_a_private_key_inside_the_dataset_folder()
    {
        var dataset = Draft();

        var image = DatasetImage.Start(dataset, "image/jpeg", "keys.jpg", Now);

        image.DatasetId.ShouldBe(dataset.Id);
        image.OwnerId.ShouldBe(Owner);
        image.Status.ShouldBe(ImageStatus.AwaitingUpload);
        image.ObjectKey.ShouldBe($"datasets/{dataset.Id}/{image.Id}");
        image.FileName.ShouldBe("keys.jpg");
    }

    [Theory]
    [InlineData("image/jpeg")]
    [InlineData("image/png")]
    [InlineData("image/webp")]
    public void Common_photo_formats_are_accepted(string contentType) =>
        DatasetImage.Start(Draft(), contentType, null, Now).ContentType.ShouldBe(contentType);

    [Theory]
    [InlineData("image/svg+xml")]
    [InlineData("application/pdf")]
    [InlineData("")]
    public void Other_formats_are_rejected(string contentType) =>
        Should.Throw<DomainException>(() => DatasetImage.Start(Draft(), contentType, null, Now)).Code.ShouldBe("UnsupportedImageType");

    [Fact]
    public void Photos_are_added_only_to_a_draft()
    {
        var dataset = Draft();
        dataset.Status = DatasetStatus.Ready;

        Should.Throw<DomainException>(() => DatasetImage.Start(dataset, "image/jpeg", null, Now)).Code.ShouldBe("DatasetLocked");
    }

    [Fact]
    public void Long_file_name_is_shortened_and_path_parts_dropped()
    {
        var image = DatasetImage.Start(Draft(), "image/jpeg", "C:\\photos\\" + new string('a', 300) + ".jpg", Now);

        image.FileName!.Length.ShouldBeLessThanOrEqualTo(DatasetImage.MaxFileNameLength);
        image.FileName.ShouldNotContain("\\");
    }

    [Fact]
    public void Finished_upload_records_size_and_time()
    {
        var image = DatasetImage.Start(Draft(), "image/png", null, Now);

        image.MarkUploaded(1234, Now.AddMinutes(1));

        image.Status.ShouldBe(ImageStatus.Uploaded);
        image.SizeBytes.ShouldBe(1234);
        image.UploadedAt.ShouldBe(Now.AddMinutes(1));
    }

    [Theory]
    [InlineData(0L, "EmptyFile")]
    [InlineData(DatasetImage.MaxSizeBytes + 1, "FileTooLarge")]
    public void Empty_or_too_large_file_is_rejected(long size, string code)
    {
        var image = DatasetImage.Start(Draft(), "image/png", null, Now);

        Should.Throw<DomainException>(() => image.MarkUploaded(size, Now)).Code.ShouldBe(code);
        image.Status.ShouldBe(ImageStatus.AwaitingUpload);
    }
}
