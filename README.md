Fyzion+ 2.1.4
Rozšíření Fyzionu pro každodenní provoz rehabilitace

Fyzion+ je nezávislý userscript pro Tampermonkey, který rozšiřuje webovou aplikaci Fyzion o plánování, vyhledávání volných termínů, zobrazení terapeutů, blokace porad a svátků, urychlení objednávání a další praktické funkce.

Verze: 2.1.4 · Jazyk: čeština · Vydání: 21. 12. 2026
Instalace
⬇ Nainstalovat nebo aktualizovat Fyzion+
1. Nainstalujte rozšíření Tampermonkey pro Chrome nebo Edge.
2. Pokud prohlížeč vyžaduje povolení spouštění uživatelských skriptů, povolte je pro Tampermonkey.
3. Otevřete instalační odkaz výše a potvrďte instalaci, případně aktualizaci.
4. Otevřete Fyzion, obnovte stránku a načtěte kalendář.
5. Přes růžové tlačítko + vlevo nahoře otevřete Nastavení Fyzion+ a zkontrolujte verzi 2.1.4.
Při ruční instalaci lze celý obsah souboru fyzion-helper.user.js vložit do editoru existujícího skriptu v Tampermonkey, uložit (Ctrl+S) a obnovit Fyzion (Ctrl+F5). Nemějte současně zapnuté dvě kopie Fyzion+.
Aktualizace na dalších počítačích
Skript obsahuje aktualizační adresu tohoto repozitáře. Na počítačích se stejnou instalací spusťte kontrolu aktualizací v Tampermonkey nebo znovu otevřete instalační odkaz. Automatická kontrola závisí na nastavení správce skriptů.

Novou verzi nejprve ověřte na jedné pracovní stanici. Při aktualizaci existující instalace zůstávají lokální preference, blokace porad a uložený profil nativního zápisu zachované; nemažte úložiště prohlížeče.
Hlavní funkce
Modul	Popis
Volné termíny	Hledání až 180 dní dopředu podle délky návštěvy, terapeutů, preferovaných dní a časů. Respektuje pracovní dobu, události, poradní blokace a svátky.
Série návštěv	Návrhy více termínů a alternativ s možností preferovat stejného terapeuta.
Nejbližší volný termín	Rychlé hledání 30minutového termínu podle zvoleného terapeuta a časových preferencí.
Náhled dostupnosti	Přehled pracovní doby, obsazených intervalů a ověření dostupnosti před otevřením termínu.
Objednání z karty klienta	Připraví novou návštěvu na základě vybraného termínu a zachová klienta předvyplněného Fyzionem.
Nejbližší návštěva klienta	Zvýrazní nejbližší plánovanou nezrušenou návštěvu i v dalších stránkách seznamu.
Zobrazit terapeuty	Nabídka pod nativním výběrem terapeutů: právě pracují, dnes pracují, zobrazit všechny, skrýt všechny.
Výběr terapeutů	Uložení terapeutů zahrnutých do hledání volných termínů.
Porady	Jednorázová hromadná blokace pro všechny nebo vybrané terapeuty; ověřené vytvoření nativní události Porada.
Státní a ostatní svátky	Automatická blokace 13 různých českých svátečních dní včetně Velkého pátku a Velikonočního pondělí.
Lichý / sudý týden	Číslo a parita týdne podle ISO 8601 v kalendáři i při plánování porad.
FT poukazy	Počítadlo nastavené 40denní lhůty, upozornění na datum a přehled jedinečných návštěv s výkony u poukazu.
Závěrečné zprávy	Úsporný tisk A4 a volitelné čištění rozpoznaného seznamu termínů, výkonů a podpisového závěru.
Vzhled Fyzionu	Kontrast volna, šrafování, časové popisky, štítky KEŠ, kódy pojišťoven a skrytí vybraných prvků.
Nastavení	Export a import konfigurace a blokací, místní aktualizátor a volitelná práce s místní složkou Google Drive.
Volitelné moduly a vzhled lze upravit přes + → Nastavení Fyzion+. Automatická blokace svátků zůstává aktivní.
Porady – hromadná blokace
Od verze 2.1.4 je modul dostupný v kalendáři přes:

+ → Porady – hromadná blokace

