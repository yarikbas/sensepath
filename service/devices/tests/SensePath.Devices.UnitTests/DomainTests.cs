using SensePath.Devices.Domain;

namespace SensePath.Devices.UnitTests;

public sealed class SettingsTests
{
    [Fact]
    public void Defaults_are_valid_and_ukrainian()
    {
        var settings = DeviceSettings.Default;

        settings.Validate();
        settings.Language.ShouldBe("uk");
        settings.Joystick["confirm"].ShouldBe("center");
        settings.Joystick.Count.ShouldBe(DeviceSettings.JoystickActions.Count);
    }

    [Theory]
    [InlineData("de", 1.0, 80, 0.5, "InvalidLanguage")]
    [InlineData("uk", 0.2, 80, 0.5, "InvalidSpeechRate")]
    [InlineData("uk", 1.0, 120, 0.5, "InvalidVolume")]
    [InlineData("uk", 1.0, 80, 0.99, "InvalidThreshold")]
    public void Out_of_range_values_are_refused(string language, double rate, int volume, double threshold, string code)
    {
        var settings = DeviceSettings.Default with { Language = language, SpeechRate = rate, Volume = volume, ConfidenceThreshold = threshold };

        Should.Throw<DomainException>(settings.Validate).Code.ShouldBe(code);
    }

    [Fact]
    public void Each_class_is_named_once()
    {
        Should.Throw<DomainException>((DeviceSettings.Default with { ActiveClasses = ["keys", "phone", "keys"] }).Validate).Code.ShouldBe("InvalidClasses");
        (DeviceSettings.Default with { ActiveClasses = ["keys", "phone"] }).Validate();
    }

    [Fact]
    public void Joystick_needs_every_action_on_its_own_known_gesture()
    {
        var swapped = new Dictionary<string, string>(DeviceSettings.Default.Joystick) { ["confirm"] = "up" };
        var unknown = new Dictionary<string, string>(DeviceSettings.Default.Joystick) { ["confirm"] = "shake" };
        var missing = new Dictionary<string, string>(DeviceSettings.Default.Joystick);
        missing.Remove("repeat");

        foreach (var joystick in new[] { swapped, unknown, missing })
        {
            Should.Throw<DomainException>((DeviceSettings.Default with { Joystick = joystick }).Validate).Code.ShouldBe("InvalidJoystick");
        }
    }

    [Fact]
    public void Swapping_two_gestures_is_fine()
    {
        var joystick = new Dictionary<string, string>(DeviceSettings.Default.Joystick) { ["nextMode"] = "up", ["previousMode"] = "down" };

        (DeviceSettings.Default with { Joystick = joystick }).Validate();
    }
}

public sealed class ConfigVersionTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Each_save_is_a_new_numbered_version()
    {
        var owner = Guid.NewGuid();
        var first = ConfigVersion.Create(owner, null, DeviceSettings.Default, Now);
        var second = ConfigVersion.Create(owner, first, DeviceSettings.Default with { Volume = 40 }, Now.AddMinutes(1));

        first.Version.ShouldBe(1);
        second.Version.ShouldBe(2);
        second.Settings.Volume.ShouldBe(40);
        first.Settings.Volume.ShouldBe(DeviceSettings.Default.Volume);
    }

    [Fact]
    public void Invalid_settings_are_not_saved()
    {
        Should.Throw<DomainException>(() => ConfigVersion.Create(Guid.NewGuid(), null, DeviceSettings.Default with { Volume = -1 }, Now));
    }
}

