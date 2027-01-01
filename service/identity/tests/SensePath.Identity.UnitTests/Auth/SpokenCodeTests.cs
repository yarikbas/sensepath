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

    /// <summary>What recognisers made of the words as a person read them aloud.</summary>
    [Theory]
    [InlineData("Зирка, сокел, снег.", "зірка сокіл сніг")]
    [InlineData("Літак. Попуга. Вікно.", "літак папуга вікно")]
    [InlineData("Осінь, чесник, велосипед.", "осінь часник велосипед")]
    [InlineData("Жираф, мусоріг, буряк", "жираф носоріг буряк")]
    [InlineData("Джарало. Запах. Масло.", "джерело запах масло")]
    [InlineData("Горіх. Синейця. Павук.", "горіх синиця павук")]
    [InlineData("Роза. Кишеня. Дельфін.", "гроза кишеня дельфін")]
    public void A_word_heard_not_quite_right_is_the_closest_one(string heard, string letter) =>
        SpokenCode.Normalize(heard).ShouldBe(SpokenCode.Normalize(letter));

    [Theory]
    [InlineData("мої слова яблуко книга річка", "яблуко книга річка")] // "слова" is not "слива"
    [InlineData("яблуко книга комп'ютер", "яблуко книга")]
    public void A_word_of_no_letter_is_left_out(string heard, string left) =>
        SpokenCode.Normalize(heard).ShouldBe(SpokenCode.Normalize(left));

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
