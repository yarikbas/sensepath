using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Extensions.Options;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Infrastructure.Storage;

public sealed class StarterOptions
{
    public const string SectionName = "Starter";

    /// <summary>Folder with <c>model.json</c> and <c>model.onnx</c>; by default <c>starter</c> next to the program (the container image has it).</summary>
    public string? Path { get; set; }
}

/// <summary>Reads the model that comes with the release.</summary>
public sealed class StarterModelFile : IStarterModelFile
{
    private readonly string _onnx;
    private readonly string _description;
    private readonly Lazy<StarterModel?> _model;

    public StarterModelFile(IOptions<StarterOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var folder = string.IsNullOrWhiteSpace(options.Value.Path) ? Path.Combine(AppContext.BaseDirectory, "starter") : options.Value.Path;
        _onnx = Path.Combine(folder, "model.onnx");
        _description = Path.Combine(folder, "model.json");
        _model = new(Load);
    }

    public StarterModel? Model => _model.Value;

    public Stream OpenOnnx() => File.OpenRead(_onnx);

    private StarterModel? Load()
    {
        if (!File.Exists(_onnx) || !File.Exists(_description))
        {
            return null;
        }

        var d = JsonSerializer.Deserialize<Description>(File.ReadAllBytes(_description), JsonSerializerOptions.Web)!;
        using var onnx = OpenOnnx();
        return new StarterModel(new Guid(SHA256.HashData(onnx).AsSpan(0, 16)), d.Labels, d.Epochs, new ModelMetrics(d.Map50, d.Map50To95, d.Precision, d.Recall));
    }

    private sealed record Description(IReadOnlyList<string> Labels, int Epochs, double Map50, double Map50To95, double Precision, double Recall);
}
