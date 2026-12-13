"""Agrega a vocabulario.json las palabras nuevas del documento diario de Google Docs.

Uso:
    python tools/actualizar_vocabulario.py <URL o archivo de texto>

Con una URL de Google Docs (compartido como "cualquier persona con el enlace"),
descarga el documento como texto. Busca cada bloque {...} con una palabra,
y agrega al vocabulario las que todavía no están. No cambia las que ya existen.
"""

import json
import re
import sys
import urllib.request
from pathlib import Path

VOCAB = Path(__file__).resolve().parent.parent / "vocabulario.json"
TEMA_POR_DEFECTO = "General"
REGISTROS = {"Estándar", "Formal", "Familiar"}
CLAVES_DEF = ("Término en español", "Ejemplo en francés", "Ejemplo en español")


def leer_fuente(fuente: str) -> str:
    match = re.search(r"/document/d/([\w-]+)", fuente)
    if match:
        url = f"https://docs.google.com/document/d/{match.group(1)}/export?format=txt"
        with urllib.request.urlopen(url, timeout=60) as resp:
            return resp.read().decode("utf-8-sig")
    if re.fullmatch(r"[\w-]{30,}", fuente):  # solo el identificador del documento
        return leer_fuente(f"https://docs.google.com/document/d/{fuente}/")
    return Path(fuente).read_text(encoding="utf-8-sig")


def bloques(texto: str):
    """Devuelve cada bloque JSON {...} de primer nivel que aparece en el texto."""
    profundidad, inicio = 0, None
    for i, ch in enumerate(texto):
        if ch == "{":
            if profundidad == 0:
                inicio = i
            profundidad += 1
        elif ch == "}" and profundidad > 0:
            profundidad -= 1
            if profundidad == 0:
                yield texto[inicio : i + 1]


def validar(b: dict, temas: set) -> tuple[dict | None, str]:
    nombre = str(b.get("Término en francés", "")).strip()
    if not nombre:
        return None, "sin 'Término en francés' (¿claves sin tildes?)"
    defs = b.get("definiciones")
    if not isinstance(defs, list) or not defs:
        return None, f"{nombre}: sin definiciones"
    limpias = []
    for d in defs:
        if not all(str(d.get(k, "")).strip() for k in CLAVES_DEF):
            return None, f"{nombre}: definición incompleta"
        limpias.append({k: str(d[k]).strip() for k in CLAVES_DEF})
    registro = str(b.get("Registro", "")).strip()
    tema = str(b.get("categoría", "")).strip()
    tarjeta = {
        "Término en francés": nombre,
        "categoría": tema if tema in temas else TEMA_POR_DEFECTO,
        "Registro": registro if registro in REGISTROS else "Estándar",
    }
    infinitivo = str(b.get("verbo_infinitivo", "")).strip()
    if infinitivo:
        tarjeta["verbo_infinitivo"] = infinitivo
    tarjeta["definiciones"] = limpias
    return tarjeta, ""


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    texto = leer_fuente(sys.argv[1]).replace("", "")

    crudo = VOCAB.read_text(encoding="utf-8")
    vocab = json.loads(crudo)
    existentes = {c["Término en francés"].strip().lower() for c in vocab}
    temas = {c.get("categoría") for c in vocab if c.get("categoría")}

    nuevas, avisos = [], []
    for bloque in bloques(texto):
        try:
            datos = json.loads(bloque)
        except json.JSONDecodeError:
            avisos.append(f"bloque mal escrito: {bloque[:60]!r}")
            continue
        tarjeta, aviso = validar(datos, temas)
        if aviso:
            avisos.append(aviso)
            continue
        clave = tarjeta["Término en francés"].lower()
        if clave in existentes:
            continue
        existentes.add(clave)
        nuevas.append(tarjeta)

    for a in avisos:
        print("AVISO:", a)
    if not nuevas:
        print("No hay palabras nuevas.")
        return 0

    vocab.extend(nuevas)
    salto = "\r\n" if "\r\n" in crudo else "\n"
    salida = json.dumps(vocab, ensure_ascii=False, indent=4).replace("\n", salto)
    VOCAB.write_text(salida + (salto if crudo.endswith("\n") else ""), encoding="utf-8", newline="")
    print(f"Agregadas {len(nuevas)}: " + ", ".join(t["Término en francés"] for t in nuevas))
    return 0


if __name__ == "__main__":
    sys.exit(main())
