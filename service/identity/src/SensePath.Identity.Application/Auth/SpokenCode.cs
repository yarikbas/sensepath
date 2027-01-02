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

    /// <summary>One letter in three may be heard wrong.</summary>
    private const int LettersPerMistake = 3;

    private const int Mistake = 2;

    /// <summary>A letter heard as one that sounds much like it is half a mistake.</summary>
    private const int SmallMistake = 1;

    /// <summary>Letters that are taken for one another. Russian ones are there because recognition writes them too.</summary>
    private static readonly string[] Alike = ["аеєиіїоуюяыэё", "зс", "дт", "бп", "гкх", "жшщч"];

    /// <summary>A longer text is not three words, and comparing it would only cost time.</summary>
    private const int MostWords = 12;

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
        рушник салат свічка серце синиця скрипка слива слон смерека сніг сонце сорока сокіл солома сосна степ стілець субота сумка
        суниця сходи таблиця танок тарілка телефон театр тигр тиждень троянда туман тюльпан учитель фарба фіалка фонтан футбол хмара холод
        хліб хустка цвіркун цибуля цукерка чайник часник чашка черешня четвер чорниця човен шапка шафа шахи шкарпетка школа шоколад щастя
        щітка яблуко ягода якір ялинка ярмарок ящірка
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

    private static readonly string[] All = [.. Ukrainian, .. English];

    private static readonly HashSet<string> Known = [.. All.Select(Stem)];

    public static IReadOnlyList<string> WordsOf(string language) =>
        string.Equals(language, "en", StringComparison.OrdinalIgnoreCase) ? English : Ukrainian;

    /// <summary>New words, all different, in the order in which they have to be said.</summary>
    public static IReadOnlyList<string> Generate(string language)
    {
        var words = WordsOf(language).ToArray();
        RandomNumberGenerator.Shuffle(words.AsSpan());
        return words[..Words];
    }

    /// <summary>
    /// What was said or typed in a comparable form. A word heard not quite right ("снег", "попуга") counts as the one
    /// word of the list it is closest to. That makes guessing no easier: every try still names one code. Words that are
    /// in no code ("мій пароль") are left out.
    /// </summary>
    public static string Normalize(string? said)
    {
        var words = new string([.. (said ?? string.Empty).ToLowerInvariant().Where(c => c is not ('\'' or '’' or 'ʼ')).Select(c => c is 'ґ' ? 'г' : char.IsLetter(c) ? c : ' ')])
            .Split(' ', StringSplitOptions.RemoveEmptyEntries)
            .Take(MostWords)
            .ToArray();
        var exact = words.Select(Stem).Where(Known.Contains).ToList();
        // With all the words in place nothing has to be guessed: "слова" in "мої слова" is not "слива".
        return string.Join(' ', exact.Count >= Words ? exact : words.Select(Closest).OfType<string>());
    }

    private static string Stem(string word) => word[..Math.Min(word.Length, TellingLetters)];

    private static string? Closest(string word)
    {
        if (Known.Contains(Stem(word)))
        {
            return Stem(word);
        }
        var nearest = All.Select(known => (Word: known, Distance: Distance(word, known))).OrderBy(k => k.Distance).Take(2).ToArray();
        var isClose = nearest[0].Distance * LettersPerMistake <= word.Length * Mistake;
        return isClose && nearest[1].Distance > nearest[0].Distance ? Stem(nearest[0].Word) : null;
    }

    /// <summary>How many letters have to be changed, added or left out to turn one word into the other.</summary>
    private static int Distance(string from, string to)
    {
        var row = new int[to.Length + 1];
        for (var j = 1; j <= to.Length; j++)
        {
            row[j] = row[j - 1] + Missed(to[j - 1]);
        }
        foreach (var letter in from)
        {
            var diagonal = row[0];
            row[0] += Missed(letter);
            for (var j = 1; j <= to.Length; j++)
            {
                var replaced = diagonal + Changed(letter, to[j - 1]);
                diagonal = row[j];
                row[j] = Math.Min(replaced, Math.Min(row[j] + Missed(letter), row[j - 1] + Missed(to[j - 1])));
            }
        }
        return row[to.Length];
    }

    private static int Missed(char letter) => letter is 'ь' ? SmallMistake : Mistake;

    private static int Changed(char from, char to) =>
        from == to ? 0 : Alike.Any(letters => letters.Contains(from) && letters.Contains(to)) ? SmallMistake : Mistake;
}
