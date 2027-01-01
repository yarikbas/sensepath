using System.Net;

namespace SensePath.Identity.Application;

/// <summary>
/// The look of every letter: the colours of the site, large text and nothing to download. It adds no words, so a
/// person who listens hears the letter from its first sentence. Mail programs drop styles of the head, so the light
/// look is written on the elements; the dark one is for those that keep them.
/// </summary>
internal static class LetterLook
{
    private const string Text = "margin: 0 0 16px;";

    /// <summary>What goes to the letter between its parts; everything in it is already encoded.</summary>
    public static string Page(string language, IEnumerable<string> parts) =>
        $$"""
        <!doctype html>
        <html lang="{{WebUtility.HtmlEncode(language)}}">
        <head>
        <meta charset="utf-8">
        <meta name="color-scheme" content="light dark">
        <style>
        @media (prefers-color-scheme: dark) {
          .page { background: #161311 !important; }
          .card { background: #231e1a !important; border-color: #43392f !important; border-top-color: #b7d4ae !important; color: #f7f0e6 !important; }
          .words { background: #40371a !important; color: #f7f0e6 !important; }
          .open { background: #b7d4ae !important; color: #15301c !important; }
        }
        </style>
        </head>
        <body class="page" style="margin: 0; padding: 24px 12px; background: #faf5ec; font-family: Verdana, sans-serif; font-size: 18px; line-height: 1.5;">
        <div class="card" style="max-width: 560px; margin: 0 auto; padding: 28px 24px 12px; background: #fffdf9; border: 1px solid #e2d6c7; border-top: 6px solid #2e5339; border-radius: 18px; color: #2a211c;">
        {{string.Join('\n', parts)}}
        </div>
        </body>
        </html>
        """;

    public static string Paragraph(string text) => $"<p style=\"{Text}\">{WebUtility.HtmlEncode(text)}</p>";

    /// <summary>The words that the whole letter is about.</summary>
    public static string Words(string text) =>
        $"<p class=\"words\" style=\"{Text} padding: 16px 20px; background: #f8e6a6; border-radius: 14px; font-size: 28px; font-weight: bold;\">{WebUtility.HtmlEncode(text)}</p>";

    public static string Link(string text, string address) =>
        $"<p style=\"{Text}\"><a class=\"open\" href=\"{WebUtility.HtmlEncode(address)}\" style=\"display: inline-block; padding: 14px 22px; background: #2e5339; border-radius: 14px; color: #ffffff; font-weight: bold; text-decoration: none;\">{WebUtility.HtmlEncode(text)}</a></p>";
}
