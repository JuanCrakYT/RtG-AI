import { logger } from "../core/log.js";

const feedbackUI = {
    feedback: null,
    chatManager: null,
    modelManager: null,

    initialize({ feedback, chatManager, modelManager }) {
        this.feedback = feedback;
        this.chatManager = chatManager;
        this.modelManager = modelManager;
    },

    handle({ message, rating }) {
        if (!this.feedback || !this.chatManager) return;

        const conversation = this.chatManager.getCurrentConversation();
        if (!conversation) return;

        logger.log("FEEDBACK", `rating=${rating} for message ${message.id}`);

        // Si ya tenía esa misma valoración, volver a pulsarla no hace nada.
        if (message.feedback === rating) return;

        // El modelo que respondió (el guardado en el mensaje, o el actual).
        const model = message.model ?? this.modelManager?.getCurrent()?.id ?? null;

        this.feedback
            .submit({
                messageId: message.id,
                model,
                rating,
                metadata: { conversationId: conversation.id }
            })
            .catch((error) => {
                logger.error("FEEDBACK", "Failed to submit feedback", error);
            });

        message.feedback = rating;
        this.chatManager.persist();

        const messageElement = document.querySelector(
            `[data-message-id="${CSS.escape(message.id)}"]`
        );

        if (messageElement) {
            const upButton = messageElement.querySelector('.feedback-button[data-rating="1"]');
            const downButton = messageElement.querySelector('.feedback-button[data-rating="-1"]');

            if (upButton) {
                upButton.classList.toggle("active", rating === 1);
            }
            if (downButton) {
                downButton.classList.toggle("active", rating === -1);
            }
        }
    }
};

export { feedbackUI };