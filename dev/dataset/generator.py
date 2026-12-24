"""
dev/dataset/generator.py

Recorre dev/json/*.json, y por cada objeto de cada build real genera
múltiples frases (los 12 idiomas de LANGUAGES) describiendo su adición, usando
describer.py. Escribe el dataset como JSONL en dev/dataset/output/ junto con
un reporte de texto (dataset_report.txt).

Antes de generar, cada build se reordena topológicamente (padres antes que
hijos) y se remapean los ÍndicePadre. El formato permite referencias hacia
adelante y el juego ignora el orden, pero un ejemplo solo puede describir
padres que ya existen en su contexto; sin reordenar se perdía más de la mitad
de los objetos.

Uso suelto:
    python dev/dataset/generator.py              # dataset completo
    python dev/dataset/generator.py --limit 5    # muestra de 5 archivos -> *_sample.jsonl
    python dev/dataset/generator.py --estimate   # estima el tamaño sin escribir nada
"""

import heapq
import json
import os
import random
import shutil
import sys
import time
from collections import Counter
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor, as_completed


sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from extractor.extractor import JSON_DIR, load_json, get_top_level_build
from dataset.describer import describe_object, normalize_properties, has_complex_properties

DATASET_DIR = Path(__file__).resolve().parent
TEMPLATES_DIR = DATASET_DIR / "templates"
OUTPUT_DIR = DATASET_DIR / "output"

LANGUAGES = ["es", "en", "pt", "de", "fr", "ru", "zh", "ja", "ko", "it", "tr", "pl"]
VARIATIONS_PER_OBJECT = 6  # con 12 idiomas, 20 pesaría varios GB
MIN_FREE_BYTES = 2 * 1024 ** 3  # si el disco baja de 2 GB libres, se detiene
DEFAULT_MAX_WORKERS = 4  # cada worker re-importa main.py (y pygame) en Windows; súbelo si te sobra RAM


def load_templates():
    templates = {}
    for lang in LANGUAGES:
        templates[lang] = load_json(TEMPLATES_DIR / f"{lang}.json", None)
        if templates[lang] is None:
            raise FileNotFoundError(f"Falta dev/dataset/templates/{lang}.json")
    return templates


def _valid_parent_index(index, size):
    return isinstance(index, int) and not isinstance(index, bool) and 1 <= index <= size


def reorder_build(build):
    """Orden topológico estable (Kahn, desempata por posición original): cada
    objeto queda después de todos sus padres, y los ÍndicePadre se remapean al
    orden nuevo. Los índices inválidos se dejan tal cual (se omiten luego en
    resolve_parents) y los ciclos se anexan al final en su orden original."""
    size = len(build)
    parents_of = []
    for _type, connections, _props in build:
        parents = set()
        for entry in connections:
            if isinstance(entry, list) and len(entry) == 3 and _valid_parent_index(entry[2], size):
                parents.add(entry[2] - 1)
        parents_of.append(parents)

    children_of = [[] for _ in range(size)]
    pending = [0] * size
    for child, parents in enumerate(parents_of):
        parents.discard(child)  # auto-referencia: no es un padre real
        pending[child] = len(parents)
        for parent in parents:
            children_of[parent].append(child)

    ready = [i for i in range(size) if pending[i] == 0]
    heapq.heapify(ready)
    order = []
    while ready:
        node = heapq.heappop(ready)
        order.append(node)
        for child in children_of[node]:
            pending[child] -= 1
            if pending[child] == 0:
                heapq.heappush(ready, child)

    placed = set(order)
    order.extend(i for i in range(size) if i not in placed)  # ciclos

    new_position = {old: new for new, old in enumerate(order)}
    reordered = []
    for old in order:
        obj_type, connections, properties = build[old]
        remapped = []
        for entry in connections:
            if isinstance(entry, list) and len(entry) == 3 and _valid_parent_index(entry[2], size):
                entry = [entry[0], entry[1], new_position[entry[2] - 1] + 1]
            remapped.append(entry)
        reordered.append([obj_type, remapped, properties])
    return reordered


def resolve_parents(connections, context):
    """Todas las conexiones como (punto, índice, tipo_padre). Devuelve None si
    alguna no resuelve dentro del contexto (índice hacia adelante o inválido):
    describirla a medias enseñaría a inventar la conexión."""
    parents = []
    for entry in connections:
        if not (isinstance(entry, list) and len(entry) == 3):
            return None
        _local_type, point, index = entry
        if not _valid_parent_index(index, len(context)):
            return None
        parents.append((point, index, context[index - 1][0]))
    return parents


