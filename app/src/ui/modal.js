/**
 * modal.js
 *
 * Utilidad de diálogos modales accesibles (confirm / prompt).
 * Un solo overlay compartido; cada show() reemplaza el contenido anterior.
 *
 * Reglas que evitan los bugs clásicos de este patrón:
 * - El vaciado del overlay tras la animación de cierre se cancela si mientras
 *   tanto se abrió otro modal (confirm -> prompt encadenados).
 * - Todo modal se puede cerrar con Escape, con el botón de cancelar o
 *   haciendo clic fuera de la ventana.
 * - Escape lo consume el modal (no cierra además los drawers de debajo).
 * - El foco queda atrapado dentro del modal mientras está abierto.
 */

import { logger } from "../core/log.js";

const CLOSE_ANIMATION_MS = 200;
const FOCUSABLE =
    "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

const modal = {
    overlay: null,
    currentModal: null,
    previousFocus: null,
    _initialized: false,
    _clearTimer: null,
    _focusRafId: null,

    initialize() {
        if (this._initialized) {
            logger.debug("MODAL", "already initialized, skipping");
            return;
        }
        logger.log("INIT", "modal initializing");

        this.createOverlay();

        this.boundKeyDown = (event) => this.handleKeyDown(event);
        this.boundFocusIn = (event) => this.handleFocusIn(event);

        // Clic en el fondo (fuera de la ventana) = cancelar.
        // Se usa mousedown+click sobre el mismo objetivo para que arrastrar
        // un texto desde dentro del input hacia afuera no cierre el modal.
        let pressedOnBackdrop = false;
        this.overlay.addEventListener("mousedown", (event) => {
            pressedOnBackdrop = event.target === this.overlay;
        });
        this.overlay.addEventListener("click", (event) => {
            if (pressedOnBackdrop && event.target === this.overlay) {
                this.close(false);
            }
            pressedOnBackdrop = false;
        });

        this._initialized = true;
        logger.log("INIT", "modal initialized");
    },

    createOverlay() {
        if (this.overlay) return;
        this.overlay = document.createElement("div");
        this.overlay.className = "modal-overlay";
        this.overlay.setAttribute("aria-hidden", "true");
        document.body.appendChild(this.overlay);
    },

    isOpen() {
        return this.currentModal !== null;
    },

    show(content, options = {}) {
        if (!this._initialized) this.initialize();

        // Si ya hay un modal abierto se cierra como cancelado antes de abrir otro.
        if (this.currentModal) {
            this.close(false, { restoreFocus: false });
        }

        return new Promise((resolve) => {
            // Cancela el vaciado pendiente de un cierre anterior: si no, borraría
            // el contenido de ESTE modal 200 ms después de abrirlo.
            this._cancelPendingClear();

            const isFirstFocus = !this.previousFocus || !this.previousFocus.isConnected;
            if (isFirstFocus) {
                this.previousFocus = document.activeElement;
            }

            const modalElement = document.createElement("div");
            modalElement.className = "modal";
            modalElement.setAttribute("role", options.role || "dialog");
            modalElement.setAttribute("aria-modal", "true");

            if (options.className) {
                modalElement.classList.add(options.className);
            }

            modalElement.innerHTML = content;

            const title = modalElement.querySelector(".modal-title");
            if (title) {
                title.id = `modal-title-${Date.now()}`;
                modalElement.setAttribute("aria-labelledby", title.id);
            }

            this.overlay.replaceChildren(modalElement);
            this.overlay.setAttribute("aria-hidden", "false");
            this.overlay.classList.add("visible");
            document.body.classList.add("modal-open");

            // Captura: el modal ve las teclas antes que los drawers de debajo.
            document.addEventListener("keydown", this.boundKeyDown, true);
            document.addEventListener("focusin", this.boundFocusIn, true);

            const confirmButton = modalElement.querySelector("[data-modal-confirm]");
            const cancelButton = modalElement.querySelector("[data-modal-cancel]");

            const handleConfirm = () => this.close(true);
            const handleCancel = () => this.close(false);

            confirmButton?.addEventListener("click", handleConfirm);
            cancelButton?.addEventListener("click", handleCancel);

            this.currentModal = {
                element: modalElement,
                resolve,
                onClose: options.onClose,
                getValue: options.getValue,
            };

            // Se enfoca después de pintar. Prioridad: input > cancelar > primer botón.
            const focusTarget =
                modalElement.querySelector("input, textarea, select") ||
                cancelButton ||
                modalElement.querySelector(FOCUSABLE);
            this._focusRafId = requestAnimationFrame(() => {
                this._focusRafId = null;
                focusTarget?.focus();
            });

            options.onShow?.(modalElement);
        });
    },

    /**
     * Cierra el modal actual y resuelve su promesa.
     * `result`: true (confirmar), false (cancelar). Si el modal define getValue,
     * se evalúa ANTES de desmontar el DOM y se pasa como segundo dato interno.
     */
    close(result = false, { restoreFocus = true } = {}) {
        const current = this.currentModal;
        if (!current) return;
        this.currentModal = null;

        if (this._focusRafId !== null) {
            cancelAnimationFrame(this._focusRafId);
            this._focusRafId = null;
        }

        // El valor se lee mientras el DOM sigue montado.
        const value = result === true && current.getValue ? current.getValue(current.element) : undefined;

        document.removeEventListener("keydown", this.boundKeyDown, true);
        document.removeEventListener("focusin", this.boundFocusIn, true);

        this.overlay.classList.remove("visible");
        this.overlay.setAttribute("aria-hidden", "true");
        document.body.classList.remove("modal-open");

        // Vacía el overlay cuando termina la animación, salvo que se abra otro modal.
        this._clearTimer = setTimeout(() => {
            this._clearTimer = null;
            if (!this.currentModal) {
                this.overlay.replaceChildren();
            }
        }, CLOSE_ANIMATION_MS);

        if (restoreFocus) {
            const target = this.previousFocus;
            this.previousFocus = null;
            if (target && target.isConnected) target.focus();
        }

        try {
            current.onClose?.(result);
        } catch (error) {
            logger.error("MODAL", "onClose handler failed", error);
        }

        logger.log("MODAL", result === true ? "user confirmed" : "user cancelled");
        current.resolve(result === true ? { confirmed: true, value } : { confirmed: false, value: undefined });
    },

    _cancelPendingClear() {
        if (this._clearTimer !== null) {
            clearTimeout(this._clearTimer);
            this._clearTimer = null;
        }
    },

    handleKeyDown(event) {
        if (!this.currentModal) return;

        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation(); // no cierra además drawers/sidebar
            this.close(false);
            return;
        }

        if (event.key === "Tab") {
            this.trapTab(event);
        }
    },

    trapTab(event) {
        const focusable = [...this.currentModal.element.querySelectorAll(FOCUSABLE)];
        if (focusable.length === 0) {
            event.preventDefault();
            return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;

        if (event.shiftKey && (active === first || !this.currentModal.element.contains(active))) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (active === last || !this.currentModal.element.contains(active))) {
            event.preventDefault();
            first.focus();
        }
    },

    // Si el foco escapa del modal (clic en la página, lector de pantalla), lo devuelve.
    handleFocusIn(event) {
        if (!this.currentModal) return;
        const element = this.currentModal.element;
        if (!element.contains(event.target)) {
            (element.querySelector(FOCUSABLE) || element).focus();
        }
    },

    /**
     * Confirmación Sí/No. Devuelve true solo si el usuario confirma.
     * Todos los textos son texto plano (se escapan), nunca HTML del llamador.
     */
    async confirm(options = {}) {
        const {
            title = "",
            message = "",
            confirmText = "OK",
            cancelText = "Cancel",
            danger = false,
            icon = null,
        } = options;

        logger.log("MODAL", "opened confirm dialog");
        const iconHtml = icon ? `<div class="modal-icon">${icon}</div>` : "";

        const content = `
            <div class="modal-content ${danger ? "modal-danger" : ""}">
                ${iconHtml}
                ${title ? `<h2 class="modal-title">${escapeHtml(title)}</h2>` : ""}
                ${message ? `<p class="modal-message">${escapeHtml(message)}</p>` : ""}
                <div class="modal-actions">
                    <button type="button" class="modal-button modal-button-confirm ${danger ? "danger" : ""}" data-modal-confirm>${escapeHtml(confirmText)}</button>
                    <button type="button" class="modal-button modal-button-cancel" data-modal-cancel>${escapeHtml(cancelText)}</button>
                </div>
            </div>
        `;

        const { confirmed } = await this.show(content);
        return confirmed;
    },

    /**
     * Pide un texto. Devuelve el string escrito si se confirma, o null si se cancela.
     * `messageHtml` es HTML ya construido por el llamador (debe escapar lo suyo);
     * `message` es texto plano.
     * `validate(value)` devuelve true si es válido, o un string con el error a mostrar.
     */
    async prompt(options = {}) {
        const {
            title = "",
            message = "",
            messageHtml = "",
            placeholder = "",
            inputType = "text",
            confirmText = "OK",
            cancelText = "Cancel",
            validate = null,
            errorMessage = "",
        } = options;

        logger.log("MODAL", "opened prompt dialog");
        const inputId = `modal-prompt-input-${Date.now()}`;
        const body = messageHtml || (message ? escapeHtml(message) : "");

        const content = `
            <div class="modal-content modal-prompt">
                ${title ? `<h2 class="modal-title">${escapeHtml(title)}</h2>` : ""}
                ${body ? `<p class="modal-message">${body}</p>` : ""}
                <div class="modal-input-wrapper">
                    <input
                        type="${escapeHtml(inputType)}"
                        id="${inputId}"
                        class="modal-input"
                        placeholder="${escapeHtml(placeholder)}"
                        autocomplete="off"
                        spellcheck="false"
                        inputmode="${inputType === "number" ? "numeric" : "text"}"
                    >
                    <p class="modal-error" aria-live="polite"></p>
                </div>
                <div class="modal-actions">
                    <button type="button" class="modal-button modal-button-confirm" data-modal-confirm disabled>${escapeHtml(confirmText)}</button>
                    <button type="button" class="modal-button modal-button-cancel" data-modal-cancel>${escapeHtml(cancelText)}</button>
                </div>
            </div>
        `;

        const { confirmed, value } = await this.show(content, {
            getValue: (element) => element.querySelector(`#${inputId}`)?.value ?? "",
            onShow: (element) => {
                const input = element.querySelector(`#${inputId}`);
                const confirmButton = element.querySelector("[data-modal-confirm]");
                const errorElement = element.querySelector(".modal-error");

                const check = () => {
                    const raw = input.value;
                    let valid;
                    let error = "";

                    if (validate) {
                        const verdict = validate(raw);
                        valid = verdict === true;
                        error = valid ? "" : (typeof verdict === "string" ? verdict : errorMessage);
                    } else {
                        valid = raw.trim().length > 0;
                    }

                    confirmButton.disabled = !valid;
                    // El error solo se muestra cuando ya escribió algo.
                    errorElement.textContent = raw.length > 0 ? error : "";
                };

                input.addEventListener("input", check);
                input.addEventListener("keydown", (event) => {
                    if (event.key === "Enter" && !confirmButton.disabled) {
                        event.preventDefault();
                        confirmButton.click();
                    }
                });
            },
        });

        return confirmed ? value : null;
    },
};

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

export { modal };