public sealed class PairingTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Code_works_once_within_ten_minutes()
    {
        var code = PairingCode.Create(Guid.NewGuid(), "123456", Now);

        code.ExpiresAt.ShouldBe(Now.AddMinutes(10));
        code.Use(Now.AddMinutes(9));
        Should.Throw<DomainException>(() => code.Use(Now.AddMinutes(9))).Code.ShouldBe("PairingCodeInvalid");
    }

    [Fact]
    public void Expired_code_is_refused()
    {
        var code = PairingCode.Create(Guid.NewGuid(), "123456", Now);

        Should.Throw<DomainException>(() => code.Use(Now.AddMinutes(11))).Code.ShouldBe("PairingCodeInvalid");
    }

    [Fact]
    public void Device_name_is_trimmed_and_required()
    {
        Device.Pair(Guid.NewGuid(), "  Окуляри  ", "hash", Now).Name.ShouldBe("Окуляри");
        Should.Throw<DomainException>(() => Device.Pair(Guid.NewGuid(), " ", "hash", Now)).Code.ShouldBe("InvalidDeviceName");
    }

    [Fact]
    public void Revoked_device_stays_revoked()
    {
        var device = Device.Pair(Guid.NewGuid(), "Окуляри", "hash", Now);

        device.Revoke(Now.AddDays(1));

        device.IsActive.ShouldBeFalse();
        device.RevokedAt.ShouldBe(Now.AddDays(1));
    }
}

public sealed class PackageTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    private static DevicePackage Requested() =>
        DevicePackage.Request(
            Guid.NewGuid(), PublishedModel.From(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), 3, ["uah-100"], "m.onnx", null, 0.7, Now, shared: true, name: "Гроші"), 2, [], null, Now);

    [Fact]
    public void Built_package_becomes_ready_with_its_file()
    {
        var package = Requested();

        package.Built("device-packages", "packages/p1.zip", 1234, "abcd", Now.AddMinutes(1));

        package.Status.ShouldBe(PackageStatus.Ready);
        package.Key.ShouldBe("packages/p1.zip");
        package.ReadyAt.ShouldBe(Now.AddMinutes(1));
    }

    [Fact]
    public void Failed_package_keeps_the_reason()
    {
        var package = Requested();

        package.Fail("model file missing", Now);

        package.Status.ShouldBe(PackageStatus.Failed);
        package.Error.ShouldBe("model file missing");
        package.Key.ShouldBeNull();
    }

    [Fact]
    public void Package_given_up_too_early_becomes_ready_when_it_is_built_after_all()
    {
        var package = Requested();
        package.Fail("no answer", Now);

        package.Built("b", "k", 1, "x", Now.AddDays(2));
        package.Fail("came late", Now.AddDays(3));

        package.Status.ShouldBe(PackageStatus.Ready);
        package.Error.ShouldBeNull();
        package.Key.ShouldBe("k");
    }
}

public sealed class PersonalItemTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    private static PersonalItem Item(DateTimeOffset at) =>
        PersonalItem.Ready(Guid.NewGuid(), Guid.NewGuid(), "мої ключі", "keys", "datasets", ["a.jpg", "b.jpg", "c.jpg"], at);

    [Fact]
    public void Newer_ready_event_replaces_name_and_photos_older_one_is_ignored()
    {
        var item = Item(T0);

        item.Apply("старі ключі", "keys", "datasets", ["x.jpg"], T0.AddMinutes(-1)).ShouldBeFalse();
        item.Name.ShouldBe("мої ключі");

        item.Apply("ключі від дому", "keys", "datasets", ["d.jpg"], T0.AddMinutes(1)).ShouldBeTrue();
        item.Name.ShouldBe("ключі від дому");
        item.PhotoKeys.ShouldBe(["d.jpg"]);
        item.IsActive.ShouldBeTrue();
    }

    [Fact]
    public void Removed_item_stays_removed_until_a_newer_ready_event()
    {
        var item = Item(T0);

        item.Remove(T0.AddMinutes(1));
        item.IsActive.ShouldBeFalse();
        item.Apply("мої ключі", "keys", "datasets", ["a.jpg"], T0).ShouldBeFalse();
        item.IsActive.ShouldBeFalse();

        item.Apply("мої ключі", "keys", "datasets", ["a.jpg"], T0.AddMinutes(2)).ShouldBeTrue();
        item.IsActive.ShouldBeTrue();
    }
}