def generate_examples_for_build(build, source_name, templates, rng):
    """Devuelve (examples, skipped). skipped cuenta los objetos omitidos y por qué."""
    examples = []
    skipped = {"propiedades_complejas": 0, "conexion_no_resuelta": 0}
    build = reorder_build(build)
    for i, (obj_type, connections, properties) in enumerate(build):
        props = normalize_properties(properties)
        if has_complex_properties(props):
            skipped["propiedades_complejas"] += 1
            continue
        parents = resolve_parents(connections, build[:i])
        if parents is None:
            skipped["conexion_no_resuelta"] += 1
            continue

        for lang in LANGUAGES:
            seen, attempts = set(), 0
            while len(seen) < VARIATIONS_PER_OBJECT and attempts < VARIATIONS_PER_OBJECT * 4:
                attempts += 1
                phrase = describe_object(obj_type, props, parents, templates[lang], rng)
                if phrase in seen:
                    continue
                seen.add(phrase)
                examples.append({
                    "language": lang,
                    "instruction": phrase,
                    "target": [[obj_type, connections, props]],
                    "source_file": source_name,
                    "object_index": i,
                })
    return examples, skipped


def reconstruct_context(source_file, object_index):
    """Reconstruye el build parcial de un ejemplo (ya reordenado, igual que al
    generarlo) leyendo el archivo original en vez de guardarlo duplicado en el
    dataset. Usar esto al entrenar/tokenizar, no en generator.py."""
    data = load_json(JSON_DIR / source_file, None)
    build = get_top_level_build(data)
    if build is None:
        raise ValueError(f"{source_file} ya no es un build válido (¿se movió o se editó?)")
    return reorder_build(build)[:object_index]


