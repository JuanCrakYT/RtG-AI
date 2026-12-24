# RtG-AI

**RtG-AI** es un proyecto experimental de inteligencia artificial especializado en **Road to Gramby's**. Su objetivo es crear una IA capaz de comprender las piezas, conexiones y estructuras del juego y generar builds válidas a partir de lenguaje natural.

> **Describe lo que quieres construir. RtG-AI se encarga de convertirlo en una build.**

---

## 🚧 Estado del proyecto

**En desarrollo activo.** El proyecto tiene dos partes que avanzan por separado:

| Parte                             | Carpeta | Estado                                                                                                            |
| :-------------------------------- | :------ | :---------------------------------------------------------------------------------------------------------------- |
| Aplicación web (chat)             | `app/`  | Funcional con un modelo **mock**. 12 idiomas.                                                                     |
| Pipeline de datos y entrenamiento | `dev/`  | Extractor de tokens, generador de dataset (12 idiomas) y ventana de progreso. Faltan tokenizador y entrenamiento. |

El modelo que usa hoy la aplicación **no es una IA generativa real**: sirve para desarrollar y probar la interfaz mientras se construye el sistema de IA.

La aplicación ya cuenta con:

* Interfaz de chat con conversaciones persistentes en el navegador (`localStorage`).
* Borrado de conversaciones deslizando hacia la derecha, con doble confirmación.
* Reinicio de la conversación actual y borrado de todas las conversaciones desde Ajustes.
* Selector de modelos.
* Vista previa de builds con `RtG-Preview` y panel con el JSON de la build (copiar / descargar).
* Prompts sugeridos.
* Interfaz en 12 idiomas: es, en, pt, de, fr, ru, zh, ja, ko, it, tr, pl.
* Tema claro, oscuro o automático.
* Sistema inicial de feedback (👍 / 👎) guardado en la conversación.

---

## 🎯 Objetivo

Interpretar solicitudes como:

> "Hazme un vehículo con cuatro ruedas, un asiento y un motor."

y producir una build válida de Road to Gramby's que pueda visualizarse y usarse en el ecosistema de [`RtG-Format`](https://github.com/JuanCrakYT/RtG-Format).

La IA deberá comprender piezas, propiedades, conexiones, puntos de conexión, UUIDs, CFrames y las relaciones entre piezas.

La intención **no** es crear un sistema de reglas que convierta frases predefinidas en JSON. **RtG-AI debe ser una IA generativa especializada en RtG.**

---

## 🔗 RtG-Format

