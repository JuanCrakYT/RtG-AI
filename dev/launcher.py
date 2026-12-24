"""
dev/launcher.py — punto de entrada del protocolo rtgai://

No contiene lógica del pipeline; solo interpreta la URI y delega a main.py.
Solo ejecuta acciones de la lista ACTIONS, nunca nada que venga en la URI.

Uso:
    python dev/launcher.py install      # registra rtgai:// para tu usuario de Windows (HKCU)
    python dev/launcher.py uninstall    # quita el registro
    python dev/launcher.py rtgai://run  # lo que Windows ejecuta al abrir rtgai://run

El registro usa las rutas reales de ESTA copia del repo y del Python con el
que lo corras (se prefiere pythonw.exe para no abrir una consola).
"""

import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

DEV_DIR = Path(__file__).resolve().parent
MAIN_PY = DEV_DIR / "main.py"
PROTOCOL = "rtgai"
REGISTRY_KEY = rf"Software\Classes\{PROTOCOL}"

ACTIONS = {
    "run": lambda: subprocess.Popen([sys.executable, str(MAIN_PY)], cwd=str(DEV_DIR)),
    # futuras acciones: "run-training", "open-logs", etc. — se agregan acá
}


def _windowless_python():
    """pythonw.exe junto al intérprete actual si existe; si no, el actual."""
    candidate = Path(sys.executable).with_name("pythonw.exe")
    return candidate if candidate.exists() else Path(sys.executable)


def install():
    import winreg

    command = f'"{_windowless_python()}" "{Path(__file__).resolve()}" "%1"'
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, REGISTRY_KEY) as key:
        winreg.SetValue(key, "", winreg.REG_SZ, "URL:RtG-AI Protocol")
        winreg.SetValueEx(key, "URL Protocol", 0, winreg.REG_SZ, "")
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"{REGISTRY_KEY}\shell\open\command") as key:
        winreg.SetValue(key, "", winreg.REG_SZ, command)
    print(f"Registrado {PROTOCOL}:// -> {command}")


def uninstall():
    import winreg

    # Las subclaves hay que borrarlas de adentro hacia afuera.
    for sub in (r"\shell\open\command", r"\shell\open", r"\shell", ""):
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, REGISTRY_KEY + sub)
        except FileNotFoundError:
            pass
    print(f"Quitado {PROTOCOL}://")


def handle_uri(uri):
    parsed = urlparse(uri)
    if parsed.scheme != PROTOCOL:
        return False
    action = parsed.netloc or parsed.path.strip("/")
    handler = ACTIONS.get(action)
    if handler is None:
        return False
    handler()
    return True


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    arg = sys.argv[1]
    if arg in ("install", "uninstall"):
        if sys.platform != "win32":
            sys.exit("El registro del protocolo solo existe en Windows.")
        install() if arg == "install" else uninstall()
        return
    handle_uri(arg)


if __name__ == "__main__":
    main()
