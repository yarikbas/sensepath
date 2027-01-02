using System.Text.Json;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SensePath.Support.Infrastructure.Starter;

/// <summary>
/// The first frequent questions. The migration puts them into an empty table once; after that they live only in the
/// database, where support and admins change them on the site.
/// </summary>
internal static class StarterQuestions
{
    private static readonly DateTimeOffset Added = new(2026, 12, 25, 0, 0, 0, TimeSpan.Zero);

    private sealed record Entry(string Language, string Question, string Answer);

    public static void Insert(MigrationBuilder migration)
    {
        using var file = typeof(StarterQuestions).Assembly.GetManifestResourceStream(typeof(StarterQuestions), "questions.json")!;
        var entries = JsonSerializer.Deserialize<List<Entry>>(file, JsonSerializerOptions.Web)!;
        for (var i = 0; i < entries.Count; i++)
        {
            var at = Added.AddSeconds(i); // questions are shown in the order they were added
            migration.InsertData(
                table: "frequent_questions",
                columns: ["Id", "Language", "Question", "Answer", "CreatedAt"],
                values: new object[] { Guid.CreateVersion7(at), entries[i].Language, entries[i].Question, entries[i].Answer, at });
        }
    }
}
