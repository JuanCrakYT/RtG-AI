const PREVIEW_CONFIG_URL = "./src/ui/preview.json";

import { logger } from "../core/log.js";

const preview = {
    mount: null,
    objectCount: null,
    placeholder: null,
    lang: null,
    drawer: null,
    closeButton: null,
    clearButton: null,
    viewPreviewButton: null,

    currentBuild: null,
    config: null,
    ready: false,
    loadingPromise: null,
    hasPendingUpdate: false,
    previewHandle: null,
    renderGeneration: 0,

    async initialize({ lang } = {}) {
        logger.log("INIT", "preview initializing");
        this.lang = lang || null;

        this.drawer = document.querySelector("#preview-drawer");
        this.mount = document.querySelector("#rtg-preview-mount");
        this.objectCount = document.querySelector("#object-count");
        this.placeholder = this.mount?.querySelector(".preview-placeholder");
        this.closeButton = document.querySelector("#close-preview-button");
        this.clearButton = document.querySelector("#clear-preview-button");
        this.viewPreviewButton = document.querySelector("#view-preview-button");

        if (!this.drawer) {
            throw new Error("Preview drawer not found.");
        }

        if (!this.mount) {
            throw new Error("RtG preview mount not found.");
        }

        if (!this.closeButton) {
            throw new Error("Close preview button not found.");
        }

        if (!this.clearButton) {
            throw new Error("Clear preview button not found.");
        }

        this.applyTranslations();
        this.bindEvents();

        document.addEventListener("rtg-ai:language-changed", () => {
            this.applyTranslations();
            this.updateObjectCount(this.currentBuild ?? []);
        });

        // La librería viene de un CDN: se carga en segundo plano. Si fallara,
        // el resto de la app (chat, JSON, ajustes) debe seguir funcionando; el
        // error se muestra solo al intentar renderizar.
        this.loadPreviewer().catch((error) => {
            logger.error("PREVIEW", "Previewer failed to load (will retry on render)", error);
        });

        logger.log("INIT", "preview initialized");
    },

    t(key, fallback) {
        if (this.lang && typeof this.lang.t === "function") {
            return this.lang.t(key, fallback);
        }

        return fallback ?? key;
    },

    applyTranslations() {
        if (!this.placeholder || this.placeholder.dataset.state === "error") return;

        const title = this.placeholder.querySelector("strong");
        const instruction = this.placeholder.querySelector("span");

        if (title) {
            title.textContent = this.t("no-build", "No build yet");
        }

        if (instruction) {
            instruction.textContent = this.t(
                "no-build-instruction",
                "Generate a build to see it here."
            );
        }
    },

    bindEvents() {
        this.closeButton.addEventListener("click", () => {
            logger.log("CLICK", 'clicked button "Close Preview"');
            this.hide();
        });

        this.clearButton.addEventListener("click", () => {
            logger.log("CLICK", 'clicked button "Clear Preview"');
            this.clear();
        });
    },

    async loadPreviewer() {
        if (this.ready && window.RtGPreview) {
            return;
        }

        if (this.loadingPromise) {
            return this.loadingPromise;
        }

        logger.log("PREVIEW", "loading previewer");
        this.loadingPromise = this.loadPreviewerFromConfig();

        try {
            await this.loadingPromise;
        } finally {
            this.loadingPromise = null;
        }
    },

    async loadPreviewerFromConfig() {
        const response = await fetch(PREVIEW_CONFIG_URL);

        if (!response.ok) {
            throw new Error(
                `Failed to load preview configuration: ${response.status}`
            );
        }

        const config = await response.json();

        this.validateConfig(config);

        this.config = config;

        if (window.RtGPreview) {
            this.ready = true;
            logger.log("PREVIEW", "previewer ready (already loaded)");
            return;
        }

        const url =
            `https://cdn.jsdelivr.net/gh/` +
            `${config.repository}@${config.commit}` +
            `/RtG-Preview/preview.js`;

        await this.loadScript(url);

        if (!window.RtGPreview) {
            throw new Error(
                "RtGPreview was not defined after loading preview.js."
            );
        }

        this.ready = true;
        logger.log("PREVIEW", "previewer loaded and ready");
    },

    loadScript(url) {
        return new Promise((resolve, reject) => {
            const existingScript = document.querySelector(
                `script[src="${url}"]`
            );

            if (existingScript) {
                existingScript.addEventListener("load", resolve, {
                    once: true
                });

                existingScript.addEventListener("error", () => {
                    reject(
                        new Error(
                            `Failed to load RtG-Preview from ${url}`
                        )
                    );
                }, {
                    once: true
                });

                return;
            }

            const script = document.createElement("script");

            script.src = url;
            script.async = false;

            script.addEventListener("load", resolve, {
                once: true
            });

            script.addEventListener("error", () => {
                reject(
                    new Error(
                        `Failed to load RtG-Preview from ${url}`
                    )
                );
            }, {
                once: true
            });

            document.head.appendChild(script);
        });
    },

    validateConfig(config) {
        if (!config || typeof config !== "object") {
            throw new Error("Invalid RtG-Preview configuration.");
        }

        if (
            typeof config.repository !== "string" ||
            !config.repository.trim()
        ) {
            throw new Error(
                "RtG-Preview configuration is missing repository."
            );
        }

        if (
            typeof config.commit !== "string" ||
            !config.commit.trim()
        ) {
            throw new Error(
                "RtG-Preview configuration is missing commit."
            );
        }

        if (
            typeof config.branch !== "string" ||
            !config.branch.trim()
        ) {
            throw new Error(
                "RtG-Preview configuration is missing branch."
            );
        }
    },

    /**
     * Guarda la build actual y avisa (rtg-ai:build-changed) a quien la muestre,
     * como el panel JSON. No dibuja nada.
     */
    setCurrentBuild(build) {
        this.currentBuild = Array.isArray(build) ? build : null;
        this.updateObjectCount(this.currentBuild ?? []);

        document.dispatchEvent(
            new CustomEvent("rtg-ai:build-changed", {
                detail: { build: this.currentBuild }
            })
        );
    },

    /**
     * Cambia la build mostrada sin marcarla como "nueva" (p. ej. al cambiar de
     * conversación). Con null deja el preview vacío.
     */
    setBuild(build) {
        if (!Array.isArray(build)) {
            this.clear();
            return;
        }

        this.setCurrentBuild(build);
        this.hasPendingUpdate = false;
        this.updateIndicator();

        if (this.isOpen()) {
            this.render(build).catch(() => {
                // Error ya registrado y mostrado en render()
            });
        }
    },

    /**
     * Genera/dibuja una build recién creada. Si el panel está cerrado, solo
     * marca el botón de preview como "con novedades".
     */
    async render(build) {
        if (!Array.isArray(build)) {
            throw new TypeError("RtG build must be an array.");
        }

        this.setCurrentBuild(build);

        if (this.isOpen()) {
            this.hasPendingUpdate = false;
            this.updateIndicator();
            this.hidePlaceholder();

            logger.log("PREVIEW", `rendering build with ${build.length} objects`);
            try {
                if (!this.ready) {
                    await this.loadPreviewer();
                }
                await this.renderToMount(build);
                logger.log("PREVIEW", "render completed");
            } catch (error) {
                logger.error("PREVIEW", "Failed to render RtG build", error);
                this.showError(error);
                throw error;
            }
        } else {
            this.markPendingUpdate();
        }
    },

    async renderToMount(build) {
        const generation = ++this.renderGeneration;

        if (this.previewHandle) {
            this.previewHandle.dispose();
            this.previewHandle = null;
        }

        let instance;
        try {
            instance = await window.RtGPreview.render(build, {
                container: this.mount
            });
        } catch (error) {
            this.previewHandle = null;
            throw error;
        }

        if (generation !== this.renderGeneration) {
            instance.dispose();
            return;
        }

        this.previewHandle = instance;
    },

    clear() {
        logger.log("PREVIEW", "cleared preview");
        this.hasPendingUpdate = false;
        this.updateIndicator();
        this.renderGeneration++;

        this.setCurrentBuild(null);
        this.disposePreview();
    },

    getBuild() {
        return this.currentBuild;
    },

    getConfig() {
        return this.config;
    },

    updateObjectCount(build) {
        if (!this.objectCount) return;

        this.objectCount.textContent = this.t("objects-count", "Objects: {n}")
            .replace("{n}", String(build.length));
    },

    hidePlaceholder() {
        if (!this.placeholder) return;

        this.placeholder.hidden = true;
    },

    showError(error) {
        if (!this.placeholder) return;

        // El placeholder se reutiliza para mostrar el error dentro del panel.
        this.placeholder.hidden = false;
        this.placeholder.dataset.state = "error";
        this.placeholder.querySelector("strong").textContent =
            this.t("preview-error", "The build could not be rendered.");
        this.placeholder.querySelector("span").textContent = error?.message ?? "";
    },

    markPendingUpdate() {
        this.hasPendingUpdate = true;
        this.updateIndicator();
    },

    updateIndicator() {
        if (!this.viewPreviewButton) return;

        if (this.hasPendingUpdate) {
            this.viewPreviewButton.classList.add("has-update");
        } else {
            this.viewPreviewButton.classList.remove("has-update");
        }
    },

    show() {
        if (!this.drawer) return;

        logger.log("PREVIEW", "opened");
        this.drawer.classList.add("open");
        this.drawer.setAttribute("aria-hidden", "false");
        document.getElementById("app")?.classList.add("has-preview");

        this.hasPendingUpdate = false;
        this.updateIndicator();

        if (this.currentBuild) {
            this.render(this.currentBuild).catch(() => {
                // Error already logged in render()
            });
        }
    },

    hide() {
        if (!this.drawer) return;

        logger.log("PREVIEW", "closed");
        this.renderGeneration++;
        this.disposePreview();

        this.drawer.classList.remove("open");
        this.drawer.setAttribute("aria-hidden", "true");
        document.getElementById("app")?.classList.remove("has-preview");
    },

    disposePreview() {
        if (this.previewHandle) {
            logger.debug("PREVIEW", "disposed preview instance");
            this.previewHandle.dispose();
            this.previewHandle = null;
        }

        if (this.mount) {
            this.mount.replaceChildren();

            // Solo clases: los estilos viven en main.css (los inline ignoraban [hidden]).
            const placeholder = document.createElement("div");
            placeholder.className = "preview-placeholder";
            placeholder.innerHTML = `
                <div class="placeholder-icon">+</div>
                <div>
                    <strong data-i18n="no-build"></strong>
                    <span data-i18n="no-build-instruction"></span>
                </div>
            `;
            // render() lo oculta justo antes de dibujar una build.
            placeholder.hidden = false;
            this.mount.appendChild(placeholder);
            this.placeholder = placeholder;
            this.applyTranslations();
        }
    },

    isOpen() {
        return this.drawer?.classList.contains("open") ?? false;
    }
};

export { preview };