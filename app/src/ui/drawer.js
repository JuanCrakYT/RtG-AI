/**
 * drawer.js
 *
 * Comportamiento común de los paneles laterales flotantes (ajustes, JSON):
 * abrir/cerrar con aria-hidden, cerrar con Escape o clic fuera, y que solo
 * haya uno abierto a la vez (todos viven pegados a la derecha).
 */

import { logger } from "../core/log.js";

const registry = new Set();

function createDrawer({ name, element, closeButton, openButtons = [], onOpen = null }) {
    if (!element) throw new Error(`Drawer "${name}" element not found.`);

    const drawer = {
        name,
        element,

        isOpen() {
            return element.classList.contains("open");
        },

        open() {
            if (drawer.isOpen()) return;
            for (const other of registry) {
                if (other !== drawer) other.close();
            }
            logger.log("DRAWER", `${name} opened`);
            element.classList.add("open");
            element.setAttribute("aria-hidden", "false");
            onOpen?.();
            element.querySelector("button, select, input, [href], [tabindex]:not([tabindex='-1'])")?.focus();
        },

        close() {
            if (!drawer.isOpen()) return;
            logger.log("DRAWER", `${name} closed`);
            element.classList.remove("open");
            element.setAttribute("aria-hidden", "true");
        },

        toggle() {
            drawer.isOpen() ? drawer.close() : drawer.open();
        }
    };

    closeButton?.addEventListener("click", () => drawer.close());

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && drawer.isOpen()) drawer.close();
    });

    // Clic fuera: ni dentro del panel, ni en sus botones de apertura, ni en un modal.
    document.addEventListener("pointerdown", (event) => {
        if (!drawer.isOpen()) return;
        const target = event.target;
        if (!(target instanceof Node)) return;
        if (element.contains(target)) return;
        if (openButtons.some((button) => button?.contains(target))) return;
        if (target instanceof Element && target.closest(".modal-overlay")) return;
        drawer.close();
    });

    registry.add(drawer);
    return drawer;
}

export { createDrawer };
