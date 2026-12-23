using System.Security.Cryptography;

namespace SensePath.Identity.Application.Auth;

/// <summary>
/// Three everyday words that are easy to remember on the way from the mailbox to the site and that speech recognition
/// hears well. The first letters of every word are its own, so an ending heard wrong ("яблука") does not matter.
/// </summary>
public static class SpokenCode
{
    public const int Words = 3;

    private const int TellingLetters = 4;

    private static readonly string[] Ukrainian =
        """
        абрикос автобус акула альбом ананас апельсин аптека банан барабан берег бібліотека блискавка борщ булка буряк вагон валіза ведмідь
        велосипед верба веселка вечеря вишня вікно виноград вовк вогонь водопад волошка ворона вулиця газета гарбуз гірчиця гітара година
        голуб горіх гроза груша гусениця дельфін дерево джерело дзвін дзеркало диван дитина дорога драбина дракон дятел екран жайворонок
        жираф жовтень журавель завод заєць замок запах зебра зелень земля зима зірка золото зошит зупинка іграшка індик кабачок кавун
        казка калина камінь капуста картопля каша квартира квітка килим кишеня клен ключик книга ковбаса ковдра кажан колесо комар коник
        корабель космос кошеня крапля кролик кукурудза курка кухня лавка лампа ластівка лебідь лелека лимон листок ліжко літак лисиця
        ложка лопата малина мандарин маска масло машина медаль метелик меблі миска молоко море морква мотузка музика мураха неділя небо
        носоріг овоч огірок озеро океан олень олівець орел осінь острів павук палац папуга парасоля паркан перлина печиво пиріг писанка
        підлога пісок пшениця плащ повітря подушка полуниця помідор пошта праска равлик радіо ранок рибалка річка робота рослина рукавиця
        ромашка рушник салат свічка серце синиця скрипка слива слон смерека сніг сонце сорока сокіл солома сосна степ стілець субота сумка
        суниця сходи таблиця танок тарілка телефон театр тигр тиждень троянда туман тюльпан учитель фарба фіалка фонтан футбол хмара холод
        хліб хустка цвіркун цибуля цукерка чайник часник чашка черешня четвер чорниця човен шапка шафа шахи шкарпетка школа шоколад щастя
        щітка щука яблуко ягода якір ялинка ярмарок ящірка
        """.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

    private static readonly string[] English =
        """
        airport almond anchor animal apple apron autumn avocado bakery balloon banana barrel basket beach beaver bicycle biscuit blanket
        blossom bottle branch bread bridge brother bucket butter cabbage camera candle canyon captain carrot castle cellar ceiling cheese
        cherry chicken chimney circle cinema clock cloud coffee copper cotton cousin cricket crystal curtain cushion dancer december
        desert diamond dinner doctor dolphin donkey dragon drawer eagle earth easter elephant engine evening falcon farmer feather finger
        flower forest fountain friday garden garlic giraffe glass golden grape guitar hammer harbour hazelnut helmet holiday honey horse
        hotel island jacket january jungle kangaroo kettle keyboard kingdom kitchen ladder lantern lemon letter library lizard lobster
        magnet mango maple market meadow medal melon mirror monkey morning mountain museum mushroom needle notebook november number ocean
        octopus office olive onion orange orchestra oyster painter palace pancake parrot peanut pencil pepper piano picnic pillow pirate
        planet pocket potato pumpkin puzzle pyramid rabbit rainbow raspberry ribbon river robot rocket saddle sailor salmon sandwich
        saturday scarf school shadow sheep silver sister slipper snowman spider spinach spring square squirrel station stone strawberry
        sugar summer sunday swallow table teacher temple theatre thunder ticket tiger tomato tower tractor trumpet tulip tunnel turtle
        umbrella valley vanilla velvet village violin volcano walnut water whale window winter wizard yellow yoghurt zebra
        """.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

    private static readonly HashSet<string> Known = [.. Ukrainian.Concat(English).Select(Stem)];

    public static IReadOnlyList<string> WordsOf(string language) =>
        string.Equals(language, "en", StringComparison.OrdinalIgnoreCase) ? English : Ukrainian;

    /// <summary>New words, all different, in the order in which they have to be said.</summary>
    public static IReadOnlyList<string> Generate(string language)
    {
        var words = WordsOf(language).ToArray();
        RandomNumberGenerator.Shuffle(words.AsSpan());
        return words[..Words];
    }

    /// <summary>What was said or typed in a comparable form. Words that are in no code ("мій пароль") are left out.</summary>
    public static string Normalize(string? said)
    {
        var words = new string([.. (said ?? string.Empty).ToLowerInvariant().Where(c => c is not ('\'' or '’' or 'ʼ')).Select(c => char.IsLetter(c) ? c : ' ')])
            .Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return string.Join(' ', words.Select(Stem).Where(Known.Contains));
    }

    private static string Stem(string word) => word.Replace('ґ', 'г')[..Math.Min(word.Length, TellingLetters)];
}
