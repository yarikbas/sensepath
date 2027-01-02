using Microsoft.Extensions.Options;
using NSubstitute;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.News;
using SensePath.Identity.Domain;
using SensePath.Identity.UnitTests.Auth;

namespace SensePath.Identity.UnitTests.News;

public class NewsLettersTests
{
    private static readonly UserAccount Alice = new(Guid.NewGuid(), "alice@example.com", "Alice", "uk", [Roles.User], EmailConfirmed: true);
    private static readonly Guid Home = Guid.NewGuid();

    private readonly IUserAccounts _users = Substitute.For<IUserAccounts>();
    private readonly RecordingEmailSender _email = new();

    private NewsLetters Letters(UserAccount account, string? site = "https://sensepath.example/")
    {
        _users.FindByIdAsync(account.Id, Arg.Any<CancellationToken>()).Returns(account);
        return new NewsLetters(_users, _email, Options.Create(new SiteOptions { Url = site }));
    }

    [Fact]
    public async Task A_model_that_has_learned_sends_a_letter_with_the_way_to_the_configuration()
    {
        await Letters(Alice).ModelLearnedAsync(Alice.Id, Home, "Дім", demo: false, CancellationToken.None);

        var letter = _email.Sent.ShouldHaveSingleItem();
        letter.To.ShouldBe("alice@example.com");
        letter.Subject.ShouldBe("Модель навчилася: «Дім»");
        letter.TextBody.ShouldContain("завантажте конфігурацію на пристрій");
        letter.TextBody.ShouldContain($"https://sensepath.example/configurations/{Home}");
        letter.TextBody.ShouldNotContain("демонстрація");
        letter.HtmlBody.ShouldContain($"href=\"https://sensepath.example/configurations/{Home}\"");
    }

    [Fact]
    public async Task A_demonstration_does_not_promise_that_the_device_knows_more()
    {
        await Letters(Alice).ModelLearnedAsync(Alice.Id, Home, "Дім", demo: true, CancellationToken.None);

        _email.Sent.ShouldHaveSingleItem().Subject.ShouldBe("Демонстрація навчання завершилася: «Дім»");
        var text = _email.Sent[0].TextBody;
        text.ShouldContain("Це демонстрація");
        text.ShouldNotContain("завантажте");
    }

    [Fact]
    public async Task An_answer_of_support_is_in_the_letter_itself()
    {
        var ticket = Guid.NewGuid();

        await Letters(Alice).SupportAnsweredAsync(Alice.Id, ticket, "Пристрій мовчить", "Перезапустіть його.\n\nПотім напишіть нам.", CancellationToken.None);

        var letter = _email.Sent.ShouldHaveSingleItem();
        letter.Subject.ShouldBe("Підтримка відповіла: «Пристрій мовчить»");
        letter.TextBody.ShouldContain("Перезапустіть його.\n\nПотім напишіть нам.");
        letter.TextBody.ShouldContain($"https://sensepath.example/support/{ticket}");
        letter.HtmlBody.ShouldContain(">Перезапустіть його.</p>");
        letter.HtmlBody.ShouldContain(">Потім напишіть нам.</p>");
    }

    [Fact]
    public async Task The_letter_speaks_the_language_of_the_account()
    {
        var bob = Alice with { Id = Guid.NewGuid(), PreferredLanguage = "en" };

        await Letters(bob).SupportAnsweredAsync(bob.Id, Guid.NewGuid(), "It is silent", "Restart it.", CancellationToken.None);
        await Letters(bob).ModelLearnedAsync(bob.Id, Home, "Home", demo: false, CancellationToken.None);

        _email.Sent.Select(m => m.Subject).ShouldBe(["Support answered: “It is silent”", "The model has learned: “Home”"]);
        _email.Sent.ShouldAllBe(m => m.HtmlBody.Contains("lang=\"en\"", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_language_without_texts_gets_ukrainian_and_says_so()
    {
        var other = Alice with { PreferredLanguage = "pl" };

        await Letters(other).SupportAnsweredAsync(other.Id, Guid.NewGuid(), "?", "Так.", CancellationToken.None);

        _email.Sent.ShouldHaveSingleItem().HtmlBody.ShouldContain("lang=\"uk\"");
    }

    [Fact]
    public async Task Words_that_people_wrote_cannot_change_the_letter()
    {
        await Letters(Alice).SupportAnsweredAsync(Alice.Id, Guid.NewGuid(), "a\r\nBcc: everybody", "<img src=x>", CancellationToken.None);

        var letter = _email.Sent.ShouldHaveSingleItem();
        letter.Subject.ShouldBe("Підтримка відповіла: «a Bcc: everybody»");
        letter.HtmlBody.ShouldContain("&lt;img src=x&gt;");
        letter.HtmlBody.ShouldNotContain("<img");
    }

    [Fact]
    public async Task Without_an_address_of_the_site_the_letter_has_no_link()
    {
        await Letters(Alice, site: "").ModelLearnedAsync(Alice.Id, Home, "Дім", demo: false, CancellationToken.None);

        var letter = _email.Sent.ShouldHaveSingleItem();
        letter.TextBody.ShouldNotContain("http");
        letter.HtmlBody.ShouldNotContain("href");
    }

    [Fact]
    public async Task Nobody_writes_to_an_unproven_address_a_blocked_account_or_one_that_is_gone()
    {
        var unproven = Alice with { Id = Guid.NewGuid(), EmailConfirmed = false };
        var blocked = Alice with { Id = Guid.NewGuid(), Blocked = true };

        await Letters(unproven).SupportAnsweredAsync(unproven.Id, Guid.NewGuid(), "?", "!", CancellationToken.None);
        await Letters(blocked).ModelLearnedAsync(blocked.Id, Home, "Дім", demo: false, CancellationToken.None);
        await Letters(Alice).ModelLearnedAsync(Guid.NewGuid(), Home, "Дім", demo: false, CancellationToken.None);

        _email.Sent.ShouldBeEmpty();
    }
}
