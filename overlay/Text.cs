using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using Tizen.Applications;

namespace APL
{
    /// <summary>
    /// The panel's language, as in launcher/js/i18n.js: the code is written in English and French, Polish and
    /// European Portuguese come from the tables below, keyed by the English text. The launcher sends its language with each launch
    /// (apl_lang); the last one is kept in the data folder, so the panel speaks it after a restart before
    /// the launcher says anything. With nothing kept, the screen's language decides.
    /// </summary>
    internal static class Text
    {
        private const string FileName = "lang.txt";

        private static string language;
        private static bool stored;

        private static readonly Dictionary<string, string> French = new Dictionary<string, string>
        {
            // Control Center
            { "Sleep", "Veille" },
            { "Sleep Timer", "Minuterie" },
            { "timer|Off", "Désactivée" },
            { "Settings", "Réglages" },
            { "All Settings", "Tous les réglages" },
            { "Game Mode", "Mode Jeu" },
            { "On", "Activé" },
            { "Off", "Désactivé" },
            { "After switching to HDMI or USB-C", "Après un passage sur HDMI ou USB-C" },
            { "Picture Mode", "Mode Image" },
            { "Mute", "Muet" },
            { "Brightness", "Luminosité" },
            { "Game Mode: switch to HDMI or USB-C first", "Mode Jeu : passe d'abord sur HDMI ou USB-C" },
            { "Turning on Game Mode…", "Activation du Mode Jeu…" },
            { "Turning off Game Mode…", "Désactivation du Mode Jeu…" },
            { "Game Mode on", "Mode Jeu activé" },
            { "Game Mode off", "Mode Jeu désactivé" },
            { "The screen refused Game Mode for now", "L'écran a refusé le Mode Jeu pour le moment" },
            // Picture modes
            { "Dynamic", "Dynamique" },
            { "Eco", "Éco" },
            { "Movie", "Cinéma" },
            { "Game", "Jeu" },
            { "Automatic", "Automatique" },
            // Audio and Sources
            { "TV Speakers", "Haut-parleurs TV" },
            { "Samsung screen", "Écran Samsung" },
            { "Connected", "Connecté" },
            { "Not Connected", "Non connecté" },
            { "Switching to the screen's speakers…", "Son sur les haut-parleurs de l'écran…" },
            { "Connecting to “{0}”…", "Connexion à « {0} »…" },
            { "Sound on “{0}”", "Son sur « {0} »" },
            { "“{0}” is not responding: open the case or turn on the headphones.", "« {0} » ne répond pas : ouvre le boîtier ou allume le casque." },
            { "Console, PC, set-top box", "Console, PC, décodeur" },
            { "Laptop, Mac, tablet", "PC portable, Mac, tablette" },
            // (2.0) The picture off, the remote's buttons
            { "Screen Off", "Écran éteint" },
            { "The sound goes on", "Le son continue" },
            { "The picture goes off, the sound stays. Any button brings it back.", "L'image s'éteint, le son reste. N'importe quelle touche la rallume." },
            { "This screen refused to turn its picture off.", "Cet écran a refusé d'éteindre son image." },
            { "This input isn't there any more.", "Cette entrée n'est plus là." },
            { "APL Overlay stopped three times: the remote's buttons are back to their own functions.", "APL Overlay s'est arrêté trois fois : les touches de la télécommande ont repris leur fonction d'origine." },
            { "Home Assistant isn't connected any more.", "Home Assistant n'est plus connecté." },
            { "Home Assistant did not answer.", "Home Assistant n'a pas répondu." },
            // Alexa
            { "Alexa: {0}", "Alexa : {0}" },
            { "{0} (off)", "{0} (arrêt)" },
            { "Screen", "Écran" },
            { "Home", "Accueil" },
            { "alexa|Game Mode", "Mode Jeu" },
        };

