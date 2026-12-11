/* GBlock — application behaviour, bilingual UI and page interactions. */
(function () {
    "use strict";

    var doc = document;
    var root = doc.documentElement;
    var body = doc.body;
    var I18N = window.GB_I18N || { en: {}, ru: {} };
    var STORE_LANG = "gblock:lang";
    var STORE_COOKIE = "gblock:cookies";
    var lang = window.GB_BOOT_LANG || root.getAttribute("data-lang") || "en";
    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var finePointer = window.matchMedia("(pointer: fine)").matches;

    var state = {
        lastFocus: null,
        insideTimer: null,
        insideUserPaused: false,
        insideHoverPaused: false,
        legalId: null,
        projectsRendered: false
    };

    function $(selector, context) {
        return (context || doc).querySelector(selector);
    }

    function $$(selector, context) {
        return Array.prototype.slice.call((context || doc).querySelectorAll(selector));
    }

    function lookup(code, key) {
        var dictionary = I18N[code] || {};
        return Object.prototype.hasOwnProperty.call(dictionary, key) ? dictionary[key] : null;
    }

    function t(key, fallback) {
        var value = lookup(lang, key);
        if (value !== null && value !== undefined) return value;
        value = lookup("en", key);
        if (value !== null && value !== undefined) return value;
        return fallback === undefined ? key : fallback;
    }

    function escapeHTML(value) {
        return String(value === undefined || value === null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function pluralize(count, one, few, many) {
        var n = Math.abs(count);
        if (lang === "ru") {
            if (n % 10 === 1 && n % 100 !== 11) return one;
            if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) return few;
            return many;
        }
        return n === 1 ? one : few;
    }

    function projectWord(count) {
        return pluralize(
            count,
            t("count.projectOne", "project"),
            t("count.projectFew", "projects"),
            t("count.projectMany", "projects")
        );
    }

    function questionWord(count) {
        return pluralize(
            count,
            t("count.questionOne", "question"),
            t("count.questionFew", "questions"),
            t("count.questionMany", "questions")
        );
    }

    function store(key, value) {
        try {
            window.localStorage.setItem(key, value);
        } catch (error) {
            /* Storage can be unavailable. */
        }
    }

    function readStore(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (error) {
            return null;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Language                                                            */
    /* ------------------------------------------------------------------ */

    function captureDefaults() {
        $$("[data-i18n]").forEach(function (element) {
            if (element.dataset.enText === undefined) element.dataset.enText = element.textContent;
        });
        $$("[data-i18n-html]").forEach(function (element) {
            if (element.dataset.enHtml === undefined) element.dataset.enHtml = element.innerHTML;
        });
        $$("[data-i18n-placeholder]").forEach(function (element) {
            if (element.dataset.enPlaceholder === undefined) {
                element.dataset.enPlaceholder = element.getAttribute("placeholder") || "";
            }
        });
        $$("[data-i18n-aria]").forEach(function (element) {
            if (element.dataset.enAria === undefined) {
                element.dataset.enAria = element.getAttribute("aria-label") || "";
            }
        });
        $$("[data-i18n-title]").forEach(function (element) {
            if (element.dataset.enTitle === undefined) {
                element.dataset.enTitle = element.getAttribute("title") || "";
            }
        });
    }

    function translatedValue(code, key) {
        return lookup(code, key);
    }

    function applyLanguage(next, options) {
        options = options || {};
        if (next !== "ru" && next !== "en") next = "en";
        if (!options.force && next === lang && !options.initial) {
            return;
        }

        var update = function () {
            lang = next;
            root.lang = lang;
            root.setAttribute("data-lang", lang);

            $$("[data-i18n]").forEach(function (element) {
                var key = element.dataset.i18n;
                var value = translatedValue(lang, key);
                if (value !== null && value !== undefined) {
                    element.textContent = value;
                } else if (element.dataset.enText !== undefined) {
                    element.textContent = element.dataset.enText;
                }
            });

            $$("[data-i18n-html]").forEach(function (element) {
                var key = element.dataset.i18nHtml;
                var value = translatedValue(lang, key);
                if (value !== null && value !== undefined) {
                    element.innerHTML = value;
                } else if (element.dataset.enHtml !== undefined) {
                    element.innerHTML = element.dataset.enHtml;
                }
            });

            $$("[data-i18n-placeholder]").forEach(function (element) {
                var key = element.dataset.i18nPlaceholder;
                var value = translatedValue(lang, key);
                element.setAttribute(
                    "placeholder",
                    value !== null && value !== undefined ? value : element.dataset.enPlaceholder || ""
                );
            });

            $$("[data-i18n-aria]").forEach(function (element) {
                var key = element.dataset.i18nAria;
                var value = translatedValue(lang, key);
                element.setAttribute(
                    "aria-label",
                    value !== null && value !== undefined ? value : element.dataset.enAria || ""
                );
            });

            $$("[data-i18n-title]").forEach(function (element) {
                var key = element.dataset.i18nTitle;
                var value = translatedValue(lang, key);
                element.setAttribute(
                    "title",
                    value !== null && value !== undefined ? value : element.dataset.enTitle || ""
                );
            });

            var titleKey = body.dataset.titleKey;
            var descriptionKey = body.dataset.descKey;
            if (titleKey) {
                var title = t(titleKey, doc.title);
                doc.title = title;
                setMeta("og:title", title);
                setMeta("twitter:title", title);
            }
            if (descriptionKey) {
                var description = t(descriptionKey, "");
                setMetaName("description", description);
                setMeta("og:description", description);
                setMeta("twitter:description", description);
            }

            $$("[data-lang-btn]").forEach(function (button) {
                var pressed = button.dataset.langBtn === lang;
                button.setAttribute("aria-pressed", pressed ? "true" : "false");
                button.classList.toggle("is-active", pressed);
            });
            $$(".lang-switch").forEach(function (switcher) {
                switcher.setAttribute("data-active", lang);
            });

            store(STORE_LANG, lang);
            refreshDynamic();
            doc.dispatchEvent(new CustomEvent("gblock:language", { detail: { lang: lang } }));
        };

        if (options.animate && !reducedMotion && doc.startViewTransition) {
            doc.startViewTransition(update);
        } else {
            update();
        }

        if (options.animate && !reducedMotion) {
            body.classList.add("is-lang-swapping");
            window.setTimeout(function () {
                body.classList.remove("is-lang-swapping");
            }, 420);
        }
    }

    function setMeta(property, content) {
        var element = doc.querySelector('meta[property="' + property + '"]');
        if (element) element.setAttribute("content", content);
    }

    function setMetaName(name, content) {
        var element = doc.querySelector('meta[name="' + name + '"]');
        if (element) element.setAttribute("content", content);
    }

    function refreshDynamic() {
        if (state.projectsRendered) renderProjects();
        if (state.legalId) renderLegal(state.legalId, { scroll: false });
        if ($("[data-scoring-lab]")) updateScoringLab();
        if ($("[data-control-tiers]")) updateControl($("[data-control-tiers] .is-active"));
        filterFAQ();
        updateProjectCountLabel();
        updateFAQQA();
        updateInsidePauseLabel();
    }

    /* ------------------------------------------------------------------ */
    /* Header, menu, page transitions                                      */
    /* ------------------------------------------------------------------ */

    function initHeader() {
        var header = $("#siteHeader");
        var toggle = $("#menuToggle");
        var menu = $("#mobileMenu");
        var progress = $("#scrollProgress");
        var toTop = $("#toTop");

        if (header) {
            var onScroll = function () {
                var top = window.scrollY || window.pageYOffset;
                header.classList.toggle("is-scrolled", top > 16);
                if (progress) {
                    var height = Math.max(1, doc.documentElement.scrollHeight - window.innerHeight);
                    progress.style.transform = "scaleX(" + clamp(top / height, 0, 1) + ")";
                }
                if (toTop) toTop.hidden = top < 560;
            };
            window.addEventListener("scroll", onScroll, { passive: true });
            onScroll();
        }

        if (toTop) {
            toTop.addEventListener("click", function () {
                window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
            });
        }

        var page = body.dataset.page;
        $$("[data-nav]").forEach(function (link) {
            var active = link.dataset.nav === page;
            link.classList.toggle("is-active", active);
            if (active) link.setAttribute("aria-current", "page");
        });

        $$("[data-lang-btn]").forEach(function (button) {
            button.addEventListener("click", function () {
                applyLanguage(button.dataset.langBtn, { animate: true });
            });
        });

        if (!toggle || !menu) return;

        var panel = $(".mobile-menu__panel", menu);

        var closeMenu = function (restoreFocus) {
            toggle.setAttribute("aria-expanded", "false");
            menu.classList.remove("is-open");
            menu.setAttribute("aria-hidden", "true");
            body.classList.remove("menu-open");
            if (restoreFocus !== false && state.lastFocus) state.lastFocus.focus();
        };

        var openMenu = function () {
            state.lastFocus = doc.activeElement;
            toggle.setAttribute("aria-expanded", "true");
            menu.classList.add("is-open");
            menu.setAttribute("aria-hidden", "false");
            body.classList.add("menu-open");
            window.setTimeout(function () {
                var close = menu.querySelector("[data-menu-close]");
                if (close) close.focus();
            }, 80);
        };

        toggle.addEventListener("click", function () {
            if (menu.classList.contains("is-open")) closeMenu();
            else openMenu();
        });

        $$("[data-menu-close]", menu).forEach(function (element) {
            element.addEventListener("click", function () {
                closeMenu(false);
            });
        });

        menu.addEventListener("keydown", function (event) {
            if (event.key === "Escape") {
                closeMenu();
                return;
            }
            if (event.key !== "Tab") return;
            var focusable = $$(
                'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
                panel
            ).filter(function (element) {
                return element.offsetParent !== null;
            });
            if (!focusable.length) return;
            var first = focusable[0];
            var last = focusable[focusable.length - 1];
            if (event.shiftKey && doc.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && doc.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });

        window.addEventListener("resize", function () {
            if (window.innerWidth > 1024 && menu.classList.contains("is-open")) closeMenu(false);
        });
    }

    function initPageTransitions() {
        var overlay = $("#pageTransition");
        if (!overlay) return;

        var isModified = function (event) {
            return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
        };

        doc.addEventListener("click", function (event) {
            var link = event.target.closest("a[href]");
            if (!link || isModified(event)) return;
            if (link.target && link.target !== "_self") return;
            if (link.hasAttribute("download")) return;
            if (link.dataset.noTransition === "true") return;

            var href = link.getAttribute("href");
            if (!href || href.charAt(0) === "#") return;
            if (/^(mailto:|tel:|sms:|javascript:)/i.test(href)) return;

            var url;
            try {
                url = new URL(link.href, window.location.href);
            } catch (error) {
                return;
            }
            if (url.origin !== window.location.origin) return;
            if (url.pathname === window.location.pathname && (url.hash || url.search === window.location.search)) {
                if (!url.hash) return;
                if (url.hash === window.location.hash) return;
            }

            event.preventDefault();
            body.classList.add("is-leaving");
            overlay.classList.add("is-active");
            overlay.setAttribute("aria-hidden", "false");
            var target = url.href;
            window.setTimeout(function () {
                window.location.href = target;
            }, reducedMotion ? 40 : 260);
        });

        window.addEventListener("pageshow", function (event) {
            if (event.persisted) {
                body.classList.remove("is-leaving");
                overlay.classList.remove("is-active");
                overlay.setAttribute("aria-hidden", "true");
            }
        });
    }

    function initSpotlight() {
        var spot = $("#spotlight");
        if (!spot || !finePointer || reducedMotion) return;
        var raf = null;
        var pointer = { x: 0, y: 0 };
        var draw = function () {
            raf = null;
            spot.style.setProperty("--spot-x", pointer.x + "px");
            spot.style.setProperty("--spot-y", pointer.y + "px");
        };
        window.addEventListener(
            "pointermove",
            function (event) {
                pointer.x = event.clientX;
                pointer.y = event.clientY;
                spot.classList.add("is-visible");
                if (!raf) raf = requestAnimationFrame(draw);
            },
            { passive: true }
        );
        doc.addEventListener("mouseleave", function () {
            spot.classList.remove("is-visible");
        });
    }

    /* ------------------------------------------------------------------ */
    /* Reveal, counters, tilt                                              */
    /* ------------------------------------------------------------------ */

    function initReveal() {
        var elements = $$("[data-reveal]");
        if (!elements.length) return;

        if (reducedMotion || !("IntersectionObserver" in window)) {
            elements.forEach(function (element) {
                element.classList.add("is-visible");
            });
            return;
        }

        var observer = new IntersectionObserver(
            function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("is-visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.08, rootMargin: "0px 0px -6% 0px" }
        );
        elements.forEach(function (element) {
            observer.observe(element);
        });
    }

    function animateCount(element) {
        var target = Number(element.dataset.count);
        if (!Number.isFinite(target)) return;
        if (reducedMotion) {
            element.textContent = String(target);
            return;
        }
        var start = performance.now();
        var duration = 1050;
        var tick = function (now) {
            var progress = clamp((now - start) / duration, 0, 1);
            var eased = 1 - Math.pow(1 - progress, 3);
            element.textContent = String(Math.round(target * eased));
            if (progress < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    function initCounters() {
        var elements = $$("[data-count]");
        if (!elements.length) return;
        elements.forEach(function (element) {
            element.textContent = "0";
        });
        if (reducedMotion || !("IntersectionObserver" in window)) {
            elements.forEach(function (element) {
                element.textContent = element.dataset.count;
            });
            return;
        }
        var observer = new IntersectionObserver(
            function (entries) {
                entries.forEach(function (entry) {
                    if (!entry.isIntersecting) return;
                    animateCount(entry.target);
                    observer.unobserve(entry.target);
                });
            },
            { threshold: 0.4 }
        );
        elements.forEach(function (element) {
            observer.observe(element);
        });
    }

    function initTilt() {
        if (!finePointer || reducedMotion) return;
        $$("[data-tilt]").forEach(function (element) {
            var strength = Number(element.dataset.tiltStrength || 6);
            var reset = function () {
                element.style.setProperty("--tilt-x", "0deg");
                element.style.setProperty("--tilt-y", "0deg");
                element.style.setProperty("--parallax-x", "0px");
                element.style.setProperty("--parallax-y", "0px");
            };
            element.addEventListener(
                "pointermove",
                function (event) {
                    var rect = element.getBoundingClientRect();
                    var x = (event.clientX - rect.left) / rect.width - 0.5;
                    var y = (event.clientY - rect.top) / rect.height - 0.5;
                    element.style.setProperty("--tilt-y", (x * strength).toFixed(2) + "deg");
                    element.style.setProperty("--tilt-x", (-y * strength).toFixed(2) + "deg");
                    element.style.setProperty("--parallax-x", (x * 14).toFixed(1) + "px");
                    element.style.setProperty("--parallax-y", (y * 14).toFixed(1) + "px");
                },
                { passive: true }
            );
            element.addEventListener("pointerleave", reset);
            reset();
        });
    }

    /* ------------------------------------------------------------------ */
    /* Tabs and inside auto-rotation                                       */
    /* ------------------------------------------------------------------ */

    function activateTab(scope, index, options) {
        options = options || {};
        var buttons = $$('[role="tab"]', scope);
        var panels = $$('[role="tabpanel"]', scope);
        if (!buttons[index] || !panels[index]) return;
        buttons.forEach(function (button, i) {
            var active = i === index;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-selected", active ? "true" : "false");
            button.setAttribute("tabindex", active ? "0" : "-1");
            if (panels[i]) {
                panels[i].classList.toggle("is-active", active);
                panels[i].hidden = !active;
            }
        });
        if (options.focus) buttons[index].focus();
    }

    function initTabs() {
        $$("[data-tabs]").forEach(function (scope) {
            var buttons = $$('[role="tab"]', scope);
            if (!buttons.length) return;

            buttons.forEach(function (button, index) {
                button.addEventListener("click", function () {
                    activateTab(scope, index);
                    scope.dispatchEvent(new CustomEvent("gblock:tab", { detail: { index: index } }));
                });
                button.addEventListener("keydown", function (event) {
                    var target = null;
                    if (event.key === "ArrowRight" || event.key === "ArrowDown") target = (index + 1) % buttons.length;
                    if (event.key === "ArrowLeft" || event.key === "ArrowUp") target = (index - 1 + buttons.length) % buttons.length;
                    if (event.key === "Home") target = 0;
                    if (event.key === "End") target = buttons.length - 1;
                    if (target === null) return;
                    event.preventDefault();
                    activateTab(scope, target, { focus: true });
                });
            });
        });

        var inside = $('[data-tabs="inside"]');
        if (!inside) return;

        var pauseButton = $("[data-inside-pause]", inside);
        var stage = inside;

        var restart = function () {
            if (state.insideTimer) window.clearInterval(state.insideTimer);
            if (reducedMotion) return;
            state.insideTimer = window.setInterval(function () {
                if (state.insideUserPaused || state.insideHoverPaused || doc.hidden) return;
                var buttons = $$('[role="tab"]', inside);
                var activeIndex = buttons.findIndex(function (button) {
                    return button.getAttribute("aria-selected") === "true";
                });
                if (activeIndex === -1) return;
                activateTab(inside, (activeIndex + 1) % buttons.length);
            }, 7600);
        };

        if (pauseButton) {
            pauseButton.addEventListener("click", function () {
                state.insideUserPaused = !state.insideUserPaused;
                pauseButton.setAttribute("aria-pressed", state.insideUserPaused ? "true" : "false");
                pauseButton.classList.toggle("is-paused", state.insideUserPaused);
                updateInsidePauseLabel();
            });
        }

        inside.addEventListener("pointerenter", function () {
            state.insideHoverPaused = true;
        });
        inside.addEventListener("pointerleave", function () {
            state.insideHoverPaused = false;
        });
        inside.addEventListener("focusin", function () {
            state.insideHoverPaused = true;
        });
        inside.addEventListener("focusout", function () {
            state.insideHoverPaused = false;
        });
        inside.addEventListener("gblock:tab", restart);

        restart();
    }

    function updateInsidePauseLabel() {
        var button = $("[data-inside-pause]");
        if (!button) return;
        button.setAttribute("aria-label", t(state.insideUserPaused ? "inside.play" : "inside.pause", "Pause rotation"));
        button.setAttribute(
            "title",
            t(state.insideUserPaused ? "inside.play" : "inside.pause", "Pause rotation")
        );
    }

    /* ------------------------------------------------------------------ */
    /* Accordions and FAQ                                                  */
    /* ------------------------------------------------------------------ */

    function initAccordions() {
        $$("[data-accordion]").forEach(function (group) {
            var items = $$(".acc-item", group);
            items.forEach(function (item) {
                var trigger = $(".acc-trigger", item);
                var panel = $(".acc-panel", item);
                if (!trigger || !panel) return;
                panel.setAttribute("aria-hidden", trigger.getAttribute("aria-expanded") === "true" ? "false" : "true");

                trigger.addEventListener("click", function () {
                    var willOpen = !item.classList.contains("is-open");
                    items.forEach(function (other) {
                        other.classList.remove("is-open");
                        var otherTrigger = $(".acc-trigger", other);
                        var otherPanel = $(".acc-panel", other);
                        if (otherTrigger) otherTrigger.setAttribute("aria-expanded", "false");
                        if (otherPanel) otherPanel.setAttribute("aria-hidden", "true");
                    });
                    if (willOpen) {
                        item.classList.add("is-open");
                        trigger.setAttribute("aria-expanded", "true");
                        panel.setAttribute("aria-hidden", "false");
                    }
                });
            });
        });
    }

    function currentFAQCategory() {
        var active = $("[data-faq-category].is-active");
        return active ? active.dataset.faqCategory : "all";
    }

    function initFAQ() {
        var list = $("[data-faq-list]");
        if (!list) return;

        var search = $("#faqSearch");
        var items = $$(".acc-item", list);
        var count = $("[data-faq-count]");
        var word = $("[data-faq-word]");
        var empty = $("[data-faq-empty]");
        var clearButtons = $$("[data-faq-clear]");
        var categoryButtons = $$("[data-faq-category]");
        var allClear = $("[data-faq-clear]", $(".faq-main__head") || doc);

        var updateCategoryCounts = function () {
            var counts = { all: items.length };
            items.forEach(function (item) {
                var category = item.dataset.category || "all";
                counts[category] = (counts[category] || 0) + 1;
            });
            $$("[data-category-count]").forEach(function (element) {
                element.textContent = String(counts[element.dataset.categoryCount] || 0);
            });
        };

        var filter = function () {
            var query = (search && search.value ? search.value : "").trim().toLowerCase();
            var category = currentFAQCategory();
            var visible = 0;
            items.forEach(function (item) {
                var categoryMatch = category === "all" || item.dataset.category === category;
                var haystack = (item.textContent + " " + (item.dataset.search || "")).toLowerCase();
                var queryMatch = !query || haystack.indexOf(query) !== -1;
                var show = categoryMatch && queryMatch;
                item.hidden = !show;
                if (show) visible += 1;
            });
            if (count) count.textContent = String(visible);
            if (word) word.textContent = questionWord(visible);
            if (empty) empty.hidden = visible !== 0;
            clearButtons.forEach(function (button) {
                button.hidden = !(query || category !== "all");
            });
            if (allClear) allClear.hidden = !(query || category !== "all");
        };

        categoryButtons.forEach(function (button) {
            button.addEventListener("click", function () {
                categoryButtons.forEach(function (other) {
                    other.classList.toggle("is-active", other === button);
                });
                filter();
            });
        });

        clearButtons.forEach(function (button) {
            button.addEventListener("click", function () {
                if (search) search.value = "";
                categoryButtons.forEach(function (other) {
                    other.classList.toggle("is-active", other.dataset.faqCategory === "all");
                });
                filter();
            });
        });

        if (search) {
            search.addEventListener("input", filter);
            search.addEventListener("keydown", function (event) {
                if (event.key === "Escape") {
                    search.value = "";
                    filter();
                    search.blur();
                }
            });
        }

        doc.addEventListener("keydown", function (event) {
            if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
            var tag = (doc.activeElement && doc.activeElement.tagName) || "";
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || doc.activeElement.isContentEditable) return;
            event.preventDefault();
            if (search) search.focus();
        });

        updateCategoryCounts();
        filter();
        list.addEventListener("gblock:language", filter);
        state.faqFilter = filter;
    }

    function filterFAQ() {
        if (typeof state.faqFilter === "function") state.faqFilter();
    }

    function updateFAQQA() {
        var word = $("[data-faq-word]");
        var count = $("[data-faq-count]");
        if (word && count) word.textContent = questionWord(Number(count.textContent) || 0);
    }

    /* ------------------------------------------------------------------ */
    /* Projects                                                            */
    /* ------------------------------------------------------------------ */

    function sectorLabel(project) {
        return t("projects." + project.sector, project.sector);
    }

    function assetLabel(project) {
        return project.asset === "web3" ? "Web3" : t("projects.classicShort", "Classic");
    }

    function stageKey(stage) {
        if (stage === "series-a") return "stages.seriesA";
        if (stage === "series-b") return "stages.seriesB";
        if (stage === "pre-ipo") return "stages.preIpo";
        return "stages.seed";
    }

    function stageLabel(project) {
        return t(stageKey(project.stage), project.stage);
    }

    function quadrantFor(potential, readiness) {
        if (potential >= 75 && readiness >= 75) return "Q2";
        if (potential >= 75) return "Q1";
        if (readiness >= 75) return "Q4";
        return "Q3";
    }

    function projectCard(project, index, withDialog) {
        var openLabel = t("projects.openCard", "Open project card") + " — " + project.name;
        var control = withDialog
            ? '<button class="project-card__open" type="button" data-project-open="' +
              escapeHTML(project.id) +
              '" aria-label="' +
              escapeHTML(openLabel) +
              '"><span>' +
              escapeHTML(t("projects.openCard", "Open project card")) +
              '</span><svg aria-hidden="true"><use href="#icon-arrow-up-right"></use></svg></button>'
            : '<a class="project-card__open" href="projects.html#project-' +
              escapeHTML(project.id) +
              '" aria-label="' +
              escapeHTML(openLabel) +
              '"><span>' +
              escapeHTML(t("projects.openCard", "Open project card")) +
              '</span><svg aria-hidden="true"><use href="#icon-arrow-up-right"></use></svg></a>';

        return (
            '<article class="project-card neu-card project-card--' +
            escapeHTML(project.tone) +
            '" data-project-id="' +
            escapeHTML(project.id) +
            '" style="--i:' +
            index +
            '">' +
            '<div class="project-card__cover">' +
            '<span class="project-card__grid" aria-hidden="true"></span>' +
            '<span class="project-card__mark">' +
            escapeHTML(project.mark) +
            "</span>" +
            '<span class="project-card__stage">' +
            escapeHTML(stageLabel(project)) +
            "</span>" +
            '<span class="project-card__fictional">' +
            escapeHTML(t("homeScoring.fictional", "Fictional example")) +
            "</span>" +
            "</div>" +
            '<div class="project-card__body">' +
            '<div class="project-card__title-row">' +
            "<div><h3>" +
            escapeHTML(project.name) +
            "</h3><p>" +
            escapeHTML(sectorLabel(project)) +
            " · " +
            escapeHTML(assetLabel(project)) +
            "</p></div>" +
            '<span class="project-card__quadrant">' +
            quadrantFor(project.potential, project.readiness) +
            "</span>" +
            "</div>" +
            '<p class="project-card__summary">' +
            escapeHTML(project.summary[lang] || project.summary.en) +
            "</p>" +
            '<div class="project-card__scores">' +
            '<div><span>' +
            escapeHTML(t("projects.potentialShort", "Potential")) +
            "</span><strong>" +
            project.potential +
            '<small>/ 150</small></strong><i style="--w:' +
            (project.potential / 1.5).toFixed(1) +
            '%"></i></div>' +
            '<div><span>' +
            escapeHTML(t("projects.readinessShort", "Readiness")) +
            "</span><strong>" +
            project.readiness +
            '<small>/ 150</small></strong><i style="--w:' +
            (project.readiness / 1.5).toFixed(1) +
            '%"></i></div>' +
            "</div>" +
            '<div class="project-card__foot">' +
            control +
            '<span class="project-card__tags">' +
            escapeHTML((project.tags[lang] || project.tags.en).join(" · ")) +
            "</span>" +
            "</div>" +
            "</div></article>"
        );
    }

    function getFilters() {
        var bar = $("[data-project-filters]");
        if (!bar) return { asset: "all", sector: "all", stage: "all", q: "" };
        return {
            asset: ($('[name="asset"]', bar) || {}).value || "all",
            sector: ($('[name="sector"]', bar) || {}).value || "all",
            stage: ($('[name="stage"]', bar) || {}).value || "all",
            q: (($('[name="q"]', bar) || {}).value || "").trim().toLowerCase()
        };
    }

    function matchesFilters(project, filters) {
        if (filters.asset !== "all" && project.asset !== filters.asset) return false;
        if (filters.sector !== "all" && project.sector !== filters.sector) return false;
        if (filters.stage !== "all" && project.stage !== filters.stage) return false;
        if (filters.q) {
            var haystack = (
                project.name +
                " " +
                (project.summary[lang] || "") +
                " " +
                (project.tags[lang] || []).join(" ") +
                " " +
                sectorLabel(project) +
                " " +
                stageLabel(project)
            ).toLowerCase();
            if (haystack.indexOf(filters.q) === -1) return false;
        }
        return true;
    }

    function renderProjects() {
        var fullGrid = $('[data-project-grid="full"]');
        var previewGrid = $('[data-project-grid="preview"]');
        var projects = window.GB_PROJECTS || [];
        var withDialog = Boolean($("#projectDialog"));
        var filters = getFilters();
        var visible = projects.filter(function (project) {
            return matchesFilters(project, filters);
        });

        if (previewGrid) {
            var featured = ["meridian", "orbital-yards", "atelier-noma"]
                .map(function (id) {
                    return projects.find(function (project) {
                        return project.id === id;
                    });
                })
                .filter(Boolean);
            previewGrid.innerHTML = featured
                .map(function (project, index) {
                    return projectCard(project, index, false);
                })
                .join("");
        }

        if (fullGrid) {
            fullGrid.innerHTML = visible
                .map(function (project, index) {
                    return projectCard(project, index, withDialog);
                })
                .join("");
            var empty = $("[data-project-empty]");
            if (empty) empty.hidden = visible.length !== 0;
        }

        updateProjectCountLabel(visible.length);
        state.projectsRendered = true;
    }

    function updateProjectCountLabel(override) {
        var countElement = $("[data-project-count]");
        if (!countElement) return;
        var count = typeof override === "number" ? override : Number(countElement.textContent) || 0;
        if (typeof override !== "number") {
            var bar = $("[data-project-filters]");
            if (bar) {
                var total = (window.GB_PROJECTS || []).filter(function (project) {
                    return matchesFilters(project, getFilters());
                }).length;
                count = total;
            }
        }
        countElement.textContent = String(count);
        var word = countElement.parentElement ? countElement.parentElement.querySelector("[data-project-word]") : null;
        if (word) word.textContent = projectWord(count);
    }

    function initProjects() {
        var anyGrid = $("[data-project-grid]");
        if (!anyGrid) return;
        renderProjects();

        var bar = $("[data-project-filters]");
        if (bar) {
            $$("select, input", bar).forEach(function (input) {
                input.addEventListener("input", renderProjects);
                input.addEventListener("change", renderProjects);
            });
        }

        $$("[data-filter-reset]").forEach(function (button) {
            button.addEventListener("click", function () {
                if (bar) {
                    $$("select", bar).forEach(function (select) {
                        select.value = "all";
                    });
                    var search = $('[name="q"]', bar);
                    if (search) search.value = "";
                }
                renderProjects();
            });
        });

        var grid = $('[data-project-grid="full"]');
        if (grid) {
            grid.addEventListener("click", function (event) {
                var button = event.target.closest("[data-project-open]");
                if (!button) return;
                openProject(button.dataset.projectOpen, true);
            });
        }

        var dialog = $("#projectDialog");
        if (dialog) {
            var close = function () {
                if (dialog.open) dialog.close();
            };
            $$("[data-dialog-close]", dialog).forEach(function (button) {
                button.addEventListener("click", close);
            });
            dialog.addEventListener("click", function (event) {
                if (event.target === dialog) close();
            });
            dialog.addEventListener("close", function () {
                body.classList.remove("dialog-open");
                if (window.location.hash.indexOf("#project-") === 0) {
                    history.replaceState(null, "", window.location.pathname + window.location.search);
                }
            });

            if (window.location.hash.indexOf("#project-") === 0) {
                var id = window.location.hash.replace("#project-", "");
                if ((window.GB_PROJECTS || []).some(function (project) { return project.id === id; })) {
                    window.setTimeout(function () {
                        openProject(id, false);
                    }, 220);
                }
            }
        }
    }

    function openProject(id, updateHash) {
        var project = (window.GB_PROJECTS || []).find(function (item) {
            return item.id === id;
        });
        var dialog = $("#projectDialog");
        if (!project || !dialog) return;

        state.lastFocus = doc.activeElement;
        var cover = $("[data-dialog-cover]", dialog);
        if (cover) {
            cover.className = "project-dialog__cover project-dialog__cover--" + project.tone;
        }
        var setText = function (selector, value) {
            var element = $(selector, dialog);
            if (element) element.textContent = value;
        };
        setText("[data-dialog-mark]", project.mark);
        setText("[data-dialog-title]", project.name);
        setText("[data-dialog-meta]", sectorLabel(project) + " · " + assetLabel(project));
        setText("[data-dialog-stage]", stageLabel(project));
        setText("[data-dialog-summary]", project.summary[lang] || project.summary.en);
        setText("[data-dialog-potential]", project.potential);
        setText("[data-dialog-readiness]", project.readiness);
        setText("[data-dialog-quadrant]", quadrantFor(project.potential, project.readiness));

        if (!dialog.open) dialog.showModal();
        body.classList.add("dialog-open");
        if (updateHash) {
            history.replaceState(null, "", "#project-" + project.id);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Scoring lab                                                         */
    /* ------------------------------------------------------------------ */

    function updateScoringLab() {
        var lab = $("[data-scoring-lab]");
        if (!lab) return;
        var potential = Number(($("#potentialRange") || {}).value || 121);
        var readiness = Number(($("#readinessRange") || {}).value || 96);
        var total = potential + readiness;
        var quadrant = quadrantFor(potential, readiness);

        var potentialOutput = $("#potentialValue");
        var readinessOutput = $("#readinessValue");
        if (potentialOutput) potentialOutput.textContent = String(potential);
        if (readinessOutput) readinessOutput.textContent = String(readiness);

        $$('input[type="range"]', lab).forEach(function (input) {
            var value = Number(input.value);
            input.style.setProperty("--fill", (value / 1.5).toFixed(2) + "%");
        });

        var dot = $("[data-lab-dot]", lab);
        if (dot) {
            dot.style.left = clamp((readiness / 150) * 100, 2, 98).toFixed(2) + "%";
            dot.style.bottom = clamp((potential / 150) * 100, 2, 98).toFixed(2) + "%";
        }
        var quadrantElement = $("[data-lab-quadrant]", lab);
        if (quadrantElement) quadrantElement.textContent = quadrant;
        var hint = $("[data-lab-hint]", lab);
        if (hint) hint.textContent = t("lab." + quadrant.toLowerCase() + "hint", hint.textContent);
        var totalElement = $("[data-lab-total]", lab);
        if (totalElement) totalElement.textContent = String(total);
        var bar = $("[data-lab-bar]", lab);
        if (bar) bar.style.setProperty("--w", (total / 300) * 100 + "%");
    }

    function initScoringLab() {
        var lab = $("[data-scoring-lab]");
        if (!lab) return;
        $$('input[type="range"]', lab).forEach(function (input) {
            input.addEventListener("input", updateScoringLab);
        });
        $$("[data-preset]", lab).forEach(function (button) {
            button.addEventListener("click", function () {
                var parts = (button.dataset.preset || "").split(",");
                if (parts.length !== 2) return;
                var potential = clamp(Number(parts[0]) || 0, 0, 150);
                var readiness = clamp(Number(parts[1]) || 0, 0, 150);
                var potentialInput = $("#potentialRange");
                var readinessInput = $("#readinessRange");
                if (potentialInput) potentialInput.value = String(potential);
                if (readinessInput) readinessInput.value = String(readiness);
                updateScoringLab();
            });
        });
        updateScoringLab();
    }

    /* ------------------------------------------------------------------ */
    /* Publication control                                                 */
    /* ------------------------------------------------------------------ */

    function updateControl(activeButton) {
        var wrapper = $("[data-control-tiers]");
        if (!wrapper) return;
        var tier = (activeButton && activeButton.dataset.tier) || "reduced";
        $$("[data-tier]", wrapper).forEach(function (button) {
            var active = button.dataset.tier === tier;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-selected", active ? "true" : "false");
        });

        var mode = $("[data-control-mode]");
        if (mode) mode.textContent = t("control." + tier, tier);
        var hint = $("[data-control-hint]");
        if (hint) hint.textContent = t("control." + tier + "Hint", "");

        var preview = $("[data-control-preview]");
        if (preview) preview.setAttribute("data-tier", tier);

        $$(".visibility-row", preview || doc).forEach(function (row) {
            var text = row.querySelector("span:first-child");
            var label = text ? text.textContent : "";
            var visible = tier === "extended" || (tier === "reduced" && !/strengths|hash|сильн|хеш/i.test(label));
            if (tier === "private") visible = false;
            row.dataset.visible = visible ? "true" : "false";
            var badge = row.querySelector(".visibility-badge");
            if (badge) badge.textContent = t(visible ? "control.shown" : "control.hidden", visible ? "Shown" : "Hidden");
        });
    }

    function initControl() {
        var wrapper = $("[data-control-tiers]");
        if (!wrapper) return;
        $$("[data-tier]", wrapper).forEach(function (button) {
            button.addEventListener("click", function () {
                updateControl(button);
            });
        });
        updateControl($(".is-active", wrapper));
    }

    /* ------------------------------------------------------------------ */
    /* Forms                                                               */
    /* ------------------------------------------------------------------ */

    function showToast(message, type) {
        var stack = $("#toasts");
        if (!stack) return;
        if (stack.children.length >= 3) stack.removeChild(stack.firstElementChild);
        var toast = doc.createElement("div");
        toast.className = "toast toast--" + (type || "info");
        toast.innerHTML =
            '<span class="toast__icon"><svg aria-hidden="true"><use href="#icon-' +
            (type === "error" ? "close" : "check") +
            '"></use></svg></span><span class="toast__text"></span><button class="toast__close" type="button" aria-label="' +
            escapeHTML(t("common.close", "Close")) +
            '"><svg aria-hidden="true"><use href="#icon-close"></use></svg></button>';
        $(".toast__text", toast).textContent = message;
        stack.appendChild(toast);
        requestAnimationFrame(function () {
            toast.classList.add("is-visible");
        });
        var remove = function () {
            toast.classList.remove("is-visible");
            window.setTimeout(function () {
                if (toast.parentNode) toast.parentNode.removeChild(toast);
            }, 280);
        };
        $(".toast__close", toast).addEventListener("click", remove);
        window.setTimeout(remove, 5200);
    }

    function validEmail(value) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
    }

    function setFieldError(form, name, message) {
        var error = $('[data-error-for="' + name + '"]', form);
        if (!error) return;
        if (message) {
            error.textContent = message;
            error.hidden = false;
        } else {
            error.hidden = true;
            error.textContent = "";
        }
    }

    function localLeadSave(payload) {
        try {
            var leads = JSON.parse(readStore("gblock:local-leads") || "[]");
            leads.push({
                email: payload.email,
                source: payload.source,
                locale: payload.locale,
                created_at: new Date().toISOString()
            });
            if (leads.length > 30) leads = leads.slice(-30);
            store("gblock:local-leads", JSON.stringify(leads));
            return true;
        } catch (error) {
            return false;
        }
    }

    function setFormLoading(form, loading) {
        var button = $('button[type="submit"]', form);
        if (!button) return;
        button.disabled = loading;
        button.classList.toggle("is-loading", loading);
        form.classList.toggle("is-sending", loading);
    }

    function handleLeadForm(form) {
        form.addEventListener("submit", function (event) {
            event.preventDefault();
            var email = ($('[name="email"]', form) || {}).value || "";
            var consent = ($('[name="consent"]', form) || {}).checked;
            var status = $("[data-form-status]", form);
            var source = form.dataset.source || "site";
            email = email.trim();
            setFieldError(form, "email", "");
            setFieldError(form, "consent", "");

            var valid = true;
            if (!validEmail(email)) {
                setFieldError(form, "email", t("form.errorEmail", "Enter a valid work email."));
                valid = false;
            }
            if (!consent) {
                setFieldError(form, "consent", t("form.errorConsent", "Please confirm your agreement to the terms."));
                valid = false;
            }
            if (!valid) {
                showToast(t("toast.error", "Please check the form."), "error");
                return;
            }

            setFormLoading(form, true);
            if (status) {
                status.hidden = false;
                status.className = "form-status";
                status.textContent = t("form.sending", "Sending…");
            }

            var payload = {
                email: email,
                consent: true,
                locale: lang,
                source: source,
                page: body.dataset.page || "site"
            };

            var controller = new AbortController();
            var timeout = window.setTimeout(function () {
                controller.abort();
            }, 9000);

            fetch("/api/leads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                signal: controller.signal
            })
                .then(function (response) {
                    window.clearTimeout(timeout);
                    if (response.status === 404 || response.status === 405) {
                        throw new Error("static");
                    }
                    return response.json().catch(function () {
                        return {};
                    }).then(function (data) {
                        if (!response.ok) {
                            var error = new Error(data.message || "server");
                            error.status = response.status;
                            error.data = data;
                            throw error;
                        }
                        return data;
                    });
                })
                .then(function () {
                    setFormLoading(form, false);
                    if (status) {
                        status.className = "form-status form-status--success";
                        status.innerHTML =
                            '<svg aria-hidden="true"><use href="#icon-check"></use></svg><span>' +
                            escapeHTML(
                                source === "login"
                                    ? t("form.success", "Done. If the account exists, a sign-in link is on its way.")
                                    : t("form.successJoin", "Thank you. Your request is in — the next step will arrive by email.")
                            ) +
                            "</span>";
                    }
                    showToast(t("toast.saved", "Thank you!"), "success");
                    form.classList.add("is-success");
                })
                .catch(function (error) {
                    window.clearTimeout(timeout);
                    if (error.name === "AbortError") {
                        setFormLoading(form, false);
                        if (status) {
                            status.className = "form-status form-status--error";
                            status.textContent = t("form.errorNetwork", "Could not reach the server.");
                        }
                        return;
                    }
                    if (error.message === "static" || error.status === 404 || error.status === 405) {
                        var saved = localLeadSave(payload);
                        setFormLoading(form, false);
                        if (status) {
                            status.className = "form-status form-status--success";
                            status.textContent = saved
                                ? t("form.successLocal", "Demo mode: the request was saved in this browser.")
                                : t("form.errorServer", "Something went wrong.");
                        }
                        showToast(
                            saved
                                ? t("toast.savedLocal", "Demo mode: the request was saved locally.")
                                : t("toast.error", "Could not send."),
                            saved ? "success" : "error"
                        );
                        return;
                    }
                    setFormLoading(form, false);
                    var message = t("form.errorServer", "Something went wrong.");
                    if (error.status === 429) message = t("toast.rateLimited", "Too many attempts.");
                    if (error.data && error.data.errors && error.data.errors.email) {
                        setFieldError(form, "email", t("form.errorEmail", "Enter a valid work email."));
                    }
                    if (status) {
                        status.className = "form-status form-status--error";
                        status.textContent = message;
                    }
                    showToast(message, "error");
                });
        });

        $$("input", form).forEach(function (input) {
            input.addEventListener("input", function () {
                if (input.name === "email") setFieldError(form, "email", "");
                if (input.name === "consent") setFieldError(form, "consent", "");
            });
        });
    }

    function initForms() {
        $$("[data-lead-form]").forEach(handleLeadForm);
    }

    /* ------------------------------------------------------------------ */
    /* Cookie banner, copy, print                                          */
    /* ------------------------------------------------------------------ */

    function initCookies() {
        var banner = $("#cookieBanner");
        if (!banner) return;
        var stored = readStore(STORE_COOKIE);
        if (stored) {
            banner.hidden = true;
            return;
        }
        window.setTimeout(function () {
            if (!readStore(STORE_COOKIE)) banner.hidden = false;
        }, reducedMotion ? 0 : 1200);

        $$("[data-cookie]", banner).forEach(function (button) {
            button.addEventListener("click", function () {
                var choice = button.dataset.cookie;
                store(
                    STORE_COOKIE,
                    JSON.stringify({
                        essential: true,
                        analytics: choice === "all",
                        date: new Date().toISOString()
                    })
                );
                root.setAttribute("data-cookie-choice", choice);
                banner.classList.add("is-hiding");
                window.setTimeout(function () {
                    banner.hidden = true;
                    banner.classList.remove("is-hiding");
                }, 240);
                showToast(t("toast.cookieSaved", "Cookie preferences saved."), "success");
            });
        });
    }

    function copyToClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text);
        }
        return new Promise(function (resolve, reject) {
            var area = doc.createElement("textarea");
            area.value = text;
            area.setAttribute("readonly", "");
            area.style.position = "fixed";
            area.style.opacity = "0";
            doc.body.appendChild(area);
            area.select();
            try {
                var ok = doc.execCommand("copy");
                doc.body.removeChild(area);
                if (ok) resolve();
                else reject(new Error("copy"));
            } catch (error) {
                doc.body.removeChild(area);
                reject(error);
            }
        });
    }

    function initUtilityActions() {
        $$("[data-copy-link]").forEach(function (button) {
            button.addEventListener("click", function () {
                copyToClipboard(window.location.href)
                    .then(function () {
                        showToast(t("toast.copied", "Link copied."), "success");
                    })
                    .catch(function () {
                        showToast(t("toast.copyFailed", "Could not copy the link."), "error");
                    });
            });
        });
        $$("[data-print]").forEach(function (button) {
            button.addEventListener("click", function () {
                window.print();
            });
        });
    }

    /* ------------------------------------------------------------------ */
    /* Legal centre                                                        */
    /* ------------------------------------------------------------------ */

    function legalDocumentMarkup(document_) {
        var sections = (document_.sections || [])
            .map(function (section, index) {
                var number = String(index + 1).padStart(2, "0");
                return (
                    '<section class="legal-doc__section" id="' +
                    escapeHTML(document_.id) +
                    "-" +
                    (index + 1) +
                    '">' +
                    '<span class="legal-doc__num">' +
                    number +
                    "</span>" +
                    "<h2>" +
                    escapeHTML((section.h[lang] || section.h.en)) +
                    "</h2>" +
                    "<p>" +
                    escapeHTML((section.p[lang] || section.p.en)) +
                    "</p></section>"
                );
            })
            .join("");

        var toc = (document_.sections || [])
            .map(function (section, index) {
                return (
                    '<a href="#' +
                    escapeHTML(document_.id) +
                    "-" +
                    (index + 1) +
                    '">' +
                    String(index + 1).padStart(2, "0") +
                    " · " +
                    escapeHTML(section.h[lang] || section.h.en) +
                    "</a>"
                );
            })
            .join("");

        return (
            '<header class="legal-doc__head">' +
            '<div class="legal-doc__eyebrow"><span class="status-dot"></span><span>' +
            escapeHTML(t("legalPage.legal", "Legal")) +
            "</span></div>" +
            "<h1>" +
            escapeHTML(document_.title[lang] || document_.title.en) +
            "</h1>" +
            '<div class="legal-doc__meta">' +
            "<span>" +
            escapeHTML(t("legalPage.versionShort", "Version")) +
            " " +
            escapeHTML(document_.version) +
            "</span><span>" +
            escapeHTML(t("legalPage.effective", "Effective")) +
            " " +
            escapeHTML(document_.effective[lang] || document_.effective.en) +
            "</span><span>TECH HY SDN. BHD.</span></div>" +
            '<p class="legal-doc__intro">' +
            escapeHTML(document_.intro[lang] || document_.intro.en) +
            "</p>" +
            "</header>" +
            '<nav class="legal-doc__toc" aria-label="' +
            escapeHTML(t("legalPage.documents", "Documents")) +
            '"><span>' +
            escapeHTML(t("legalPage.onThisPage", "On this page")) +
            "</span>" +
            toc +
            "</nav>" +
            '<div class="legal-doc__sections">' +
            sections +
            "</div>" +
            '<div class="legal-doc__footer"><div><svg aria-hidden="true"><use href="#icon-shield"></use></svg><p>' +
            escapeHTML(t("legalPage.footerNote", "This is a condensed summary. The full GBlock Master Platform Agreement remains operative.")) +
            "</p></div><a href=\"mailto:legal@gblock.club\">legal@gblock.club</a></div>"
        );
    }

    function renderLegal(id, options) {
        options = options || {};
        var docs = window.GB_LEGAL || [];
        var content = $("[data-legal-content]");
        var nav = $("[data-legal-nav]");
        var crumb = $("[data-legal-crumb]");
        if (!docs.length || !content || !nav) return;

        var selected = docs.find(function (document_) {
            return document_.id === id;
        });
        if (!selected) {
            selected = docs[0];
        }
        state.legalId = selected.id;

        nav.innerHTML = docs
            .map(function (document_) {
                return (
                    '<a href="#' +
                    escapeHTML(document_.id) +
                    '" data-legal-id="' +
                    escapeHTML(document_.id) +
                    '" class="' +
                    (document_.id === selected.id ? "is-active" : "") +
                    '"><span class="legal-nav__icon"><svg aria-hidden="true"><use href="#icon-' +
                    escapeHTML(document_.icon) +
                    '"></use></svg></span><span>' +
                    escapeHTML(document_.title[lang] || document_.title.en) +
                    '</span><svg class="legal-nav__arrow" aria-hidden="true"><use href="#icon-arrow-up-right"></use></svg></a>'
                );
            })
            .join("");

        if (crumb) crumb.textContent = selected.title[lang] || selected.title.en;
        content.innerHTML = legalDocumentMarkup(selected);
        content.classList.remove("is-ready");
        requestAnimationFrame(function () {
            content.classList.add("is-ready");
        });

        if (options.scroll) {
            var top = content.getBoundingClientRect().top + window.scrollY - 120;
            window.scrollTo({ top: top, behavior: reducedMotion ? "auto" : "smooth" });
        }
    }

    function initLegal() {
        var content = $("[data-legal-content]");
        if (!content || !window.GB_LEGAL) return;

        var docs = window.GB_LEGAL;
        var initial = window.location.hash.replace("#", "");
        var exists = docs.some(function (document_) {
            return document_.id === initial;
        });
        if (initial && !exists) {
            showToast(t("legalPage.hashNotFound", "Document not found."), "error");
            initial = docs[0].id;
        }
        if (!initial) initial = docs[0].id;
        renderLegal(initial, { scroll: false });

        doc.addEventListener("click", function (event) {
            var link = event.target.closest("[data-legal-id]");
            if (!link) return;
            event.preventDefault();
            var id = link.dataset.legalId;
            history.replaceState(null, "", "#" + id);
            renderLegal(id, { scroll: true });
        });

        window.addEventListener("hashchange", function () {
            var id = window.location.hash.replace("#", "");
            if (!id || !docs.some(function (document_) { return document_.id === id; })) return;
            renderLegal(id, { scroll: false });
        });
    }

    /* ------------------------------------------------------------------ */
    /* Initialise                                                          */
    /* ------------------------------------------------------------------ */

    function init() {
        captureDefaults();
        initHeader();
        initPageTransitions();
        initSpotlight();
        initTilt();
        initReveal();
        initCounters();
        initTabs();
        initAccordions();
        initFAQ();
        initProjects();
        initScoringLab();
        initControl();
        initForms();
        initCookies();
        initUtilityActions();
        initLegal();

        applyLanguage(lang, { initial: true, force: true, animate: false });

        // Support ?lang=ru for shared links.
        try {
            var params = new URLSearchParams(window.location.search);
            var requested = params.get("lang");
            if ((requested === "ru" || requested === "en") && requested !== lang) {
                applyLanguage(requested, { animate: false });
            }
        } catch (error) {
            /* Ignore malformed URLs. */
        }

        updateInsidePauseLabel();
        updateProjectCountLabel();
        updateFAQQA();

        requestAnimationFrame(function () {
            body.classList.add("is-ready");
        });
    }

    if (doc.readyState === "loading") {
        doc.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