RtG-AI usa [`RtG-Format`](https://github.com/JuanCrakYT/RtG-Format) como referencia de la estructura de las builds. No inventa su propio formato.

Una build es un arreglo plano de tuplas:

```json
[
  ["Gate-OR", [], {}],
  ["Splitter_1", [["3", "1", 1]], { "RGB": [206, 5, 238] }]
]
```

Cada tupla es `[Tipo, Conexiones, Propiedades]`:

| Posición | Nombre        | Tipo                                          | Significado                                                                                                               |
| :------: | :------------ | :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
|    0     | `Tipo`        | `string`                                      | Nombre del objeto, por ejemplo `"Part"`.                                                                                  |
|    1     | `Conexiones`  | `[[TipoLocal, PuntoPadre, ÍndicePadre], ...]` | A qué objetos se conecta. `TipoLocal` y `PuntoPadre` son strings (por ejemplo `"3"` y `"1"`); `ÍndicePadre` es un entero. |
|    2     | `Propiedades` | `object`                                      | Propiedades del objeto, por ejemplo `{"RGB": [255, 0, 0]}`.                                                               |

Reglas importantes:

* `ÍndicePadre` empieza en **1** y apunta a la posición en el arreglo principal.
* `ÍndicePadre` **puede apuntar hacia adelante** (a un objeto que aparece después). El juego ignora el orden.
* Las tablas vacías de Lua se serializan como `[]` en lugar de `{}`; el pipeline las trata como propiedades vacías.

---

## 🖥️ Aplicación

La aplicación web está en `app/` y usa HTML, CSS y JavaScript estándar (módulos ES), sin frameworks. Se publica en GitHub Pages con `.github/workflows/deploy-pages.yml` cada vez que cambia algo dentro de `app/`.

Para probarla en local hace falta un servidor estático (los módulos ES no funcionan con `file://`):

```bash
cd app
python -m http.server 8000
# abre http://localhost:8000
```

### Estructura

```text
app/
├── assets/
│   └── logo/
│       ├── RtG-AI_dark.svg
│       └── RtG-AI_light.svg
├── src/
│   ├── core/
│   │   ├── ai.js
│   │   ├── chatManager.js
│   │   ├── feedback.js
│   │   ├── log.js
│   │   ├── modelManager.js
│   │   └── storage.js
│   ├── ui/
│   │   ├── chat.js
│   │   ├── drawer.js
│   │   ├── feedback.js
│   │   ├── input.js
│   │   ├── jsonViewer.js
│   │   ├── lang.js
│   │   ├── message.js
│   │   ├── modal.js
│   │   ├── modelSelector.js
│   │   ├── preview.js
│   │   ├── preview.json
│   │   ├── settings.js
│   │   ├── sidebar.js
│   │   ├── suggested.js
│   │   └── suggested.json
│   └── main.js
├── styles/
│   └── main.css
├── index.html
├── lang.json
└── package.json
```

### Separación de responsabilidades

```mermaid
flowchart TD
    subgraph UI["UI (app/src/ui)"]
        Chat[chat / message / input]
        Sidebar[sidebar]
        Panels[settings / jsonViewer / preview]
        Modal[modal]
    end
    subgraph Core["Core (app/src/core)"]
        AI[ai]
        ChatManager[chatManager]
        ModelManager[modelManager]
        Storage[storage]
        Feedback[feedback]
    end
    Chat --> AI
    Chat --> ChatManager
    Sidebar --> ChatManager
    Sidebar --> Modal
    Panels --> ModelManager
    ChatManager --> Storage
    ModelManager --> Storage
    AI --> ModelManager
    Chat --> Feedback
```

Esto permite reemplazar el modelo sin reconstruir la interfaz. Los módulos de UI se comunican por eventos del documento:

| Evento                        | Quién lo emite                | Para qué                                                                    |
| :---------------------------- | :---------------------------- | :-------------------------------------------------------------------------- |
| `rtg-ai:conversation-updated` | `chatManager`                 | Redibujar la lista de conversaciones.                                       |
| `rtg-ai:conversation-changed` | `sidebar`, `settings`, `main` | Cambió la conversación activa: redibujar chat, sugerencias, preview y JSON. |
| `rtg-ai:build-changed`        | `preview`                     | Cambió la build mostrada (`detail.build`, o `null`).                        |
| `rtg-ai:language-changed`     | `settings`                    | Volver a traducir textos generados por JavaScript.                          |
| `rtg-ai:theme-changed`        | `sidebar`, `settings`         | Sincronizar iconos y selección de tema.                                     |
| `rtg-ai:model-selected`       | `modelSelector`, `settings`   | Sincronizar los dos selectores de modelo.                                   |
| `rtg-ai:settings-requested`   | `sidebar`                     | Abrir el panel de ajustes.                                                  |

### Idiomas

Los textos de la interfaz están en `app/lang.json`: un objeto por idioma con **las mismas claves** en los 12 idiomas.

* En el HTML se marcan con `data-i18n` (texto), `data-i18n-aria`, `data-i18n-title` y `data-i18n-placeholder`.
* En JavaScript se leen con `lang.t("clave")`. Los textos con datos variables usan marcadores como `{n}` o `{message}`.
* El idioma se guarda en `localStorage` (`rtg-ai:language`); si no hay uno guardado se usa el del navegador y, si no está soportado, español.
* Para agregar un idioma: añade su bloque completo a `lang.json`, su nombre en `LANGUAGE_NAMES` de `app/src/ui/settings.js` y sus prompts en `app/src/ui/suggested.json`.

Los prompts sugeridos viven en `app/src/ui/suggested.json`, así que agregar o cambiar uno no requiere tocar el código.

### Preview

`app/src/ui/preview.js` carga `RtG-Preview` desde jsDelivr, fijado a un commit de `RtG-Format` que se indica en `app/src/ui/preview.json`. La librería se carga en segundo plano: si el CDN no responde, el chat, el panel JSON y los ajustes siguen funcionando y el panel de preview muestra el error.

El preview se dibuja dentro del panel con `RtGPreview.render(build, { container })`, que devuelve un objeto con `dispose()`. Si actualizas `commit` en `preview.json`, verifica que esa versión de `RtG-Format` soporte la opción `container`.

---

## 🧪 Pipeline de datos (`dev/`)

```mermaid
flowchart LR
    J[dev/json/*.json<br/>builds reales] --> E[extractor]
    E --> T[dev/tokens.json]
    E --> U[dev/unknown-properties.json]
    J --> K[keybinds]
    K --> T
    C[rgb_colors] --> D
    TPL[dataset/templates/*.json] --> D[dataset_generator]
    J --> D
    D --> O[dev/dataset/output/*.jsonl]
```

### Estructura

```text
dev/
├── dataset/
│   ├── colors/
│   │   ├── rgb_colors.md
│   │   └── rgb_colors.py
│   ├── templates/            # una plantilla por idioma (12)
│   │   └── es.json, en.json, pt.json, de.json, fr.json, ru.json,
│   │       zh.json, ja.json, ko.json, it.json, tr.json, pl.json
│   ├── describer.py
│   └── generator.py
├── extractor/
│   ├── extractor.py
│   └── keybinds.py
├── json/                     # builds reales (ver JSON-list.tree)
├── pipeline/
│   ├── orchestrator.py
│   └── stages.py
├── JSON-list.tree
├── launcher.py
├── main.py
├── tokens.json
└── unknown-properties.json
```

Las carpetas de salida (`dev/dataset/output/`, `dev/checkpoints/`, `dev/logs/`) se crean cuando hacen falta y están en `.gitignore`.

### Requisitos

* Python 3.10 o superior.
* Solo para la ventana de progreso: `pip install pygame-ce` (el `pygame` oficial aún no publica ruedas para Python 3.14).

### Ejecutar

```bash
# Ventana con progreso: ESPACIO inicia, R reinicia, ESC sale, 1-9 responde preguntas
python dev/main.py

# Etapas sueltas, sin ventana
python dev/extractor/extractor.py
python dev/extractor/keybinds.py
python dev/dataset/generator.py              # dataset completo
python dev/dataset/generator.py --limit 5    # muestra de 5 builds (*_sample.jsonl)
python dev/dataset/generator.py --estimate   # estima el tamaño sin escribir nada
```

### Etapas del pipeline

| Etapa               | Qué hace                                                                                                            | Escribe                                                           |
| :------------------ | :------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------- |
| `extractor`         | Compara objetos y propiedades de `dev/json/` con `tokens.json`; clasifica lo desconocido y pregunta por lo ambiguo. | `tokens.json`, `unknown-properties.json`                          |
| `keybinds`          | Junta los caracteres usados en `ActivationKey`.                                                                     | `tokens.json` → `Characters.keybinds`                             |
| `rgb_colors`        | Valida la paleta de colores y sus traducciones.                                                                     | —                                                                 |
| `dataset_generator` | Genera ejemplos instrucción → objeto en 12 idiomas.                                                                 | `dev/dataset/output/dataset_<idioma>.jsonl`, `dataset_report.txt` |

**Regla semántica de tipos.** Un número entero en un JSON (`3` o `3.0`) es ambiguo: nunca se asume `Integer`. Va a `Human.Integer` en `unknown-properties.json` para revisión manual. Solo un decimal real (`12.5`) se clasifica solo, como `Number`.

### Formato del dataset

Cada línea de `dataset_<idioma>.jsonl` es un ejemplo:

```json
{
  "language": "es",
  "instruction": "Agrega Splitter_1 con color magenta (206, 5, 238) vinculado a Gate-OR del índice 155 en el punto 1 y conectado a Gate-OR #210 en el punto 2",
  "target": [["Splitter_1", [["3", "1", 155], ["5", "2", 210]], {"RGB": [206, 5, 238]}]],
  "source_file": "7-segment-display.json",
  "object_index": 211
}
```

* `target` es **un** objeto del formato RtG.
* El contexto (los objetos anteriores) no se guarda, para no duplicar datos: se reconstruye con `reconstruct_context(source_file, object_index)` de `dev/dataset/generator.py`.
* **Reordenado.** Antes de generar, cada build se ordena de forma que los padres queden antes que los hijos y se reasignan los `ÍndicePadre`. `reconstruct_context` aplica el mismo orden, así que los índices de `target` son válidos dentro de ese contexto.
* **Objetos omitidos.** Se omiten (y se cuentan en el reporte) los objetos con propiedades que una frase no puede describir y los que forman un ciclo de conexiones o tienen un índice inválido.

El generador se detiene si quedan menos de 2 GB libres en disco. El dataset completo ocupa del orden de 0,8 GB y se reproduce igual en cada corrida (semilla por archivo).

### Protocolo `rtgai://` (opcional, solo Windows)

`dev/launcher.py` permite abrir la ventana del pipeline desde un enlace `rtgai://run` (por ejemplo, escribiéndolo en `Win + R`). La aplicación web **no** lo usa.

```bash
python dev/launcher.py install     # registra el protocolo para tu usuario con las rutas de esta copia
python dev/launcher.py uninstall   # lo quita
```

---

## 🤖 Modelo de IA

Durante el desarrollo la aplicación usa un modelo **mock** (`app/src/core/ai.js`) que devuelve una build de un solo `Part`, coloreado según la palabra de color que encuentre en el mensaje (rojo, verde, azul, amarillo). Sirve para probar el flujo completo: mensajes, builds, preview, JSON y feedback.

El modelo real será un **T5-small** (seq2seq) entrenado con el dataset de `dev/` y con un vocabulario de salida cerrado definido en `dev/tokens.json`.

Arquitectura prevista del runtime:

```mermaid
flowchart TD
    UI[UI RtG-AI] --> MM[Model Manager]
    MM --> RT[Runtime C++]
    RT --> M[Modelo GGUF]
```

Esta arquitectura todavía puede cambiar a medida que avance la investigación.

---

## 💾 Persistencia

La aplicación usa `localStorage` durante esta etapa. Guarda:

| Clave                         | Contenido                                                                      |
| :---------------------------- | :----------------------------------------------------------------------------- |
| `rtg-ai:conversations`        | Conversaciones y mensajes (incluida la build de cada respuesta y su feedback). |
| `rtg-ai:current-conversation` | ID de la conversación activa.                                                  |
| `rtg-ai:language`             | Idioma de la interfaz.                                                         |
| `rtg-ai:theme`                | Tema: `light`, `dark` o `auto`.                                                |
| `rtg-ai:sidebar-width`        | Ancho de la barra lateral.                                                     |
| `rtg-ai-selected-model`       | Modelo elegido.                                                                |

Las conversaciones vacías no se conservan. La persistencia local podrá reemplazarse o complementarse cuando exista un servidor.

---

## 🛣️ Roadmap

### Fase 1 — Aplicación

* [x] Interfaz inicial, chat, sidebar y conversaciones.
* [x] Selector de modelo.
* [x] Preview y panel JSON.
* [x] Prompts sugeridos.
* [x] Sistema inicial de feedback.
* [x] Interfaz en 12 idiomas.
* [ ] Pulido final de la UI.

### Fase 2 — Datos y primer modelo

* [x] Extractor de tokens.
* [x] Generador de dataset en 12 idiomas.
* [ ] Instrucciones cortas (por ejemplo "Part rojo") y con referencias relativas.
* [ ] Tokenizador con los símbolos de `tokens.json`.
* [ ] Entrenamiento de T5-small.
* [ ] Evaluación de calidad con builds reales.

### Fase 3 — Backend

* [ ] Servidor y comunicación entre la aplicación y el modelo.
* [ ] Gestión de sesiones.
* [ ] Feedback conectado al servidor.

### Fase 4 — Runtime especializado

* [ ] Runtime dedicado y modelos GGUF.
* [ ] Optimización de inferencia y ejecución local.

### Fase 5 — IA especializada en RtG

* [ ] Generación de estructuras complejas.
* [ ] Mejor comprensión de conexiones y geometría.
* [ ] Validación y evaluación automática de builds.

---

## 🔬 Filosofía del proyecto

RtG-AI no pretende ser un chatbot que conoce algunos nombres de piezas. El objetivo es construir una IA que pueda **razonar sobre builds de Road to Gramby's**.

Una generación correcta no consiste solo en producir JSON válido. También debe:

1. Comprender qué quiere construir el usuario.
2. Seleccionar las piezas adecuadas.
3. Conectarlas correctamente, respetando puntos de conexión e índices.
4. Asignar propiedades válidas a cada pieza.
5. Producir una build que `RtG-Format` pueda cargar y `RtG-Preview` pueda mostrar.

Los JSON de `dev/json/` son datos de investigación y entrenamiento. No son reglas hardcodeadas dentro de la aplicación.

---

## 📄 Licencia

Consulta el archivo [`LICENSE`](LICENSE).
