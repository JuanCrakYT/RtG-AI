import { ai } from "./core/ai.js";
import { chatManager } from "./core/chatManager.js";
import { feedback } from "./core/feedback.js";
import { modelManager } from "./core/modelManager.js";
import { storage } from "./core/storage.js";
import { logger } from "./core/log.js";

import { chat } from "./ui/chat.js";
import { feedbackUI } from "./ui/feedback.js";
import { input } from "./ui/input.js";
import { jsonViewer } from "./ui/jsonViewer.js";
import { lang } from "./ui/lang.js";
import { modal } from "./ui/modal.js";
import { modelSelector } from "./ui/modelSelector.js";
import { preview } from "./ui/preview.js";
import { settings } from "./ui/settings.js";
import { sidebar } from "./ui/sidebar.js";
import { suggested } from "./ui/suggested.js";


/**
 * RtG-AI application entry point.
 *
 * main.js is responsible for initializing the application
 * and connecting the core and UI modules.
 */

async function initialize() {
    logger.log("INIT", "RtG-AI starting...");

    await storage.initialize();
    await modelManager.initialize();
    await chatManager.initialize();

    await lang.initialize();
    lang.applyToDocument();

    modal.initialize();

    modelSelector.initialize({
        modelManager,
        lang
    });

    sidebar.initialize({
        chatManager
    });

    chat.initialize({
        chatManager,
        feedbackUI,
        lang
    });

    input.initialize({
        ai,
        chatManager,
        modelManager,
        chat,
        preview,
        lang
    });

    // suggested.initialize carga su JSON por red: si falla no debe impedir
    // que el resto de la app termine de iniciar (ya captura sus errores).
    await suggested.initialize({
        input,
        lang
    });

    feedbackUI.initialize({
        feedback,
        chatManager,
        modelManager
    });

    preview.initialize({
        lang
    });

    jsonViewer.initialize({
        lang
    });

    settings.initialize({
        lang,
        modelManager,
        chatManager,
        sidebar
    });

    // Botón "Ver preview" (el panel de preview es lateral, no flotante)
    document.querySelector("#view-preview-button")?.addEventListener("click", () => {
        logger.log("CLICK", 'clicked button "View Preview"');
        if (preview.isOpen()) {
            preview.hide();
        } else {
            preview.show();
        }
    });

    // Botón "Reiniciar conversación": vacía los mensajes del chat actual.
    document.querySelector("#reset-button")?.addEventListener("click", async () => {
        logger.log("CLICK", 'clicked button "Reset conversation"');
        const current = chatManager.getCurrentConversation();
        if (!current || current.messages.length === 0) return;

        const confirmed = await modal.confirm({
            title: lang.t("restart-ask"),
            message: lang.t("delete-chat_undone"),
            confirmText: lang.t("delete-chat_yes"),
            cancelText: lang.t("delete-chat_no"),
            danger: true
        });
        if (!confirmed) return;

        chatManager.resetConversation(current.id);
        notifyConversationChanged();
    });

    syncConversationState();

    // Cambiar de conversación actualiza chat, sugerencias, preview y JSON.
    document.addEventListener("rtg-ai:conversation-changed", syncConversationState);

    logger.log("INIT", "RtG-AI ready.");
}


/**
 * Sincroniza lo que depende de la conversación activa:
 * sugerencias rápidas y build mostrada en preview / JSON.
 */
function syncConversationState() {
    const conversation = chatManager.getCurrentConversation();

    if (!conversation || conversation.messages.length === 0) {
        input.showQuickPrompts();
    } else {
        input.hideQuickPrompts();
    }

    preview.setBuild(conversation ? chatManager.getLastBuild(conversation.id) : null);
}

function notifyConversationChanged() {
    document.dispatchEvent(
        new CustomEvent("rtg-ai:conversation-changed", {
            detail: { conversation: chatManager.getCurrentConversation() }
        })
    );
}


/**
 * Start the application.
 */

initialize().catch((error) => {
    logger.error("INIT", "Failed to initialize RtG-AI", error);

    document.body.classList.add("app-error");

    const message = document.createElement("div");
    message.className = "error-message";

    const title = document.createElement("h2");
    title.textContent = "RtG-AI could not start";

    const detail = document.createElement("p");
    detail.textContent = String(error?.message ?? error);

    message.append(title, detail);
    document.body.appendChild(message);
});
