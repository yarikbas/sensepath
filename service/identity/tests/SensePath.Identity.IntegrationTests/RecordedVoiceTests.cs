using SensePath.Identity.Application.Auth;
using SensePath.Identity.Infrastructure.Email;

namespace SensePath.Identity.IntegrationTests;

public sealed class RecordedVoiceTests
{
    /// <summary>MPEG-2 layer III, 32 kbit/s, 24 kHz, mono: every frame of it has 96 bytes.</summary>
    private static readonly byte[] FrameHeader = [0xFF, 0xF3, 0x44];

    private readonly RecordedVoice _sut = new();

    [Fact]
    public void Every_Ukrainian_word_of_a_password_is_recorded()
    {
        SpokenCode.WordsOf("uk").Where(word => _sut.SayPassword("uk", [word]) is null).ShouldBeEmpty();
    }

    [Fact]
    public void Pieces_make_one_sound_that_says_the_words_twice()
    {
        var two = _sut.SayPassword("uk", ["ковдра", "острів"])!;
        var three = _sut.SayPassword("uk", ["ковдра", "острів", "школа"])!;

        three.Chunk(96).ShouldAllBe(frame => frame.Length == 96 && frame.Take(3).SequenceEqual(FrameHeader));
        var word = _sut.SayPassword("uk", ["школа"])!.Length - _sut.SayPassword("uk", [])!.Length;
        word.ShouldBeGreaterThan(0);
        (three.Length - two.Length).ShouldBe(word);
    }

    [Theory]
    [InlineData("en", "blanket")]
    [InlineData("uk", "невідоме")]
    [InlineData("../uk", "ковдра")]
    public void What_is_not_recorded_is_not_said(string language, string word)
    {
        _sut.SayPassword(language, [word]).ShouldBeNull();
    }
}
