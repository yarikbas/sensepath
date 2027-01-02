using System.Net;
using System.Net.Sockets;

namespace SensePath.Devices.Domain;

/// <summary>
/// Which network somebody calls from, as far as the internet can tell. A home shares one IPv4 address; with IPv6 every
/// computer has its own, and the first 64 bits are those of the network.
/// </summary>
public static class Network
{
    private const int NetworkBytes = 8;

    public static string Of(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6)
        {
            return address.MapToIPv4().ToString();
        }

        if (address.AddressFamily != AddressFamily.InterNetworkV6)
        {
            return address.ToString();
        }

        var bytes = address.GetAddressBytes();
        Array.Clear(bytes, NetworkBytes, bytes.Length - NetworkBytes);
        return $"{new IPAddress(bytes)}/64";
    }
}
