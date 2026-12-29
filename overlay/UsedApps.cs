using System;
using System.Collections.Generic;
using System.Globalization;

namespace APL
{
    /// <summary>
    /// (2.1) My Subscriptions (launcher/js/subscriptions.js) counts the apps the launcher opens; one opened by voice or
    /// with a button of the remote is only seen here. The day and the app, once each, go with the next request to the
    /// launcher (apl_used, "2026-12-29 app,2026-12-30 app"): nothing is opened or asked for it. The launcher adds a day
    /// only when it counted nothing that day, so an app it opened itself stays counted once. Nothing leaves the screen.
    /// </summary>
    internal sealed class UsedApps
    {
        private const string FileName = "used-apps";
        private const int Max = 60;

        private readonly Func<string, string> read;
        private readonly Action<string, string> write;
        private readonly List<string> seen = new List<string>();

        public UsedApps(Func<string, string> read, Action<string, string> write)
        {
            this.read = read;
            this.write = write;
            foreach (string line in read(FileName).Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries))
                if (seen.Count < Max) seen.Add(line);
        }

        /// <summary>An app of the Home Screen has been in front for a while (Buttons.cs, KeepLastApp).</summary>
        public void Note(string app)
        {
            DateTime now = DateTime.Now;
            if (now.Year < 2026 || string.IsNullOrEmpty(app) || app.IndexOfAny(new[] { ',', ' ' }) >= 0) return;     // no date yet
            string line = now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + " " + app;
            if (seen.Contains(line)) return;
            seen.Add(line);
            if (seen.Count > Max) seen.RemoveAt(0);
            write(FileName, string.Join(",", seen));
        }

        /// <summary>What the launcher doesn't know yet; it is told once.</summary>
        public string Take()
        {
            string all = string.Join(",", seen);
            seen.Clear();
            write(FileName, "");
            return all;
        }
    }
}