Samostatné fialové tlačítko již není součástí kalendáře. Sekce porad i podsekce nastavení nativního zápisu jsou po načtení stránky sbalené.
Naplánování porady
1. Rozbalte modul Porady – hromadná blokace.
2. Zvolte datum, čas od–do a terapeuty. Zobrazuje se číslo a parita ISO týdne.
3. Klikněte na Přidat blokaci + zapsat Poradu.
4. Pokud je nativní zápis připraven, zkontrolujte a potvrďte seznam terapeutů.
5. Vyčkejte na výsledek Server Fyzion: ověřeno X/Y a obnovte kalendář.
Porada se ukládá jako jednorázová blokace. Nejde o opakování každého sudého nebo lichého týdne. Modul po naučení vytvoří skutečnou blokující událost Porada ve Fyzionu, nikoli návštěvu fiktivního klienta.

Skript kontroluje existující události, nezakládá jejich přesné duplicity a ověřuje výsledek zpětným načtením kalendáře. Pokud zápis selže nebo není potvrzen, zastaví další zápisy v dané dávce. Místní blokace zůstává uložena; po kontrole lze použít Ověřit / vytvořit ve Fyzionu.
Pozor: volba „Všechny terapeuty“ zahrnuje všechny uživatele dostupné v seznamu kalendářových zdrojů API, ne pouze právě zobrazené sloupce nebo vybranou pobočku. Při plánování pro konkrétní pracoviště vyberte jednotlivé terapeuty a před potvrzením zkontrolujte jejich seznam.

První naučení nativního zápisu API
Naučení je potřeba pouze tehdy, když v podsekci Nastavení nativního zápisu není připravený profil pro aktuální prohlížeč a seznam terapeutů.
1. V modulu Porady nastavte datum, přesný čas a jednoho terapeuta, ideálně jiného než přihlášeného uživatele.
2. Rozbalte Nastavení nativního zápisu a klikněte na Naučit nativní zápis.
3. Přímo ve Fyzionu pro stejného terapeuta a termín vytvořte úplně nové Volno (Dovolená). Vypněte „Celý den“, do popisu napište přesně Porada a uložte. Nepoužívejte klienta, návštěvu ani nepravidelnou pracovní dobu.
4. Počkejte na stav Naučeno a ověřeno v kalendáři.
5. Ověřte první automatický zápis pro jednoho dalšího terapeuta a až potom používejte hromadné blokace.
Při neúspěchu zkontrolujte stav v panelu a použijte Zkopírovat diagnostiku. Diagnostika neobsahuje přihlašovací údaje ani data klientů. Již ručně vytvořená událost zůstává v kalendáři; nevytvářejte ji znovu.

Naučený formát se ukládá v konkrétním prohlížeči podle aktuálního seznamu terapeutů. Běžný export konfigurace tento profil nepřenáší. Na nové stanici nebo při změně seznamu terapeutů může být potřeba nové naučení, pokud se z ní budou vytvářet další nativní porady.
Změna nebo odstranění porady
- Místní blokace lze upravovat a odstraňovat v seznamu naplánovaných blokací.
- Změna nebo smazání místní blokace automaticky nemění ani nemaže dříve vytvořenou nativní událost. Původní událost upravte či odstraňte přímo ve Fyzionu.
- Existující objednané návštěvy se automaticky neruší ani nepřesouvají.
- Ověřená nativní Porada je v kalendáři Fyzionu nezávisle na tom, zda je Fyzion+ zapnuté. Místní blokace a vizuální překryv se ukládají do prohlížeče.
Pravidla dostupnosti
- Kalendářové události (návštěvy, volno, obědy, porady atd.) blokují hledání volných termínů.
- Výjimkou je událost pojmenovaná Přesčas typu ExtraOfficeHours, která při zapnuté volbě zahrnutí přesčasů rozšiřuje pracovní dobu.
- Při neúplných nebo nejednoznačných údajích se termín neprohlašuje za ověřený.
- Datum a čas se počítají v časovém pásmu Europe/Prague.
- Pobočky spravuje samotný Fyzion. Staré přepínače „Pracuje v Borovanech“ a „Pracuje v TS“ byly odstraněny.
Automatické blokování svátků
Fyzion+ blokuje při hledání i kontrole rezervace 13 svátečních kalendářních dní:
-
  1. ledna, 1. května, 8. května
-
  5. a 6. července
-
  28. září, 28. října a 17. listopadu
