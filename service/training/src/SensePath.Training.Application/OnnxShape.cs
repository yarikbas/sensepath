namespace SensePath.Training.Application;

/// <summary>
/// Whether a file is an ONNX model at all: a protobuf message from the first byte to the last, with the version of the
/// format and a graph. Whether the model is any good is told by its metrics and by people.
/// </summary>
public static class OnnxShape
{
    private const int IrVersion = 1;
    private const int Graph = 7;

    public static bool IsModel(ReadOnlySpan<byte> file)
    {
        var (hasVersion, hasGraph) = (false, false);
        while (!file.IsEmpty)
        {
            if (!TryVarint(ref file, out var tag))
            {
                return false;
            }

            var (field, wire) = ((int)(tag >> 3), (int)(tag & 7));
            ulong value = 0;
            if (wire is 0 or 2 && !TryVarint(ref file, out value))
            {
                return false;
            }

            var length = wire switch { 0 => 0UL, 1 => 8UL, 2 => value, 5 => 4UL, _ => ulong.MaxValue };
            if (field <= 0 || length > (ulong)file.Length)
            {
                return false;
            }

            file = file[(int)length..];
            hasVersion |= field == IrVersion && wire == 0 && value > 0;
            hasGraph |= field == Graph && wire == 2 && length > 0;
        }

        return hasVersion && hasGraph;
    }

    private static bool TryVarint(ref ReadOnlySpan<byte> bytes, out ulong value)
    {
        value = 0;
        for (var i = 0; i < Math.Min(bytes.Length, 10); i++)
        {
            value |= (ulong)(bytes[i] & 0x7F) << (7 * i);
            if (bytes[i] < 0x80)
            {
                bytes = bytes[(i + 1)..];
                return true;
            }
        }

        return false;
    }
}
