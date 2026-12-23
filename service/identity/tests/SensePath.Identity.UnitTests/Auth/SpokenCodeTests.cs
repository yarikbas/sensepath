using SensePath.Identity.Application.Auth;

namespace SensePath.Identity.UnitTests.Auth;

public class SpokenCodeTests
{
    [Theory]
    [InlineData("uk")]
    [InlineData("en")]
    public void There_are_enough_words_and_the_start_of_each_is_its_own(string language)
    {
        var words = SpokenCode.WordsOf(language);

        words.Count.ShouldBeGreaterThan(200); // five tries against more than 200 * 199 * 198 codes
        words.ShouldAllBe(w => w.Length >= 4);
        words.Select(w => SpokenCode.Normalize(w)).Distinct().Count().ShouldBe(words.Count);
    }

    [Fact]
    public void A_code_is_three_different_words_and_not_the_same_every_time()
    {
        var codes = Enumerable.Range(0, 20).Select(_ => SpokenCode.Generate("uk")).ToList();

        codes.ShouldAllBe(c => c.Distinct().Count() == SpokenCode.Words);
        codes.Select(c => string.Join(' ', c)).Distinct().Count().ShouldBeGreaterThan(1);
    }

    [Theory]
    [InlineData("Яблуко, книга, річка.")]
    [InlineData("яблука книги річки")] // other endings
    [InlineData("мій пароль яблуко книга річка")]
    public void What_speech_recognition_adds_or_changes_does_not_matter(string heard) =>
        SpokenCode.Normalize(heard).ShouldBe(SpokenCode.Normalize("яблуко книга річка"));

    [Fact]
    public void The_words_and_their_order_matter()
    {
        SpokenCode.Normalize("книга яблуко річка").ShouldNotBe(SpokenCode.Normalize("яблуко книга річка"));
        SpokenCode.Normalize("яблуко книга").ShouldNotBe(SpokenCode.Normalize("яблуко книга річка"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("123 !?")]
    public void Nothing_said_is_no_code(string? heard) => SpokenCode.Normalize(heard).ShouldBeEmpty();
}
