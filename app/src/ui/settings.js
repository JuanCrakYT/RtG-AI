import { logger } from "../core/log.js";
import { createDrawer } from "./drawer.js";
import { modal } from "./modal.js";

const LANGUAGE_NAMES = {
    es: "Español",
    en: "English",
    pt: "Português",
    de: "Deutsch",
    fr: "Français",
    ru: "Русский",
    zh: "中文",
    ja: "日本語",
    ko: "한국어",
    it: "Italiano",
    tr: "Türkçe",
    pl: "Polski"
};

const settings = {
    lang: null,
    modelManager: null,
    chatManager: null,
    sidebar: null,

    drawer: null,
    themeOptions: null,
    languageSelect: null,
    modelSelect: null,
    clearConversationsButton: null,

    initialize({ lang, modelManager, chatManager, sidebar }) {
        logger.log("INIT", "settings initializing");
        this.lang = lang;
        this.modelManager = modelManager;
        this.chatManager = chatManager;
        this.sidebar = sidebar;

        const element = document.querySelector("#settings-drawer");
        const closeButton = document.querySelector("#close-settings-button");

        this.themeOptions = element?.querySelectorAll(".setting-option[data-theme]");
        this.languageSelect = document.querySelector("#language-select");
        this.modelSelect = document.querySelector("#settings-model-select");
        this.clearConversationsButton = document.querySelector("#clear-conversations-button");

        if (!element) {
            throw new Error("Settings drawer not found.");
        }

        if (!closeButton) {
            throw new Error("Close settings button not found.");
        }

        this.drawer = createDrawer({
            name: "settings",
            element,
            closeButton,
            openButtons: [document.querySelector("#settings-button")]
        });

        this.bindEvents();
        this.populateLanguageSelect();
        this.populateModelSelect();
        this.updateThemeSelection();
        this.updateLanguageSelection();
        this.updateModelSelection();
        logger.log("INIT", "settings initialized");
    },

    bindEvents() {
        // El botón de ajustes de la sidebar solo emite este evento.
        document.addEventListener("rtg-ai:settings-requested", () => this.show());

        this.themeOptions?.forEach((option) => {
            option.addEventListener("click", () => {
                logger.log("CLICK", `clicked theme option ${option.dataset.theme}`);
                this.setTheme(option.dataset.theme);
            });
        });

        this.languageSelect?.addEventListener("change", () => {
            logger.log("CLICK", `changed language to ${this.languageSelect.value}`);
            this.setLanguage(this.languageSelect.value);
        });

        this.modelSelect?.addEventListener("change", () => {
            logger.log("CLICK", `changed model to ${this.modelSelect.value}`);
            this.setModel(this.modelSelect.value);
        });

        this.clearConversationsButton?.addEventListener("click", () => {
            logger.log("CLICK", 'clicked button "Clear All Conversations"');
            this.clearAllConversations();
        });

        document.addEventListener("rtg-ai:theme-changed", () => this.updateThemeSelection());
        document.addEventListener("rtg-ai:language-changed", () => this.updateLanguageSelection());

        // El selector de modelo del header también dispara este evento.
        document.addEventListener("rtg-ai:model-selected", () => this.updateModelSelection());
    },

    populateLanguageSelect() {
        if (!this.languageSelect || !this.lang) return;

        this.languageSelect.replaceChildren();

        for (const code of this.lang.getAvailableLanguages()) {
            const option = document.createElement("option");
            option.value = code;
            option.textContent = LANGUAGE_NAMES[code] || code;
            this.languageSelect.appendChild(option);
        }
    },

    populateModelSelect() {
        if (!this.modelSelect || !this.modelManager) return;

        this.modelSelect.replaceChildren();

        for (const model of this.modelManager.list()) {
            const option = document.createElement("option");
            option.value = model.id;
            option.textContent = model.name;
            option.disabled = !model.available;
            this.modelSelect.appendChild(option);
        }
    },

    updateThemeSelection() {
        const theme = document.documentElement.getAttribute("data-theme") || "auto";

        this.themeOptions?.forEach((option) => {
            const isActive = option.dataset.theme === theme;
            option.setAttribute("aria-pressed", String(isActive));
            option.classList.toggle("active", isActive);
        });
    },

    updateLanguageSelection() {
        if (!this.languageSelect || !this.lang) return;
        this.languageSelect.value = this.lang.getCurrentLanguage();
    },

    updateModelSelection() {
        if (!this.modelSelect || !this.modelManager) return;
        const currentModel = this.modelManager.getCurrent();
        if (currentModel) {
            this.modelSelect.value = currentModel.id;
        }
    },

    setTheme(theme) {
        if (!["light", "dark", "auto"].includes(theme)) return;

        logger.log("THEME", `changed theme to ${theme}`);
        document.documentElement.setAttribute("data-theme", theme);

        try {
            localStorage.setItem("rtg-ai:theme", theme);
        } catch (error) {
            // Sin almacenamiento: el tema vale solo para esta sesión.
        }

        this.sidebar?.updateThemeIcon?.(this.sidebar.getEffectiveTheme());
        this.updateThemeSelection();

        document.dispatchEvent(
            new CustomEvent("rtg-ai:theme-changed", { detail: { theme } })
        );
    },

    setLanguage(language) {
        if (!this.lang) return;

        logger.log("LANG", `changed language to ${language}`);
        this.lang.setLanguage(language); // también aplica las traducciones al documento

        document.dispatchEvent(
            new CustomEvent("rtg-ai:language-changed", { detail: { language } })
        );
    },

    async setModel(modelId) {
        if (!this.modelManager) return;

        try {
            const model = await this.modelManager.select(modelId);
            this.modelSelect.value = model.id;

            document.dispatchEvent(
                new CustomEvent("rtg-ai:model-selected", { detail: { model } })
            );
        } catch (error) {
            logger.error("MODEL", "Failed to select model", error);
            this.updateModelSelection();
        }
    },

    async clearAllConversations() {
        if (!this.chatManager) return;

        logger.log("CHAT", "attempting to clear all conversations");
        const confirmed = await modal.confirm({
            title: this.lang.t("clear-all-chats"),
            message: this.lang.t("confirm-clear-all"),
            confirmText: this.lang.t("delete-chat_yes"),
            cancelText: this.lang.t("delete-chat_no"),
            danger: true
        });

        if (!confirmed) {
            logger.log("CHAT", "user cancelled clear all conversations");
            return;
        }

        logger.log("CHAT", "clearing all conversations");
        this.chatManager.clearAllConversations();

        // clearAllConversations crea una conversación nueva: hay que avisar
        // para que el chat se vuelva a pintar (antes seguían los mensajes viejos).
        document.dispatchEvent(
            new CustomEvent("rtg-ai:conversation-changed", {
                detail: { conversation: this.chatManager.getCurrentConversation() }
            })
        );

        this.hide();
    },

    show() {
        this.drawer?.open();
    },

    hide() {
        this.drawer?.close();
    },

    isOpen() {
        return this.drawer?.isOpen() ?? false;
    }
};

export { settings };
