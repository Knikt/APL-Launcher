/* ============================================================
   icons.js — line pictograms, in the spirit of SF Symbols.
   APL.icon("wifi", 40) -> SVG string (color = currentColor).
   ============================================================ */
(function (global) {
    "use strict";

    var P = {
        power:      '<path d="M12 3v8.5"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>',
        moon:       '<path d="M20 14.6A8.2 8.2 0 0 1 9.4 4 8.2 8.2 0 1 0 20 14.6z"/>',
        wifi:       '<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.5 12.4a9.6 9.6 0 0 1 13 0"/><path d="M8.6 15.8a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.3" r="1.3" fill="currentColor" stroke="none"/>',
        wifiOff:    '<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.5 12.4a9.6 9.6 0 0 1 13 0"/><path d="M3 3l18 18"/>',
        search:     '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.4 15.4 21 21"/>',
        source:     '<rect x="2.5" y="4" width="19" height="13" rx="2.2"/><path d="M8 21h8"/><path d="M12 7.5v6"/><path d="M9.3 10.9 12 13.6l2.7-2.7"/>',
        tv:         '<rect x="2.5" y="7.5" width="19" height="12.5" rx="2.2"/><path d="M8.5 3 12 6.5 15.5 3"/><path d="M9 22h6"/>',
        speaker:    '<path d="M3.5 9.5h3.6L11.5 6v12l-4.4-3.5H3.5z"/><path d="M15 9.2a4 4 0 0 1 0 5.6"/><path d="M17.6 6.6a7.6 7.6 0 0 1 0 10.8"/>',
        speakerMute:'<path d="M3.5 9.5h3.6L11.5 6v12l-4.4-3.5H3.5z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
        timer:      '<circle cx="12" cy="13.5" r="7.8"/><path d="M12 9.5v4l2.6 2.6"/><path d="M9.5 2.8h5"/>',
        photo:      '<rect x="3" y="5" width="18" height="14" rx="2.2"/><path d="M3.5 16.5 8.5 11.5l4 4 3-3 5 5"/><circle cx="16" cy="9.3" r="1.5"/>',
        access:     '<circle cx="12" cy="4.6" r="1.9"/><path d="M4.5 8.6 12 10l7.5-1.4"/><path d="M12 10v5"/><path d="M8.8 21 12 15l3.2 6"/>',
        gear:       '<circle cx="12" cy="12" r="3.1"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M5.4 18.6l1.8-1.8M16.8 7.2l1.8-1.8"/><circle cx="12" cy="12" r="6.6"/>',
        person:     '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
        headphones: '<path d="M4 15.5V12a8 8 0 0 1 16 0v3.5"/><rect x="3" y="14" width="4.6" height="6.6" rx="1.7"/><rect x="16.4" y="14" width="4.6" height="6.6" rx="1.7"/>',
        airplayAudio: '<path d="M7 15.6a7 7 0 1 1 10 0"/><path d="M9.5 13.1a3.5 3.5 0 1 1 5 0"/><path d="M12 15.2l3.6 5H8.4z" fill="currentColor" stroke-linejoin="round"/>',
        usbc:       '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M8 12h8"/>',
        plus:       '<path d="M12 5v14M5 12h14"/>',
        minus:      '<path d="M5 12h14"/>',
        grid:       '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
        eyeOff:     '<path d="M2.5 12s3.5-6.5 9.5-6.5c1.6 0 3 .4 4.3 1.1M21.5 12s-1.3 2.4-3.7 4.3M14.3 17.9c-.7.2-1.5.3-2.3.3-6 0-9.5-6.2-9.5-6.2"/><path d="M9.6 9.7a3.2 3.2 0 0 0 4.6 4.5"/><path d="M3.5 3.5l17 17"/>',
        trash:      '<path d="M4 6.5h16"/><path d="M9.5 6.5V4.5h5v2"/><path d="M6 6.5l1 13.2a1.5 1.5 0 0 0 1.5 1.3h7a1.5 1.5 0 0 0 1.5-1.3l1-13.2"/><path d="M10 10.5v6.5M14 10.5v6.5"/>',
        arrows:     '<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
        display:    '<rect x="2.5" y="4" width="19" height="13" rx="2.2"/><path d="M8 21h8M12 17v4"/>',
        airplay:    '<path d="M6 17H4.5a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2H18"/><path d="M12 14.5 17 21H7z"/>',
        phone:      '<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.5 18.6h3"/>',     // (1.3.16) From Your Phone
        pencil:     '<path d="M4 20l1.1-4.3L16.3 4.5a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L8.3 18.9z"/><path d="M14.2 6.6l3.2 3.2"/>',     // (2.0) Rename
        remote:     '<rect x="8" y="2.5" width="8" height="19" rx="4"/><circle cx="12" cy="7.2" r="1.7"/><path d="M12 12.2v.01M12 15.2v.01M12 18.2v.01"/>',
        apps:       '<rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/>',
        globe:      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
        sliders:    '<path d="M4 6h9.5M18.5 6H20M4 12h3.5M12.5 12H20M4 18h11.5M20 18h0"/><circle cx="16" cy="6" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="18" r="2.2"/>',
        info:       '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r="1.1" fill="currentColor" stroke="none"/>',
        shield:     '<path d="M12 3 20 6v6c0 5-3.6 8-8 9-4.4-1-8-4-8-9V6z"/>',
        bluetooth:  '<path d="M7 7.5 17 16.5l-5 4.5V3l5 4.5L7 16.5"/>',
        sound:      '<path d="M3 10v4M7 7v10M11 4v16M15 8v8M19 11v2"/>',
        sparkle:    '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
        update:     '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>',
        lock:       '<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
        mic:        '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
        leaf:       '<path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14z"/><path d="M5 19 13 11"/>',
        reset:      '<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v5h5"/>',
        gamepad:    '<path d="M7 8h10a4.5 4.5 0 0 1 4.3 5.8l-1.1 3.6a2 2 0 0 1-3.4.7L14.6 16H9.4l-2.2 2.1a2 2 0 0 1-3.4-.7l-1.1-3.6A4.5 4.5 0 0 1 7 8z"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="16" cy="11.5" r=".9" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13.3" r=".9" fill="currentColor" stroke="none"/>',
        sun:        '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
        eye:        '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
        /* Weather (weather.js): one cloud, drawn from three arcs, in each */
        cloud:      '<path d="M7 18.5h10.2a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.8 1.2A3.2 3.2 0 0 0 7 18.5z"/>',
        cloudSun:   '<path d="M8 2.8v1.4M2.8 8h1.4M4.3 4.3l1 1M11.7 4.3l-1 1"/><path d="M5.6 10.6a3 3 0 0 1 5.3-3.6"/><path d="M9.5 20h8a3.3 3.3 0 0 0 .3-6.6 4.9 4.9 0 0 0-9.4 1A2.8 2.8 0 0 0 9.5 20z"/>',
        rain:       '<path d="M7 15h10.2a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.8 1.2A3.2 3.2 0 0 0 7 15z"/><path d="M8.5 18l-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5"/>',
        snow:       '<path d="M7 15h10.2a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.8 1.2A3.2 3.2 0 0 0 7 15z"/><circle cx="8.5" cy="19" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="20.6" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="19" r="1" fill="currentColor" stroke="none"/>',
        storm:      '<path d="M7 15h10.2a3.8 3.8 0 0 0 .3-7.6 5.6 5.6 0 0 0-10.8 1.2A3.2 3.2 0 0 0 7 15z"/><path d="M12.8 15.5l-2.2 3.4h3l-2.2 3.4"/>',
        /* Today (today.js) */
        today:      '<rect x="3" y="3" width="18" height="8" rx="2.2"/><rect x="3" y="14" width="7.5" height="7" rx="2"/><rect x="13.5" y="14" width="7.5" height="7" rx="2"/>',
        calendar:   '<rect x="3.5" y="5" width="17" height="15.5" rx="2.6"/><path d="M3.5 10h17M8 2.8V6M16 2.8V6"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" stroke-width="2.4"/>',
        sport:      '<circle cx="12" cy="12" r="9"/><path d="M12 7.6l4.2 3-1.6 5H9.4l-1.6-5z"/><path d="M12 7.6V3M16.2 10.6l4.4-1.4M14.6 15.6l2.7 3.7M9.4 15.6l-2.7 3.7M7.8 10.6 3.4 9.2"/>',
        news:       '<path d="M4 4.5h12.5v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2z"/><path d="M16.5 9H20v9.5a1.8 1.8 0 0 1-3.5 0"/><path d="M7 8.2h6.5M7 12h6.5M7 15.8h4"/>',
        house:      '<path d="M3.5 11.2 12 4l8.5 7.2"/><path d="M5.8 9.6V19a1.2 1.2 0 0 0 1.2 1.2h10a1.2 1.2 0 0 0 1.2-1.2V9.6"/><path d="M9.8 20v-5.4h4.4V20"/>',
        flag:       '<path d="M5.5 21V4"/><path d="M5.5 4.8c4-2.2 7.2 2 13 .2v8.8c-5.8 1.8-9-2.4-13-.2"/>',
        sunrise:    '<path d="M3 18.5h18M6.4 15a5.7 5.7 0 0 1 11.2 0"/><path d="M12 9V3.5M9.6 5.8 12 3.4l2.4 2.4M4.6 9.8l1.3 1.1M19.4 9.8l-1.3 1.1"/>',
        sunset:     '<path d="M3 18.5h18M6.4 15a5.7 5.7 0 0 1 11.2 0"/><path d="M12 3.4v5.5M9.6 6.6 12 9l2.4-2.4M4.6 9.8l1.3 1.1M19.4 9.8l-1.3 1.1"/>',
        drop:       '<path d="M12 3.2c3.4 4 5.8 7 5.8 10.3a5.8 5.8 0 0 1-11.6 0C6.2 10.2 8.6 7.2 12 3.2z"/>',
        wind:       '<path d="M3 9h10.5a2.6 2.6 0 1 0-2.5-3.3M3 13h15a2.7 2.7 0 1 1-2.6 3.4M3 17h7.5a2.1 2.1 0 1 1-2 2.7"/>',
        thermo:     '<path d="M9.5 14.2V5.5a2.5 2.5 0 0 1 5 0v8.7a4.3 4.3 0 1 1-5 0z"/><path d="M12 9.5v8"/>',
        bulb:       '<path d="M9 17.5h6M10 20.8h4"/><path d="M8.8 14.6a6 6 0 1 1 6.4 0c-.5.4-.7.9-.7 1.5v1.4h-5v-1.4c0-.6-.2-1.1-.7-1.5z"/>',
        clock:      '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.4 2"/>',
        playNext:   '<path d="M5 5.4v13.2l9-6.6z"/><path d="M18.5 5.4v13.2"/>',
        fan:        '<circle cx="12" cy="12" r="1.8"/><path d="M12 10.2c-1.5-3-1-6.7 1.7-6.7 2.9 0 2.8 4.3-.4 7M13.8 12c3-1.5 6.7-1 6.7 1.7 0 2.9-4.3 2.8-7-.4M12 13.8c1.5 3 1 6.7-1.7 6.7-2.9 0-2.8-4.3.4-7M10.2 12c-3 1.5-6.7 1-6.7-1.7 0-2.9 4.3-2.8 7 .4"/>',
        fog:        '<path d="M4 8.5h16M6.5 12.5h11M4 16.5h16"/>',
        split:      '<rect x="2.5" y="5" width="19" height="14" rx="2.2"/><path d="M12 5v14"/>',
        folder:     '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
        mouse:      '<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 3v6"/>',
        // (2.0) filled, as SF Symbols' play.fill (the same two as Phone Music's)
        play:       '<path d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.4-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7z" fill="currentColor"/>',
        pause:      '<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/>',
        bell:       '<path d="M12 3a6 6 0 0 0-6 6c0 5-2 6.5-2 7.5h16c0-1-2-2.5-2-7.5a6 6 0 0 0-6-6z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
        trophy:     '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 5.5H4a3 3 0 0 0 3 4M17 5.5h3a3 3 0 0 1-3 4M12 14v3.5M8.5 20.5h7M9.5 20.5a2.5 2.5 0 0 1 5 0"/>',
        music:      '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
        // (2.0) Phone Music (nowplaying.js): filled, as SF Symbols' play.fill
        play:       '<path d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.4-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7z" fill="currentColor"/>',
        pause:      '<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/>',
        next:       '<path d="M3 6.2v11.6L10.5 12zM10.5 6.2v11.6L18 12z" fill="currentColor"/><path d="M20 6v12"/>',
        prev:       '<path d="M21 6.2v11.6L13.5 12zM13.5 6.2v11.6L6 12z" fill="currentColor"/><path d="M4 6v12"/>',
        // (2.0) Home Alerts (homealerts.js), and what an automation can ask for
        bell:       '<path d="M12 3a6 6 0 0 0-6 6c0 5-1.6 6.6-2.4 7.6h16.8C19.6 15.6 18 14 18 9a6 6 0 0 0-6-6z"/><path d="M9.8 19.6a2.3 2.3 0 0 0 4.4 0"/>',
        door:       '<path d="M6 21V4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21"/><path d="M3.5 21h17"/><circle cx="14.6" cy="12.2" r="1.1" fill="currentColor" stroke="none"/>',
        washer:     '<rect x="4" y="3" width="16" height="18" rx="2.2"/><path d="M4 7.5h16"/><circle cx="12" cy="14" r="4"/><path d="M9.2 14.6c1.9-1.2 3.7 1.2 5.6 0"/><path d="M7 5.3h2.5"/>',
        home:       '<path d="M3.5 11.5 12 4l8.5 7.5"/><path d="M5.8 9.8V19a1.2 1.2 0 0 0 1.2 1.2h10a1.2 1.2 0 0 0 1.2-1.2V9.8"/><path d="M10 20v-5.5h4V20"/>',
        volumeUp:   '<path d="M3.5 9.5h3.6L11.5 6v12l-4.4-3.5H3.5z"/><path d="M15 12h6M18 9v6"/>',
        volumeDown: '<path d="M3.5 9.5h3.6L11.5 6v12l-4.4-3.5H3.5z"/><path d="M15 12h6"/>',
        help:       '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.2-2.5 3.8"/><circle cx="12" cy="17.2" r="1" fill="currentColor" stroke="none"/>',
        chevron:    '<path d="M9 5l7 7-7 7"/>',
        external:   '<path d="M9 5h10v10"/><path d="M19 5 7.5 16.5"/><path d="M5 9v10h10"/>',
        check:      '<path d="M5 12.5l4.5 4.5L19 7"/>',
        hdmi:       '<path d="M3 8h18v5l-3 3H6l-3-3z"/><path d="M7 11h10"/>',
        /* (2.0) Rename, and the picture off with the sound on. No comment at the end of these lines: make-overlay.sh
           reads them to give APL Overlay its icons */
        pencil:     '<path d="M4 20l1.1-4.7L15.9 4.5a1.9 1.9 0 0 1 2.7 0l.9.9a1.9 1.9 0 0 1 0 2.7L8.7 18.9z"/><path d="M13.8 6.6l3.6 3.6"/>',
        house:      '<path d="M3.5 11.2L12 4l8.5 7.2"/><path d="M5.8 9.6V19a1.4 1.4 0 0 0 1.4 1.4h9.6a1.4 1.4 0 0 0 1.4-1.4V9.6"/><path d="M10 20.2v-5.4h4v5.4"/>',
        screenOff:  '<path d="M7 4h12.3a2.2 2.2 0 0 1 2.2 2.2v8.6c0 .7-.3 1.3-.8 1.7M16.5 17H4.7a2.2 2.2 0 0 1-2.2-2.2V6.2c0-.6.2-1.1.6-1.5"/><path d="M8 21h8M12 17v4"/><path d="M3.5 3l16.5 16.5"/>'
    };

    function icon(name, size, strokeWidth) {
        var s = size || 24;
        return '<svg class="ico" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
               (strokeWidth || 1.8) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || P.info) + '</svg>';
    }

    /* Apple's "Settings" icon (metal gear on gray), redrawn as vectors:
       sharp at every size, with no image file. */
    var artN = 0;
    function cogPath(n, rTip, rRoot, rHole) {
        var d = "", pitch = 2 * Math.PI / n, hr = pitch * (n > 20 ? 0.29 : 0.25), ht = pitch * (n > 20 ? 0.19 : 0.16);
        function pt(r, a) { return (r * Math.sin(a)).toFixed(2) + " " + (-r * Math.cos(a)).toFixed(2); }
        for (var i = 0; i < n; i++) {
            var t = i * pitch;
            d += (i ? "L" : "M") + pt(rRoot, t - hr) + "L" + pt(rTip, t - ht) + "L" + pt(rTip, t + ht) + "L" + pt(rRoot, t + hr);
        }
        d += "Z";
        if (rHole) d += "M0 " + (-rHole) + "A" + rHole + " " + rHole + " 0 1 0 0 " + rHole + "A" + rHole + " " + rHole + " 0 1 0 0 " + (-rHole) + "Z";
        return d;
    }
    function ring(r1, r2) {
        return "M0 " + (-r1) + "A" + r1 + " " + r1 + " 0 1 1 0 " + r1 + "A" + r1 + " " + r1 + " 0 1 1 0 " + (-r1) + "Z" +
               "M0 " + (-r2) + "A" + r2 + " " + r2 + " 0 1 0 0 " + r2 + "A" + r2 + " " + r2 + " 0 1 0 0 " + (-r2) + "Z";
    }
    function settingsArt(size) {
        var k = "aplg" + (++artN), spokes = "";
        for (var i = 0; i < 6; i++) {
            spokes += '<rect x="-2.6" y="-19" width="5.2" height="10" transform="rotate(' + (i * 60) + ')"/>';
        }
        return '<svg class="settings-art" width="' + size + '" height="' + size + '" viewBox="-50 -50 100 100" aria-hidden="true">' +
            '<defs>' +
              '<linearGradient id="' + k + 'o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#727278"/><stop offset="1" stop-color="#3a3a3e"/></linearGradient>' +
              '<linearGradient id="' + k + 'l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ededf1"/><stop offset="1" stop-color="#b9b9c0"/></linearGradient>' +
              '<linearGradient id="' + k + 'w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d5d63"/><stop offset="1" stop-color="#2e2e32"/></linearGradient>' +
            '</defs>' +
            '<circle r="39" fill="url(#' + k + 'l)"/>' +
            // outer ring with fine teeth
            '<path fill="url(#' + k + 'o)" fill-rule="evenodd" d="' + cogPath(48, 46.5, 42.8, 38.6) + '"/>' +
            // inner gear with large teeth, open in the middle
            '<path fill="url(#' + k + 'w)" fill-rule="evenodd" d="' + cogPath(12, 34, 28.6, 18.4) + '"/>' +
            // hub joined by six spokes
            '<g fill="url(#' + k + 'w)">' + spokes + '<circle r="10.6"/></g>' +
            '<circle r="5.4" fill="url(#' + k + 'l)"/>' +
            '</svg>';
    }

    global.APL = global.APL || {};
    global.APL.icon = icon;
    global.APL.settingsArt = settingsArt;
})(window);
