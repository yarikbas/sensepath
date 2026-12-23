using System.Text.Json;
using SensePath.Catalog.Application;
using SensePath.Catalog.Domain;

namespace SensePath.Catalog.UnitTests;

/// <summary>Rules of the ready-made dataset, and the files that really come with the release.</summary>
public sealed class StarterTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 22, 10, 0, 0, TimeSpan.Zero);
    private static readonly ObjectClass Cup = ObjectClass.CreateLibrary("cup", "Чашка", Now);

    private static Dataset Starter(bool ready = true)
    {
        var starter = Dataset.CreateStarter(Guid.NewGuid(), "Побутові речі", null, [Cup], Now);
        if (ready)
        {
            starter.MarkStarterReady(Now);
        }

        return starter;
    }

    private static readonly PhotoCredit Credit = new("Open Images V7", "Ann", new("https://example.com/1"), "CC BY 2.0", new("https://example.com/by"));

    [Fact]
    public void Copy_belongs_to_the_person_and_is_ready_at_once()
    {
        var owner = Guid.NewGuid();

        var copy = Dataset.CopyStarter(Starter(), owner, "Мої чашки", [Cup], Now);

        (copy.OwnerId, copy.Status, copy.IsStarter).ShouldBe((owner, DatasetStatus.Ready, false));
        Should.Throw<DomainException>(() => Dataset.CopyStarter(Starter(ready: false), owner, "Рано", [Cup], Now)).Code.ShouldBe("StarterNotReady");
    }

    [Fact]
    public void Files_of_a_copied_photo_stay_when_the_copy_goes()
    {
        var starter = Starter(ready: false);
        var photo = DatasetImage.ForStarter(starter, Guid.NewGuid(), "cup.jpg", 100, Credit, Now);
        photo.MarkProcessed(new ProcessedPhoto($"{photo.ObjectKey}.clean", "image/jpeg", 90, 640, 480, $"{photo.ObjectKey}.thumb", 1, 0), Now);
        starter.MarkStarterReady(Now);

        var copy = DatasetImage.CopyStarter(photo, Dataset.CopyStarter(starter, Guid.NewGuid(), "Чашки", [Cup], Now), Now);

        copy.Id.ShouldNotBe(photo.Id);
        copy.StoredKey.ShouldBe(photo.StoredKey);
        copy.Leftovers(Now).ShouldBeEmpty();
        copy.Credit.ShouldBe(Credit);
    }

    [Fact]
    public void Release_has_enough_credited_photos_of_every_class()
    {
        var folder = Path.Combine(AppContext.BaseDirectory, "starter");
        var content = JsonSerializer.Deserialize<StarterContent>(File.ReadAllBytes(Path.Combine(folder, "starter.json")), JsonSerializerOptions.Web)!;

        foreach (var c in content.Classes)
        {
            content.Photos.Count(p => p.Boxes.Any(b => b.Label == c.Key)).ShouldBeGreaterThanOrEqualTo(30, c.Key);
        }

        var keys = content.Classes.Select(c => c.Key).ToHashSet();
        content.Photos.Select(p => p.Id).ShouldBeUnique();
        foreach (var p in content.Photos)
        {
            File.Exists(Path.Combine(folder, "photos", p.File)).ShouldBeTrue(p.File);
            p.Boxes.ShouldNotBeEmpty(p.File);
            p.Boxes.ShouldAllBe(b => keys.Contains(b.Label) && b.X >= 0 && b.Y >= 0 && b.Width > 0 && b.Height > 0 && b.X + b.Width <= 1.001 && b.Y + b.Height <= 1.001);
            p.Author.ShouldNotBeNullOrWhiteSpace(p.File);
            p.License.ShouldBe("CC BY 2.0", "allows changes and any use");
        }
    }
}
