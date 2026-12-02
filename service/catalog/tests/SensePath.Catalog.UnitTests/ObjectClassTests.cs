using SensePath.Catalog.Domain;

namespace SensePath.Catalog.UnitTests;

public sealed class ObjectClassTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 2, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.Parse("0199a1b2-0000-7000-8000-000000000001");

    [Theory]
    [InlineData("keys")]
    [InlineData("uah-500")]
    [InlineData("my-keys-2")]
    public void Key_is_a_lowercase_slug(string key) =>
        ObjectClass.CreatePersonal(Owner, key, "Ключі", Now).Key.ShouldBe(key);

    [Theory]
    [InlineData("")]
    [InlineData("Keys")]
    [InlineData("ключі")]
    [InlineData("my keys")]
    [InlineData("-keys")]
    public void Invalid_key_is_rejected(string key) =>
        Should.Throw<DomainException>(() => ObjectClass.CreatePersonal(Owner, key, "Ключі", Now)).Code.ShouldBe("InvalidClassKey");

    [Fact]
    public void Name_is_required_and_trimmed()
    {
        ObjectClass.CreatePersonal(Owner, "keys", "  Мої ключі ", Now).Name.ShouldBe("Мої ключі");
        Should.Throw<DomainException>(() => ObjectClass.CreatePersonal(Owner, "keys", "  ", Now)).Code.ShouldBe("InvalidName");
    }

    [Fact]
    public void Library_class_has_no_owner_and_is_visible_to_everyone()
    {
        var library = ObjectClass.CreateLibrary("uah-500", "500 гривень", Now);
        var personal = ObjectClass.CreatePersonal(Owner, "keys", "Мої ключі", Now);

        library.OwnerId.ShouldBeNull();
        library.IsVisibleTo(Guid.NewGuid()).ShouldBeTrue();
        personal.IsVisibleTo(Owner).ShouldBeTrue();
        personal.IsVisibleTo(Guid.NewGuid()).ShouldBeFalse();
    }
}
