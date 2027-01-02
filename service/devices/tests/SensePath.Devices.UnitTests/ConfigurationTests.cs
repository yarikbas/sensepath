using SensePath.Devices.Domain;

namespace SensePath.Devices.UnitTests;

public sealed class ConfigurationTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 26, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid Owner = Guid.NewGuid();

    private static readonly PublishedModel Home = Model("keys", "cup", "bottle");

    private static PublishedModel Model(params string[] labels) =>
        PublishedModel.From(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), 1, labels, "m.onnx", null, 0.7, Now, shared: true);

    private static ConfigurationItem Item(string classKey) => new(Guid.NewGuid(), classKey);

    private static Configuration Create(string[] things, params ConfigurationItem[] items) =>
        Configuration.Create(Owner, " Дім ", Home, things, items, Now);

    [Fact]
    public void Is_a_named_copy_of_a_ready_model_with_its_own_things()
    {
        var keys = Item("keys");
        var home = Create(["cup", "keys"], keys);

        (home.OwnerId, home.Name, home.ModelId, home.Revision).ShouldBe((Owner, "Дім", Home.ModelId, 1));
        home.Things.ShouldBe(["cup", "keys"]);
        home.Items.ShouldBe([keys]);
        home.Training.ShouldBeNull();
    }

    [Fact]
    public void Every_change_is_a_new_revision_and_saving_the_same_again_is_not()
    {
        var home = Create(["cup"]);

        home.Change("Дім", Home, ["cup"], [], Now.AddHours(1));
        (home.Revision, home.UpdatedAt).ShouldBe((1, Now));

        home.Change("Кухня", Home, ["cup", "bottle"], [], Now.AddHours(1));
        (home.Name, home.Revision, home.UpdatedAt).ShouldBe(("Кухня", 2, Now.AddHours(1)));
    }

    [Fact]
    public void The_device_has_to_get_it_again_only_when_it_looks_for_other_things()
    {
        var (keys, ring) = (Item("keys"), Item("grandma-ring"));
        var home = Create(["cup", "bottle"], keys, ring);

        home.Change("Кухня", Home, ["bottle", "cup"], [ring, keys], Now.AddHours(1));

        (home.Name, home.Revision, home.UpdatedAt).ShouldBe(("Кухня", 1, Now.AddHours(1)));
    }

    [Fact]
    public void A_wanted_thing_becomes_a_thing_of_the_catalogue_with_what_was_learned_of_it()
    {
        var (broom, keys) = (Item("vinyk"), Item("keys"));
        var home = Create(["cup"], broom, keys);
        home.StartTraining(["vinyk"], Now.AddMinutes(2));
        home.FinishTraining(Now.AddMinutes(2));

        home.TakeFromCatalogue(broom.ItemId, "broom", Now.AddHours(1)).ShouldBeTrue();
        home.TakeFromCatalogue(broom.ItemId, "broom", Now.AddHours(2)).ShouldBeFalse();

        home.Things.ShouldBe(["cup", "broom"]);
        home.Items.ShouldBe([keys]);
        (home.Revision, home.UpdatedAt).ShouldBe((2, Now.AddHours(1)));
        home.ToLearn(Home).ShouldBeEmpty();
        home.UnknownTo(Home).ShouldBe(["broom"]);
    }

    [Theory]
    [InlineData("", "InvalidConfigurationName")]
    [InlineData("Дім", "NothingInConfiguration")]
    [InlineData("Дім", "InvalidThings", "keys", "keys")]
    [InlineData("Дім", "InvalidThings", "Ключі")]
    public void Needs_a_name_and_something_to_recognise(string name, string code, params string[] things)
    {
        Should.Throw<DomainException>(() => Configuration.Create(Owner, name, Home, things, [], Now)).Code.ShouldBe(code);
    }

    [Fact]
    public void Own_things_alone_are_enough_and_none_is_there_twice()
    {
        var keys = Item("keys");
        Create([], keys).Items.ShouldBe([keys]);

        Should.Throw<DomainException>(() => Create([], keys, keys)).Code.ShouldBe("InvalidThings");
    }

    [Fact]
    public void Knows_what_the_model_has_to_learn()
    {
        Create(["cup"], Item("keys")).ToLearn(Home).ShouldBeEmpty();
        Create(["umbrella", "cup"], Item("grandma-ring")).ToLearn(Home).ShouldBe(["umbrella", "grandma-ring"]);
    }

    [Fact]
    public void Learns_each_new_thing_once()
    {
        var home = Create(["umbrella", "cup"]);
        home.StartTraining(["umbrella"], Now.AddMinutes(2));
        home.ToLearn(Home).ShouldBeEmpty();
        home.Training!.Things.ShouldBe(["umbrella"]);
        (home.Training.ExpectedAt, home.Training.FinishedAt).ShouldBe((Now.AddMinutes(2), null));

        home.FinishTraining(Now.AddMinutes(1)).ShouldBeFalse();
        home.FinishTraining(Now.AddMinutes(2)).ShouldBeTrue();
        home.FinishTraining(Now.AddMinutes(3)).ShouldBeFalse();
        home.Training!.FinishedAt.ShouldBe(Now.AddMinutes(2));

        home.Change("Дім", Home, ["umbrella", "cup", "vase"], [], Now.AddHours(1));
        home.ToLearn(Home).ShouldBe(["vase"]);
        home.StartTraining(["vase"], Now.AddHours(2));
        home.FinishTraining(Now.AddHours(2)).ShouldBeTrue();
        home.ToLearn(Home).ShouldBeEmpty();
    }

    [Fact]
    public void Another_model_has_to_learn_from_the_start()
    {
        var home = Create(["umbrella", "cup"]);
        home.StartTraining(["umbrella"], Now);
        home.FinishTraining(Now);

        home.Change("Дім", Model("cup"), ["umbrella", "cup"], [], Now);

        home.Training.ShouldBeNull();
        home.ToLearn(Model("cup")).ShouldBe(["umbrella"]);
    }

    [Fact]
    public void Training_ends_when_nothing_of_it_is_left()
    {
        var home = Create(["umbrella", "cup"]);
        home.StartTraining(["umbrella"], Now.AddMinutes(2));

        home.Change("Дім", Home, ["cup"], [], Now);

        home.Training.ShouldBeNull();
    }

    [Fact]
    public void A_deleted_own_thing_leaves_it()
    {
        var (keys, ring) = (Item("keys"), Item("grandma-ring"));
        var home = Create(["cup"], keys, ring);
        home.StartTraining(["grandma-ring"], Now.AddMinutes(2));

        home.Forget(ring.ItemId, Now.AddMinutes(1)).ShouldBeTrue();
        home.Forget(ring.ItemId, Now.AddMinutes(1)).ShouldBeFalse();

        home.Items.ShouldBe([keys]);
        (home.Revision, home.Training).ShouldBe((2, null));
    }

    [Theory]
    [InlineData("bottle", "cup", "keys")]
    [InlineData("cup")]
    public void Tells_the_device_which_classes_to_call_out(params string[] things)
    {
        // For the device an empty list means every class.
        Create(things).Settings(DeviceSettings.Default with { Volume = 30 }, Home, [])
            .ShouldSatisfyAllConditions(
                s => s.Volume.ShouldBe(30),
                s => s.ActiveClasses.ShouldBe(things.Length == 3 ? [] : things));
    }

    [Fact]
    public void The_device_also_calls_out_the_class_of_an_own_thing()
    {
        Create(["cup", "umbrella"], Item("keys"), Item("grandma-ring"))
            .Settings(DeviceSettings.Default, Home, ["keys"]).ActiveClasses.ShouldBe(["cup", "keys"]);
    }

    [Fact]
    public void There_is_nothing_for_the_device_while_the_model_knows_none_of_it()
    {
        Should.Throw<DomainException>(() => Create(["umbrella"]).Settings(DeviceSettings.Default, Home, [])).Code.ShouldBe("NothingKnown");
    }
}
