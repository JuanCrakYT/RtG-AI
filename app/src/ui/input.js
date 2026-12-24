import { logger } from "../core/log.js";

const input = {
    ai: null,
    chatManager: null,
    modelManager: null,
    chat: null,
    preview: null,
    lang: null,

    inputElement: null,
    sendButton: null,

    initialize({ ai, chatManager, modelManager, chat, preview, lang }) {
        logger.log("INIT", "input initializing");
        this.ai = ai;
        this.chatManager = chatManager;
        this.modelManager = modelManager;
        this.chat = chat;
        this.preview = preview;
        this.lang = lang;

        this.inputElement = document.querySelector("#chat-input");
        this.sendButton = document.querySelector(".send-button");

        if (!this.inputElement) {
            throw new Error("Chat input not found.");
        }

        if (!this.sendButton) {
            throw new Error("Send button not found.");
        }

        this.bindEvents();
        this.updateSendButton();
        this.handleAutoResize();
        logger.log("INIT", "input initialized");
    },

    bindEvents() {
        this.inputElement.addEventListener("input", () => {
            this.updateSendButton();
            this.autoResize();
        });

        this.inputElement.addEventListener("keydown", (event) => {
            if (event.key !== "Enter") return;
            if (event.shiftKey) return;

            event.preventDefault();

            if (!this.sendButton.disabled) {
                this.send();
            }
        });

        this.sendButton.addEventListener("click", () => {
            logger.log("CLICK", 'clicked button "Send"');
            this.send();
        });
    },

    async send() {
        const content = this.inputElement.value.trim();

        if (!content) return;

        if (this.sendButton.dataset.loading === "true") return;

        const conversation = this.chatManager.getCurrentConversation();

        if (!conversation) {
            logger.error("INPUT", "No active conversation");
            return;
        }

        // Las respuestas llegan tarde: se guardan en la conversación donde se
        // escribió el mensaje, aunque el usuario cambie de chat mientras espera.
        const conversationId = conversation.id;
        const isStillCurrent = () => this.chatManager.currentConversationId === conversationId;

        const model = this.modelManager.getCurrent();

        if (!model) {
            logger.error("INPUT", "No AI model selected");
            return;
        }

        const userMessage = {
            id: crypto.randomUUID(),
            role: "user",
            content,
            timestamp: Date.now()
        };

        this.inputElement.value = "";
        this.updateSendButton();
        this.autoResize();
        this.setLoading(true);

        this.chatManager.addMessage(userMessage, conversationId);
        this.chat.addMessage(userMessage);

        // Hide quick prompts when first message is sent
        this.hideQuickPrompts();

        logger.log("INPUT", `sending message to model ${model.id ?? "unknown"}`);
        try {
            const messages = this.chatManager.getMessages(conversationId);

            const result = await this.ai.generate({
                model,
                messages
            });

            const assistantMessage = {
                id: crypto.randomUUID(),
                role: "assistant",
                content: result.content ?? "",
                build: Array.isArray(result.build) ? result.build : null,
                model: result.model ?? model.id ?? null,
                timestamp: Date.now()
            };

            this.chatManager.addMessage(assistantMessage, conversationId);

            if (isStillCurrent()) {
                this.chat.addMessage(assistantMessage);

                if (assistantMessage.build && this.preview) {
                    // El preview puede fallar (CDN caído, WebGL): no debe tumbar el chat.
                    this.preview.render(assistantMessage.build).catch((error) => {
                        logger.error("INPUT", "Preview failed", error);
                    });
                }
            }
        } catch (error) {
            logger.error("INPUT", "AI generation failed", error);

            const template = this.lang?.t("generate-error") ?? "Error: {message}";
            const errorMessage = {
                id: crypto.randomUUID(),
                role: "system",
                content: template.replace("{message}", error.message),
                timestamp: Date.now()
            };

            this.chatManager.addMessage(errorMessage, conversationId);
            if (isStillCurrent()) {
                this.chat.addMessage(errorMessage);
            }
        } finally {
            this.setLoading(false);
            this.inputElement.focus();
        }
    },

    updateSendButton() {
        if (!this.sendButton || !this.inputElement) return;

        const hasText = this.inputElement.value.trim().length > 0;

        this.sendButton.disabled =
            !hasText || this.sendButton.dataset.loading === "true";
    },

    setInputValue(text) {
        if (!this.inputElement) return;

        this.inputElement.value = text ?? "";
        this.updateSendButton();
        this.autoResize();

        this.inputElement.focus();
        this.inputElement.scrollIntoView?.({
            behavior: "smooth",
            block: "nearest"
        });

        this.hideQuickPrompts();
    },

    setLoading(loading) {
        if (!this.sendButton) return;

        this.sendButton.dataset.loading = String(loading);

        if (loading) {
            this.sendButton.innerHTML = `
                <svg class="spinner" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                </svg>
            `;
        } else {
            this.sendButton.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
            `;
        }

        // Habilitado solo si hay texto y no se está generando.
        this.updateSendButton();
    },

    hideQuickPrompts() {
        const quickPrompts = document.querySelector("#quick-prompts");
        if (quickPrompts && !quickPrompts.classList.contains("hidden")) {
            quickPrompts.classList.add("hidden");
        }
    },

    showQuickPrompts() {
        const quickPrompts = document.querySelector("#quick-prompts");
        if (quickPrompts && quickPrompts.classList.contains("hidden")) {
            quickPrompts.classList.remove("hidden");
        }
    },

    autoResize() {
        if (!this.inputElement) return;

        this.inputElement.style.height = "auto";
        const newHeight = Math.min(this.inputElement.scrollHeight, 200);
        this.inputElement.style.height = `${newHeight}px`;
    },

    handleAutoResize() {
        // Initial resize
        this.autoResize();
    }
};

export { input };