        /// <summary>
        /// Polish. Alexa doesn't speak Polish, so the names the Echo hears (Screen, Home, alexa|Game Mode)
        /// stay in English, as in the commands the launcher's settings show ("Alexa, turn on game mode").
        /// </summary>
        private static readonly Dictionary<string, string> Polish = new Dictionary<string, string>
        {
            // Control Center
            { "Sleep", "Uśpij" },
            { "Sleep Timer", "Wyłącznik czasowy" },
            { "timer|Off", "Wyłączony" },
            { "Settings", "Ustawienia" },
            { "All Settings", "Wszystkie ustawienia" },
            { "Game Mode", "Tryb gry" },
            { "On", "Włączone" },
            { "Off", "Wyłączone" },
            { "After switching to HDMI or USB-C", "Po przełączeniu na HDMI lub USB-C" },
            { "Picture Mode", "Tryb obrazu" },
            { "Mute", "Wycisz" },
            { "Brightness", "Jasność" },
            { "Audio", "Dźwięk" },
            { "Sources", "Źródła" },
            { "Game Mode: switch to HDMI or USB-C first", "Tryb gry: najpierw przełącz na HDMI lub USB-C" },
            { "Turning on Game Mode…", "Włączanie trybu gry…" },
            { "Turning off Game Mode…", "Wyłączanie trybu gry…" },
            { "Game Mode on", "Tryb gry włączony" },
            { "Game Mode off", "Tryb gry wyłączony" },
            { "The screen refused Game Mode for now", "Ekran na razie odrzucił tryb gry" },
            // Picture modes
            { "Dynamic", "Dynamiczny" },
            { "Standard", "Standardowy" },
            { "Eco", "Eco" },
            { "Movie", "Film" },
            { "Game", "Gra" },
            { "Automatic", "Automatycznie" },
            // Audio and Sources
            { "TV Speakers", "Głośniki TV" },
            { "Samsung screen", "Ekran Samsung" },
            { "Connected", "Połączono" },
            { "Not Connected", "Nie połączono" },
            { "Switching to the screen's speakers…", "Przełączanie na głośniki ekranu…" },
            { "Connecting to “{0}”…", "Łączenie z „{0}”…" },
            { "Sound on “{0}”", "Dźwięk: „{0}”" },
            { "“{0}” is not responding: open the case or turn on the headphones.", "„{0}” nie odpowiada: otwórz etui lub włącz słuchawki." },
            { "Console, PC, set-top box", "Konsola, komputer, dekoder" },
            { "Laptop, Mac, tablet", "Laptop, Mac, tablet" },
            // (2.0) The picture off, the remote's buttons
            { "Screen Off", "Wyłącz obraz" },
            { "The sound goes on", "Dźwięk gra dalej" },
            { "The picture goes off, the sound stays. Any button brings it back.", "Obraz zgaśnie, dźwięk zostanie. Dowolny przycisk przywraca obraz." },
            { "This screen refused to turn its picture off.", "Ten ekran odmówił wyłączenia obrazu." },
            { "This input isn't there any more.", "Tego wejścia już nie ma." },
            { "APL Overlay stopped three times: the remote's buttons are back to their own functions.", "APL Overlay zatrzymał się trzy razy: przyciski pilota odzyskały swoje funkcje." },
            { "Home Assistant isn't connected any more.", "Home Assistant nie jest już połączony." },
            { "Home Assistant did not answer.", "Home Assistant nie odpowiedział." },
            // Alexa (the panel's messages only)
            { "Alexa: {0}", "Alexa: {0}" },
            { "{0} (off)", "{0} (wyłączone)" },
        };

        /// <summary>
        /// European Portuguese ("pt-pt"). The names the Echo hears (Screen, Home, alexa|Game Mode) stay in English,
        /// as in the commands the launcher's settings show.
        /// </summary>
        private static readonly Dictionary<string, string> Portuguese = new Dictionary<string, string>
        {
            // Control Center
            { "Sleep", "Suspender" },
            { "Sleep Timer", "Desligar após" },
            { "timer|Off", "Desativado" },
            { "Settings", "Definições" },
            { "All Settings", "Todas as definições" },
            { "Game Mode", "Modo de jogo" },
            { "On", "Ativado" },
            { "Off", "Desativado" },
            { "After switching to HDMI or USB-C", "Depois de mudar para HDMI ou USB-C" },
            { "Picture Mode", "Modo de imagem" },
            { "Mute", "Sem som" },
            { "Brightness", "Brilho" },
            { "Audio", "Áudio" },
            { "Sources", "Entradas" },
            { "Game Mode: switch to HDMI or USB-C first", "Modo de jogo: mude primeiro para HDMI ou USB-C" },
            { "Turning on Game Mode…", "A ativar o Modo de jogo…" },
            { "Turning off Game Mode…", "A desativar o Modo de jogo…" },
            { "Game Mode on", "Modo de jogo ativado" },
            { "Game Mode off", "Modo de jogo desativado" },
            { "The screen refused Game Mode for now", "O ecrã recusou o Modo de jogo por agora" },
            // Picture modes
            { "Dynamic", "Dinâmico" },
            { "Standard", "Padrão" },
            { "Movie", "Filme" },
            { "Game", "Jogo" },
            { "Automatic", "Automático" },
            // Audio and Sources
            { "TV Speakers", "Altifalantes da TV" },
            { "Samsung screen", "Ecrã Samsung" },
            { "Connected", "Ligado" },
            { "Not Connected", "Não ligado" },
            { "Switching to the screen's speakers…", "A mudar para os altifalantes do ecrã…" },
            { "Connecting to “{0}”…", "A ligar a “{0}”…" },
            { "Sound on “{0}”", "Som em “{0}”" },
            { "“{0}” is not responding: open the case or turn on the headphones.", "“{0}” não responde: abra a caixa ou ligue os auscultadores." },
            { "Console, PC, set-top box", "Consola, PC, box" },
            { "Laptop, Mac, tablet", "Portátil, Mac, tablet" },
            // The remote's buttons and Screen Off
            { "Screen Off", "Apagar a imagem" },
            { "The sound goes on", "O som continua" },
            { "The picture goes off, the sound stays. Any button brings it back.", "A imagem apaga-se, o som continua. Qualquer botão a traz de volta." },
            { "This screen refused to turn its picture off.", "Este ecrã recusou apagar a imagem." },
            { "This input isn't there any more.", "Esta entrada já não existe." },
            { "APL Overlay stopped three times: the remote's buttons are back to their own functions.", "O APL Overlay parou três vezes: os botões do comando voltaram às suas próprias funções." },
            { "Home Assistant isn't connected any more.", "O Home Assistant já não está ligado." },
            { "Home Assistant did not answer.", "O Home Assistant não respondeu." },
            // Alexa (the panel's messages only)
            { "{0} (off)", "{0} (desligado)" },
        };

