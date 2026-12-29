using System;

namespace APL
{
    /// <summary>
    /// (2.1) What Quiet Hours does with the volume. launcher/js/quietrules.js says it in full; the three (with the
    /// Android app's QuietRules.kt) are tried with the same cases. Nothing of the screen in here: times are milliseconds
    /// since 1970, the hours minutes of the day, volumes go from 0 to the most the screen has.
    /// </summary>
    internal static class QuietRules
    {
        private const long Known = 1767225600000L;                 // 1 January 2026: before it, the screen does not have the time yet
        private const long Hour = 3600000, Settle = 2000, Longest = 5000, AgainFrom = 700, Again = 10000;
        internal const long LookMs = 600000;

        internal sealed class Conf { public int From, Until, Max, Shift; }
        internal sealed class State { public long Win, Allowed, At, Over, First, Said; public int Vol = -1; }
        internal struct Step { public int To; public string Say; public long Wait; public bool Keep; }

        public static bool IsKnown(long t) { return t > Known; }

        private static long Moment(long t, int k, int min, int shift)
        {
            DateTime d = DateTimeOffset.FromUnixTimeMilliseconds(t + shift * 60000L).LocalDateTime.Date.AddDays(k).AddMinutes(min);
            d = DateTime.SpecifyKind(d, DateTimeKind.Unspecified);
            // The hour that does not exist, one night a year: the one after it, as the launcher's page does
            TimeZoneInfo z = TimeZoneInfo.Local;
            TimeSpan off = z.IsInvalidTime(d) ? z.GetUtcOffset(d.AddHours(-3)) : z.GetUtcOffset(d);
            return new DateTimeOffset(d, off).ToUnixTimeMilliseconds() - shift * 60000L;
        }

        /// <summary>The quiet hours t is in: start and end, or null.</summary>
        public static long[] Span(Conf c, long t)
        {
            for (int k = -1; k < 1; k++)
            {
                long s = Moment(t, k, c.From, c.Shift), e = Moment(t, c.Until <= c.From ? k + 1 : k, c.Until, c.Shift);
                if (t >= s && t < e) return new[] { s, e };
            }
            return null;
        }
        public static long Next(Conf c, long t)
        {
            long s = Moment(t, 0, c.From, c.Shift);
            return s > t ? s : Moment(t, 1, c.From, c.Shift);
        }
        public static bool IsAllowed(State st, long[] w, long t) { return st.Allowed > t && st.Allowed <= w[1] + Hour; }

        public static Step Look(Conf c, State st, long t, int vol, bool muted)
        {
            Step o = new Step { To = -1, Say = "", Wait = LookMs };
            if (!IsKnown(t)) { o.Wait = 60000; return o; }
            long[] w = Span(c, t);
            if (w == null) { st.Over = st.Said = 0; o.Wait = Math.Min(LookMs, Next(c, t) - t); return o; }
            o.Wait = Math.Min(LookMs, w[1] - t);
            if (IsAllowed(st, w, t) || vol < 0 || muted) { st.Over = 0; return o; }
            if (vol <= c.Max)
            {
                st.Over = 0;
                if (st.Win != w[0]) { st.Win = w[0]; st.At = t; o.Keep = true; }
                return o;
            }
            if (st.Win != w[0])
            {
                st.Win = w[0]; st.At = t; st.Over = 0;
                o.To = c.Max; o.Say = "start"; o.Keep = true;
                return o;
            }
            if (st.Said > 0 && t - st.Said >= AgainFrom && t - st.Said < Again)
            {
                st.Allowed = w[1]; st.At = t; st.Over = st.Said = 0;
                o.Say = "allowed"; o.Keep = true;
                return o;
            }
            if (st.Over == 0) { st.First = st.Over = t; st.Vol = vol; }
            else if (vol != st.Vol) { st.Over = t; st.Vol = vol; }
            long left = Math.Min(Settle - (t - st.Over), Longest - (t - st.First));
            if (left > 0) { o.Wait = left; return o; }
            st.Over = 0;
            o.To = c.Max; o.Say = "over";
            return o;
        }
    }
}
