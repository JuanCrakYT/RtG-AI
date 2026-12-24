/**
 * jsonViewer.js
 *
 * Panel "BUILD JSON": muestra la build actual, la copia al portapapeles o la
 * descarga como archivo. La build llega por el evento `rtg-ai:build-changed`
 * (lo emite preview.js), así que no depende de que el previewer haya cargado.
 */

import { createDrawer } from "./drawer.js";
import { logger } from "../core/log.js";

const jsonViewer = {
    lang: null,
    drawer: null,
    output: null,
    count: null,
    copyButton: null,
    downloadButton: null,
    build: null,
    copyTimer: null,

    initialize({ lang }) {
        logger.log("INIT", "jsonViewer initializing");
        this.lang = lang;

        const element = document.querySelector("#json-drawer");
        const openButton = document.querySelector("#view-json-button");

        this.output = document.querySelector("#json-output code");
        this.count = document.querySelector("#json-object-count");
        this.copyButton = document.querySelector("#copy-json-button");
        this.downloadButton = document.querySelector("#download-json-button");

        if (!this.output || !this.count || !this.copyButton || !this.downloadButton) {
            throw new Error("JSON viewer elements not found.");
        }

        this.drawer = createDrawer({
            name: "json",
            element,
            closeButton: document.querySelector("#close-json-button"),
            openButtons: [openButton]
        });

        openButton?.addEventListener("click", () => {
            logger.log("CLICK", 'clicked button "View JSON"');
            this.drawer.toggle();
        });

        this.copyButton.addEventListener("click", () => this.copy());
        this.downloadButton.addEventListener("click", () => this.download());

        document.addEventListener("rtg-ai:build-changed", (event) => {
            this.setBuild(event.detail?.build ?? null);
        });

        document.addEventListener("rtg-ai:language-changed", () => this.updateCount());

        this.setBuild(null);
        logger.log("INIT", "jsonViewer initialized");
    },

    setBuild(build) {
        this.build = Array.isArray(build) ? build : null;
        this.output.textContent = this.build ? JSON.stringify(this.build, null, 2) : "[]";
        this.copyButton.disabled = !this.build;
        this.downloadButton.disabled = !this.build;
        this.updateCount();
    },

    updateCount() {
        const total = this.build?.length ?? 0;
        this.count.textContent = this.lang.t("objects-count").replace("{n}", String(total));
    },

    async copy() {
        if (!this.build) return;

        try {
            await navigator.clipboard.writeText(JSON.stringify(this.build, null, 2));
            this.flash(this.lang.t("copied"));
        } catch (error) {
            logger.error("JSON", "Failed to copy build", error);
        }
    },

    flash(text) {
        const original = this.lang.t("copy-json");
        this.copyButton.textContent = text;
        clearTimeout(this.copyTimer);
        this.copyTimer = setTimeout(() => {
            this.copyButton.textContent = this.lang.t("copy-json", original);
        }, 1200);
    },

    download() {
        if (!this.build) return;

        const blob = new Blob([JSON.stringify(this.build, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "rtg-ai-build.json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
};

export { jsonViewer };
