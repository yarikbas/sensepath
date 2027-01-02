using System.Net;
using SensePath.Devices.Domain;

namespace SensePath.Devices.UnitTests;

public sealed class VisibleDeviceTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 25, 12, 0, 0, TimeSpan.Zero);

    private static VisibleDevice Show(string name, params string[] around) => VisibleDevice.Show(name, around, "203.0.113.10", "hash", null, Now);

    [Fact]
    public void Is_visible_for_a_few_minutes_and_until_somebody_takes_it()
    {
        var device = Show("SensePath");

        device.IsVisible(Now.AddMinutes(2)).ShouldBeTrue();
        device.IsVisible(Now.AddMinutes(3)).ShouldBeFalse();

        var owner = Guid.NewGuid();
        var paired = device.Take(owner, Now);

        device.IsVisible(Now).ShouldBeFalse();
        (paired.OwnerId, paired.Name, paired.TokenHash).ShouldBe((owner, "SensePath", "hash"));
        (device.DeviceId, device.OwnerId).ShouldBe((paired.Id, owner));
    }

    [Fact]
    public void Its_name_differs_from_the_others_in_the_network()
    {
        Show(" SensePath ").Name.ShouldBe("SensePath");
        Show("SensePath", "sensepath").Name.ShouldBe("SensePath 2");
        Show("SensePath", "SensePath", "SensePath 2").Name.ShouldBe("SensePath 3");

        var longest = new string('a', Device.MaxNameLength);
        Show(longest, longest).Name.ShouldBe(longest[..^2] + " 2");
        var smiling = new string('a', Device.MaxNameLength - 3) + "😀" + "a";
        Show(smiling, smiling).Name.ShouldBe(smiling[..^3] + " 2", "half an emoji cannot be stored");
    }

    [Fact]
    public void Needs_a_name()
    {
        Should.Throw<DomainException>(() => Show(" ")).Code.ShouldBe("InvalidDeviceName");
    }

    [Theory]
    [InlineData("203.0.113.10", "::ffff:203.0.113.10", true)]
    [InlineData("203.0.113.10", "203.0.113.11", false)]
    [InlineData("2001:db8:1:2:aaaa::1", "2001:db8:1:2:bbbb::9", true)]
    [InlineData("2001:db8:1:2::1", "2001:db8:1:3::1", false)]
    public void Computers_of_one_home_are_in_one_network(string one, string other, bool same)
    {
        (Network.Of(IPAddress.Parse(one)) == Network.Of(IPAddress.Parse(other))).ShouldBe(same);
    }
}
