using SensePath.ServiceDefaults;
using SensePath.Support.Application;
using SensePath.Support.Domain;

namespace SensePath.Support.Api.Endpoints;

/// <param name="Language">"uk" or "en".</param>
public sealed record QuestionRequest(string Language, string Question, string Answer);

public sealed record QuestionResponse(Guid Id, string Language, string Question, string Answer);

public sealed record QuickReplyRequest(string Title, string Text);

public sealed record QuickReplyResponse(Guid Id, string Title, string Text);

internal static class KnowledgeEndpoints
{
    public static void MapKnowledgeEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/questions", async (string? language, KnowledgeService knowledge, CancellationToken ct) =>
            (await knowledge.QuestionsAsync(language, ct)).Select(ToResponse).ToList()).RequireAuthorization();

        var staff = app.MapGroup("/staff").RequireAnyRole(SiteRoles.Support, SiteRoles.Admin);

        staff.MapPost("/questions", async (QuestionRequest r, KnowledgeService knowledge, CancellationToken ct) =>
            ToResponse(await knowledge.AddQuestionAsync(r.Language, r.Question, r.Answer, ct)));

        staff.MapPut("/questions/{id:guid}", async (Guid id, QuestionRequest r, KnowledgeService knowledge, CancellationToken ct) =>
            ToResponse(await knowledge.ChangeQuestionAsync(id, r.Question, r.Answer, ct)));

        staff.MapDelete("/questions/{id:guid}", async (Guid id, KnowledgeService knowledge, CancellationToken ct) =>
        {
            await knowledge.RemoveQuestionAsync(id, ct);
            return Results.NoContent();
        });

        staff.MapGet("/quick-replies", async (KnowledgeService knowledge, CancellationToken ct) =>
            (await knowledge.QuickRepliesAsync(ct)).Select(ToResponse).ToList());

        staff.MapPost("/quick-replies", async (QuickReplyRequest r, KnowledgeService knowledge, CancellationToken ct) =>
            ToResponse(await knowledge.AddQuickReplyAsync(r.Title, r.Text, ct)));

        staff.MapPut("/quick-replies/{id:guid}", async (Guid id, QuickReplyRequest r, KnowledgeService knowledge, CancellationToken ct) =>
            ToResponse(await knowledge.ChangeQuickReplyAsync(id, r.Title, r.Text, ct)));

        staff.MapDelete("/quick-replies/{id:guid}", async (Guid id, KnowledgeService knowledge, CancellationToken ct) =>
        {
            await knowledge.RemoveQuickReplyAsync(id, ct);
            return Results.NoContent();
        });
    }

    private static QuestionResponse ToResponse(FrequentQuestion q) => new(q.Id, q.Language, q.Question, q.Answer);

    private static QuickReplyResponse ToResponse(QuickReply q) => new(q.Id, q.Title, q.Text);
}