def select_files(json_files, limit):
    """Con limit, toma N archivos repartidos parejo sobre la lista ordenada
    (no los primeros N, que incluirían siempre los mismos archivos)."""
    if not limit or limit >= len(json_files):
        return json_files
    step = max(1, len(json_files) // limit)
    return json_files[::step][:limit]


def estimate_output_size(sample_size=5):
    """Estima el tamaño total del dataset sin escribir nada a disco.
    Genera una muestra real de `sample_size` archivos para medir el tamaño
    promedio por ejemplo, y extrapola al resto."""
    templates = load_templates()
    json_files = sorted(JSON_DIR.rglob("*.json"), key=lambda p: p.name)
    sample_files = select_files(json_files, sample_size)

    sample_bytes, sample_examples = 0, 0
    for path in sample_files:
        data = load_json(path, None)
        build = get_top_level_build(data) if data is not None else None
        if build is None:
            continue
        local_rng = random.Random(f"42:{path.name}")
        examples, _skipped = generate_examples_for_build(build, path.name, templates, local_rng)
        sample_examples += len(examples)
        sample_bytes += sum(len(json.dumps(e, ensure_ascii=False)) + 1 for e in examples)

    if sample_examples == 0:
        print("La muestra no generó ejemplos, no se puede estimar.")
        return

    avg_bytes_per_example = sample_bytes / sample_examples
    estimated_total = sample_bytes * (len(json_files) / len(sample_files))

    print(f"Muestra: {sample_examples} ejemplos de {len(sample_files)} archivos, "
          f"{avg_bytes_per_example:.0f} bytes/ejemplo promedio")
    print(f"Estimado total ({len(json_files)} archivos): ~{estimated_total / 1024 / 1024:.1f} MB")


def _process_one_file(path_str, templates, seed):
    """Función de worker: corre en un proceso aparte. Debe recibir todo lo
    que necesita como argumento (templates, seed) porque los procesos no
    comparten memoria entre sí."""
    path = Path(path_str)
    data = load_json(path, None)
    build = get_top_level_build(data) if data is not None else None

    if build is None:
        return path.name, None, {}

    # Semilla propia por archivo, independiente del orden de ejecución o
    # finalización: así el resultado es reproducible aunque los procesos
    # terminen en un orden distinto cada vez.
    local_rng = random.Random(f"{seed}:{path.name}")
    examples, skipped = generate_examples_for_build(build, path.name, templates, local_rng)
    return path.name, examples, skipped


def _record_stats(stats, example):
    """Acumula estadísticas de UN objeto (se llama una sola vez por objeto,
    con su primer ejemplo, para que no dependan de idiomas ni variaciones)."""
    obj_type, connections, props = example["target"][0]
    stats["objects"][obj_type] += 1
    stats["connections"][len(connections)] += 1
    stats["connection_total"] += len(connections)
    for prop_name, value in props.items():
        stats["properties"][prop_name] += 1
        if isinstance(value, bool):
            kind = "Boolean"
        elif isinstance(value, int):
            kind = "Integer"
        elif isinstance(value, float):
            kind = "Number"
        elif isinstance(value, str):
            kind = "String"
        elif isinstance(value, list):
            kind = "Array"
        elif isinstance(value, dict):
            kind = "Object"
        else:
            kind = type(value).__name__
        stats["property_types"][kind] += 1
        if prop_name == "RGB":
            stats["colors"][str(value)] += 1


def _counter_text(counter, limit=None):
    items = counter.most_common(limit)
    return "\n".join("  {:<32} {:,}".format(key, value) for key, value in items) or "  (ninguno)"


def build_report(*, total_files, processed_files, invalid_files, total_examples, objects_generated,
                 skipped, stats, language_counts, output_files, total_bytes, workers, elapsed):
    analyzed = objects_generated + skipped["propiedades_complejas"] + skipped["conexion_no_resuelta"]
    bar = "=" * 62
    lines = [
        bar, "  RtG-AI DATASET REPORT", bar, "",
        "[INPUT]",
        "  Builds encontrados              {:,}".format(total_files),
        "  Builds procesados               {:,}".format(processed_files),
        "  Builds inválidos                {:,}".format(invalid_files),
        "", "[OBJECTS]",
        "  Objetos analizados              {:,}".format(analyzed),
        "  Objetos generados               {:,}".format(objects_generated),
        "  Omitidos por propiedades complejas  {:,}".format(skipped["propiedades_complejas"]),
        "  Omitidos por conexión no resuelta   {:,}".format(skipped["conexion_no_resuelta"]),
        "", "[EXAMPLES]",
        "  Idiomas                         {:,}".format(len(LANGUAGES)),
        "  Variaciones máx. por objeto     {:,}".format(VARIATIONS_PER_OBJECT),
        "  Ejemplos totales                {:,}".format(total_examples),
        "", "  Ejemplos por idioma:", _counter_text(language_counts),
        "", "[OBJECT TYPES]", _counter_text(stats["objects"], 25),
        "", "[PROPERTIES]",
        "  Propiedades registradas         {:,}".format(sum(stats["properties"].values())),
        _counter_text(stats["properties"], 30),
        "", "[PROPERTY TYPES]", _counter_text(stats["property_types"]),
        "", "[RGB]",
        "  Valores RGB exactos             {:,}".format(sum(stats["colors"].values())),
        _counter_text(stats["colors"], 20),
        "", "[CONNECTIONS]",
        "  Conexiones totales              {:,}".format(stats["connection_total"]),
        "  Distribución (conexiones por objeto):", _counter_text(stats["connections"]),
        "", "[OUTPUT]",
        "  Archivos JSONL                  {:,}".format(len(output_files)),
        "  Tamaño total                    {:.2f} MB".format(total_bytes / 1024 / 1024),
        "", "[PERFORMANCE]",
        "  Procesos                        {:,}".format(workers),
        "  Tiempo total                    {:.2f} s".format(elapsed),
        "  Ejemplos/segundo                {:,.0f}".format(total_examples / elapsed),
        "", bar,
    ]
    return "\n".join(lines)


def _safe_print(text):
    """print() que no revienta con consolas cp1252 ni sin consola (pythonw)."""
    stream = sys.stdout
    if stream is None:
        return
    try:
        print(text)
    except UnicodeEncodeError:
        encoding = getattr(stream, "encoding", None) or "utf-8"
        print(text.encode(encoding, errors="replace").decode(encoding, errors="replace"))


def run(report=None, should_stop=None, ask=None, seed=42, max_workers=None, limit=None):
    templates = load_templates()
    max_workers = max_workers or min(os.cpu_count() or 1, DEFAULT_MAX_WORKERS)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    free = shutil.disk_usage(OUTPUT_DIR).free
    if free < MIN_FREE_BYTES:
        raise RuntimeError(
            f"Espacio libre insuficiente ({free / 1024 ** 3:.1f} GB, mínimo "
            f"{MIN_FREE_BYTES / 1024 ** 3:.0f} GB): no se genera el dataset."
        )

    suffix = "_sample" if limit else ""
    output_files = [OUTPUT_DIR / f"dataset_{lang}{suffix}.jsonl" for lang in LANGUAGES]

    # Orden estable: necesario para que el reporte de progreso sea
    # consistente entre corridas, aunque el procesamiento en sí ya no
    # depende del orden gracias a la semilla por archivo.
    all_files = sorted(JSON_DIR.rglob("*.json"), key=lambda p: p.name)
    json_files = select_files(all_files, limit)
    total = len(json_files) or 1

    total_examples, invalid_files, completed, objects_generated = 0, 0, 0, 0
    started_at = time.perf_counter()
    skipped_totals = {"propiedades_complejas": 0, "conexion_no_resuelta": 0}
    language_counts = Counter()
    stats = {"objects": Counter(), "properties": Counter(), "property_types": Counter(),
             "colors": Counter(), "connections": Counter(), "connection_total": 0}
    cancelled = False

    writers = {}
    try:
        for lang, path in zip(LANGUAGES, output_files):
            writers[lang] = open(path, "w", encoding="utf-8")

        with ProcessPoolExecutor(max_workers=max_workers) as executor:
            futures = {
                executor.submit(_process_one_file, str(path), templates, seed): path
                for path in json_files
            }

            for future in as_completed(futures):
                if should_stop and should_stop():
                    # Cancela las tareas que todavía no empezaron; las que ya
                    # están corriendo en otro proceso se dejan terminar solas
                    # (no se pueden interrumpir a mitad de trabajo de forma limpia).
                    for f in futures:
                        f.cancel()
                    cancelled = True
                    break

                free = shutil.disk_usage(OUTPUT_DIR).free
                if free < MIN_FREE_BYTES:
                    for f in futures:
                        f.cancel()
                    raise RuntimeError(
                        f"Se detiene: quedan {free / 1024 ** 3:.1f} GB libres "
                        f"(mínimo {MIN_FREE_BYTES / 1024 ** 3:.0f} GB)."
                    )

                file_name, examples, skipped = future.result()
                completed += 1

                if examples is None:
                    invalid_files += 1
                else:
                    counted_objects = set()
                    for example in examples:
                        writers[example["language"]].write(json.dumps(example, ensure_ascii=False) + "\n")
                        language_counts[example["language"]] += 1
                        if example["object_index"] not in counted_objects:
                            counted_objects.add(example["object_index"])
                            _record_stats(stats, example)
                    total_examples += len(examples)
                    objects_generated += len(counted_objects)
                    for key, value in skipped.items():
                        skipped_totals[key] += value

                if report:
                    report((completed / total) * 100, f"Procesado {file_name} ({completed}/{total})")
    finally:
        for w in writers.values():
            w.close()

    if cancelled:
        if report:
            report((completed / total) * 100, "Cancelado por el usuario (dataset incompleto)")
        return

    elapsed = max(time.perf_counter() - started_at, 1e-9)
    existing = [path for path in output_files if path.exists()]
    total_bytes = sum(path.stat().st_size for path in existing)

    text = build_report(
        total_files=len(all_files), processed_files=len(json_files), invalid_files=invalid_files,
        total_examples=total_examples, objects_generated=objects_generated, skipped=skipped_totals,
        stats=stats, language_counts=language_counts, output_files=existing,
        total_bytes=total_bytes, workers=max_workers, elapsed=elapsed,
    )
    report_path = OUTPUT_DIR / f"dataset_report{suffix}.txt"
    report_path.write_text(text + "\n", encoding="utf-8")
    _safe_print(text)

    if report:
        report(100, (
            f"{total_examples:,} ejemplos de {objects_generated:,} objetos "
            f"(omitidos: {skipped_totals['propiedades_complejas']:,} complejos, "
            f"{skipped_totals['conexion_no_resuelta']:,} sin conexión resuelta). "
            f"Reporte: {report_path.name}"
        ))


def main():
    if "--estimate" in sys.argv:
        estimate_output_size()
        return
    limit = None
    if "--limit" in sys.argv:
        try:
            limit = int(sys.argv[sys.argv.index("--limit") + 1])
        except (IndexError, ValueError):
            sys.exit("Uso: generator.py [--limit N] [--estimate]")
    run(limit=limit)


if __name__ == "__main__":
    main()