- 24., 25. a 26. prosince
- Velký pátek a Velikonoční pondělí (počítají se automaticky podle roku)
Blokace svátků platí i při zapnutém přesčasu a kontroluje také návštěvu přesahující půlnoc do svátku, pokud je datum, čas a délka ve formuláři jednoznačná. Tato blokace je funkcí Fyzion+, nikoli automatickým vytvářením nativních svátečních událostí na serveru.
Objednávání z karty klienta
Po aktivaci modulu na kartě klienta vyberte nabídnutý termín a klikněte na Připravit návštěvu.
Délka	Služba
15 min	Terapie (15 min)
30 min	Terapie (30 min)
45 min	Komplexní terapie 45 min
Jiná délka	Ruční výběr služby
Skript rozlišuje i služby se stejným názvem podle délky. Připravuje datum, čas, terapeuta a službu; klienta předvyplněného Fyzionem zachovává. Místnost ponechává na nativním výběru nebo ručním doplnění.

Návštěva se automaticky neukládá. Před uložením zkontrolujte všechny údaje a případné upozornění na obsazenost.
Nastavení, záloha a přenos
Nabídka + obsahuje nastavení modulů, vzhledu, hledání, porad a přenosu konfigurace.
- Export nastavení / Import nastavení: přenese lokální preference mezi pracovními stanicemi. Před importem si vytvořte zálohu.
- Export blokací / Import blokací: přenese pouze seznam porad; import nahradí místní seznam, nezaloží nové události na serveru bez potvrzení.
- Nativní porady: jednou ověřené události se načítají z Fyzionu. Není nutné je vytvářet znovu na každém počítači.
- Lokální profil API: nepřenáší se standardním exportem, protože je vázaný na prostředí prohlížeče a seznam zdrojů.
- JSON aktualizátor: slouží k místním schváleným opravám skriptu. Při běžné aktualizaci z GitHubu jej nepotřebujete.
- Google Drive: může využívat uživatelem vybranou místní synchronizovanou složku; nejde o vlastní cloudový server Fyzion+.
Interní exporty nastavení mohou obsahovat ID terapeutů a názvy porad. Nenahrávejte je do veřejného repozitáře.
Historie verzí
2.1.4 – přehlednější kalendář
- Modul Porady přesunut pod tlačítko +.
- Odstraněna samostatná plovoucí dlaždice Porady.
- Sekce nativního naučení a diagnostiky sbalena a doplněna krátkým stavem.
- Logika API, ochrana proti duplicitám a uložený profil zůstávají stejné.
2.1.0–2.1.3 – nativní porady a terapeuti
- Doplněno ověřené vytváření nativních blokujících porad bez klienta.
- Opraveno rozpoznávání data, konce události a cílových terapeutů z nativního požadavku.
- Ošetřeno pole určené pro místnost nepravidelné pracovní doby.
- Doplněna bezpečná diagnostika, kontrola duplicit a ověřování zápisu.
- Modul Zobrazit terapeuty přesunut pod nativní výběr uživatelů.
2.0.0 – stabilizace
- Kompletní kontrola svátků a dostupnosti včetně přesahu do dalšího dne.
- Odstraněny zastaralé přepínače poboček.
- Opraveno hledání, práce s filtrem terapeutů, předvyplnění návštěvy, import/export a další moduly.
Ověření a omezení
Vydání 2.1.4 prošlo 11 automatizovanými regresními sadami se syntetickými daty. Nativní vytvoření porad bylo v předchozí verzi 2.1.3 pilotně potvrzeno v živém Fyzionu pro jednoho terapeuta i hromadně (28/28). Verze 2.1.4 tuto ověřenou logiku zápisu nemění.

Volitelný vizuální test v Chromium nebyl při sestavení spuštěn; nové umístění modulu ověřte na pracovní stanici. Změny samotného Fyzionu mohou v budoucnu ovlivnit kompatibilitu. Při nejasném výsledku zkontrolujte nativní kalendář.

FT počítadlo nenahrazuje ověření platnosti poukazu ani metodiky pojišťovny. Čištění a úsporný tisk závěrečných zpráv kontrolujte před uložením nebo předáním.
Bezpečnost a soukromí
Fyzion+ je neoficiální, nezávislé rozšíření. Nemá vlastní server pro uchovávání klinických dat, neobchází oprávnění Fyzionu a nativní porady zapisuje prostřednictvím přihlášené relace až po výslovném potvrzení uživatele. Běžná nastavení jsou uložena lokálně v prohlížeči.

Při hlášení problémů nepřikládejte údaje pacientů, autentizační tokeny ani kompletní síťové záznamy. Použijte anonymizovanou diagnostiku modulu a číslo verze skriptu.

Pokud rozšíření nefunguje, lze jej vypnout v Tampermonkey a po obnovení stránky používat nativní Fyzion.
Repozitář: bruhaedwin/Fyzion_upravy
