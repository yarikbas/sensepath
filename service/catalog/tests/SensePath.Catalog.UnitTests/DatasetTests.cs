using SensePath.Catalog.Domain;

namespace SensePath.Catalog.UnitTests;

public sealed class DatasetTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 2, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");

    private static ObjectClass Keys() => ObjectClass.CreatePersonal(Owner, "keys", "Ключі", Now);

    private static ObjectClass Banknote() => ObjectClass.CreateLibrary("uah-500", "500 гривень", Now);

    [Fact]
    public void New_dataset_is_a_draft_owned_by_its_creator()
    {
        var keys = Keys();

        var dataset = Dataset.Create(Owner, " Дім ", "Речі вдома", [keys], Now);

        dataset.OwnerId.ShouldBe(Owner);
        dataset.Name.ShouldBe("Дім");
        dataset.Status.ShouldBe(DatasetStatus.Draft);
        dataset.ClassIds.ShouldBe([keys.Id]);
        dataset.CreatedAt.ShouldBe(Now);
        dataset.UpdatedAt.ShouldBe(Now);
    }

    [Fact]
    public void Name_is_required_and_limited()
    {
        Should.Throw<DomainException>(() => Dataset.Create(Owner, "", null, [], Now)).Code.ShouldBe("InvalidName");
        Should.Throw<DomainException>(() => Dataset.Create(Owner, new string('a', 101), null, [], Now)).Code.ShouldBe("InvalidName");
        Should.Throw<DomainException>(() => Dataset.Create(Owner, "ok", new string('a', 1001), [], Now)).Code.ShouldBe("InvalidDescription");
    }

    [Fact]
    public void Classes_must_be_visible_to_the_owner()
    {
        var someoneElses = ObjectClass.CreatePersonal(Guid.NewGuid(), "keys", "Чужі ключі", Now);

        Should.Throw<DomainException>(() => Dataset.Create(Owner, "Дім", null, [someoneElses], Now)).Code.ShouldBe("ClassNotFound");
    }

    [Fact]
    public void Same_class_twice_counts_once()
    {
        var keys = Keys();

        Dataset.Create(Owner, "Дім", null, [keys, keys, Banknote()], Now).ClassIds.Count.ShouldBe(2);
    }

    [Fact]
    public void Draft_can_be_edited_and_records_the_time()
    {
        var dataset = Dataset.Create(Owner, "Дім", null, [Keys()], Now);
        var banknote = Banknote();

        dataset.Update("Гроші", "Купюри", [banknote], Now.AddHours(1));

        dataset.Name.ShouldBe("Гроші");
        dataset.Description.ShouldBe("Купюри");
        dataset.ClassIds.ShouldBe([banknote.Id]);
        dataset.UpdatedAt.ShouldBe(Now.AddHours(1));
    }

    [Theory]
    [InlineData(DatasetStatus.Labeling)]
    [InlineData(DatasetStatus.InReview)]
    [InlineData(DatasetStatus.Ready)]
    public void Only_a_draft_can_be_edited(DatasetStatus status)
    {
        var dataset = Dataset.Create(Owner, "Дім", null, [Keys()], Now);
        dataset.Status = status;

        Should.Throw<DomainException>(() => dataset.Update("Інше", null, [], Now)).Code.ShouldBe("DatasetLocked");
    }
}
