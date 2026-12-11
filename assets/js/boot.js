/* Runs before styles paint: language and JS capability flags. */
(function () {
    "use strict";

    var root = document.documentElement;
    root.classList.remove("no-js");
    root.classList.add("js");

    var lang = "en";
    try {
        var stored = window.localStorage.getItem("gblock:lang");
        if (stored === "ru" || stored === "en") {
            lang = stored;
        } else if ((navigator.language || "").toLowerCase().indexOf("ru") === 0) {
            lang = "ru";
        }
    } catch (error) {
        /* Storage can be unavailable in private contexts. */
    }

    root.lang = lang;
    root.setAttribute("data-lang", lang);
    window.GB_BOOT_LANG = lang;
})();