        /// <summary>"en", "fr", "pl" or "pt-pt".</summary>
        public static string Language
        {
            get
            {
                if (language == null) language = Load();
                return language;
            }
        }

        /// <summary>
        /// The text in the current language, English when it has no translation. A context before '|'
        /// tells apart texts that read the same in English but not in French; it is never shown.
        /// </summary>
        public static string T(string english)
        {
            string text;
            if (Language == "fr" && French.TryGetValue(english, out text)) return text;
            if (Language == "pl" && Polish.TryGetValue(english, out text)) return text;
            if (Language == "pt-pt" && Portuguese.TryGetValue(english, out text)) return text;
            int bar = english.IndexOf('|');
            return bar < 0 ? english : english.Substring(bar + 1);
        }

        /// <summary>A template such as "Sound on “{0}”", with its values filled in.</summary>
        public static string T(string english, params object[] values)
        {
            return string.Format(T(english), values);
        }

        /// <summary>The launcher's language: true when it changed. Labels follow at the next panel build.</summary>
        public static bool SetLanguage(string value)
        {
            string lang = value.StartsWith("fr", StringComparison.OrdinalIgnoreCase) ? "fr"
                        : value.StartsWith("pl", StringComparison.OrdinalIgnoreCase) ? "pl"
                        : value.StartsWith("pt-pt", StringComparison.OrdinalIgnoreCase) ? "pt-pt" : "en";
            bool changed = lang != Language;
            language = lang;
            if (changed || !stored)
            {
                try
                {
                    File.WriteAllText(SavedFile(), lang);
                    stored = true;
                }
                catch (Exception ex) { Program.Note("language: " + ex.Message); }
            }
            return changed;
        }

        private static string Load()
        {
            try
            {
                string file = SavedFile();
                if (File.Exists(file))
                {
                    string saved = File.ReadAllText(file).Trim();
                    if (saved == "fr" || saved == "pl" || saved == "pt-pt" || saved == "en")
                    {
                        stored = true;
                        return saved;
                    }
                }
            }
            catch (Exception ex) { Program.Note("language: " + ex.Message); }
            return ScreenLanguage();
        }

        /// <summary>French on a French screen ("fr_FR.UTF-8" in LANG, or a French culture), Polish on a Polish one, European Portuguese on Portugal's, else English.</summary>
        private static string ScreenLanguage()
        {
            string lang = Environment.GetEnvironmentVariable("LANG") ?? "", culture = "";
            try { culture = CultureInfo.CurrentUICulture.Name ?? ""; }
            catch (Exception) { }
            bool french = lang.StartsWith("fr", StringComparison.OrdinalIgnoreCase) || culture.StartsWith("fr", StringComparison.OrdinalIgnoreCase);
            bool polish = lang.StartsWith("pl", StringComparison.OrdinalIgnoreCase) || culture.StartsWith("pl", StringComparison.OrdinalIgnoreCase);
            bool portugal = lang.StartsWith("pt_PT", StringComparison.OrdinalIgnoreCase) || culture.StartsWith("pt-PT", StringComparison.OrdinalIgnoreCase);
            return french ? "fr" : polish ? "pl" : portugal ? "pt-pt" : "en";
        }

        private static string SavedFile()
        {
            return System.IO.Path.Combine(Application.Current.DirectoryInfo.Data, FileName);
        }
    }
}
