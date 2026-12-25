using SensePath.Support.Domain;

namespace SensePath.Support.Application;

/// <summary>Frequent questions for everybody and ready replies for the team. Support and admins keep both.</summary>
public sealed class KnowledgeService(ISupportStore store, TimeProvider time)
{
    public Task<IReadOnlyList<FrequentQuestion>> QuestionsAsync(string? language, CancellationToken cancellationToken) =>
        store.QuestionsAsync(language, cancellationToken);

    public async Task<FrequentQuestion> AddQuestionAsync(string language, string question, string answer, CancellationToken cancellationToken)
    {
        var entry = FrequentQuestion.Create(language, question, answer, time.GetUtcNow());
        store.Add(entry);
        await store.SaveAsync(cancellationToken);
        return entry;
    }

    public async Task<FrequentQuestion> ChangeQuestionAsync(Guid id, string question, string answer, CancellationToken cancellationToken)
    {
        var entry = await store.FindQuestionAsync(id, cancellationToken) ?? throw new NotFoundException("Question not found.");
        entry.Change(question, answer);
        await store.SaveAsync(cancellationToken);
        return entry;
    }

    public async Task RemoveQuestionAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await store.FindQuestionAsync(id, cancellationToken) is { } entry)
        {
            store.Remove(entry);
            await store.SaveAsync(cancellationToken);
        }
    }

    public Task<IReadOnlyList<QuickReply>> QuickRepliesAsync(CancellationToken cancellationToken) => store.QuickRepliesAsync(cancellationToken);

    public async Task<QuickReply> AddQuickReplyAsync(string title, string text, CancellationToken cancellationToken)
    {
        var reply = QuickReply.Create(title, text, time.GetUtcNow());
        store.Add(reply);
        await store.SaveAsync(cancellationToken);
        return reply;
    }

    public async Task<QuickReply> ChangeQuickReplyAsync(Guid id, string title, string text, CancellationToken cancellationToken)
    {
        var reply = await store.FindQuickReplyAsync(id, cancellationToken) ?? throw new NotFoundException("Reply not found.");
        reply.Change(title, text);
        await store.SaveAsync(cancellationToken);
        return reply;
    }

    public async Task RemoveQuickReplyAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await store.FindQuickReplyAsync(id, cancellationToken) is { } reply)
        {
            store.Remove(reply);
            await store.SaveAsync(cancellationToken);
        }
    }
}
