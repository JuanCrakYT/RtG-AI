import { logger } from "../core/log.js";

const modelSelector = {
    modelManager: null,
    selectElement: null,
    headerContainer: null,

    lang: null,

    initialize({ modelManager, lang }) {
        logger.log("INIT", "modelSelector initializing");
        this.modelManager = modelManager;
        this.lang = lang;
        this.headerContainer = document.querySelector("#header-model-selector");

        if (!this.headerContainer) {
            throw new Error("Header model selector container not found.");
        }

        this.render();

        // Si el modelo cambia desde Ajustes, este selector se sincroniza.
        document.addEventListener("rtg-ai:model-selected", () => {
            const current = this.modelManager.getCurrent();
            if (this.selectElement && current) this.selectElement.value = current.id;
        });
        document.addEventListener("rtg-ai:language-changed", () => this.render());

        logger.log("INIT", "modelSelector initialized");
    },

    render() {
        const models = this.modelManager.list();
        const currentModel = this.modelManager.getCurrent();

        this.headerContainer.innerHTML = `
            <select id="model-selector" aria-label="${escapeHtml(this.label())}">
                ${models.map(model => `
                    <option value="${escapeHtml(model.id)}" ${currentModel?.id === model.id ? "selected" : ""} ${!model.available ? "disabled" : ""}>
                        ${escapeHtml(model.name)}
                    </option>
                `).join("")}
            </select>
        `;

        this.selectElement = document.querySelector("#model-selector");
        this.selectElement?.addEventListener("change", async () => {
            logger.log("CLICK", `changed model to ${this.selectElement.value}`);
            await this.select(this.selectElement.value);
        });
    },

    label() {
        return this.lang?.t("select-model", "Select model") ?? "Select model";
    },

    async select(modelId) {
        try {
            logger.log("MODEL", `selecting model ${modelId}`);
            const model = await this.modelManager.select(modelId);

            if (this.selectElement) {
                this.selectElement.value = model.id;
            }

            const conversationEvent = new CustomEvent(
                "rtg-ai:model-selected",
                {
                    detail: {
                        model
                    }
                }
            );

            document.dispatchEvent(conversationEvent);
        } catch (error) {
            logger.error("MODEL", "Failed to select AI model", error);

            this.render();
        }
    },

    refresh() {
        this.render();
    },

    getSelectedModel() {
        return this.modelManager.getCurrent();
    }
};

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

export { modelSelector };