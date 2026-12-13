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
MESES = {m: i + 1 for i, m in enumerate(
    "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
)}
FECHA = re.compile(r"(?<!\d)(\d{1,2}) de (\w+) de (\d{4})", re.IGNORECASE)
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
    """Devuelve (fecha, bloque) por cada bloque JSON {...} de primer nivel.

    La fecha es la última línea "13 de diciembre de 2026" que aparece antes del bloque.
    """
    profundidad, inicio, fecha = 0, None, ""
    for i, ch in enumerate(texto):
        if profundidad == 0 and ch.isdigit() and (i == 0 or not texto[i - 1].isdigit()):
            m = FECHA.match(texto, i)
            if m and m.group(2).lower() in MESES:
                fecha = f"{m.group(3)}-{MESES[m.group(2).lower()]:02d}-{int(m.group(1)):02d}"
        if ch == "{":
            if profundidad == 0:
                inicio = i
            profundidad += 1
        elif ch == "}" and profundidad > 0:
            profundidad -= 1
            if profundidad == 0:
                yield fecha, texto[inicio : i + 1]


def solo_ascii(texto: str) -> str:
    """Quita las letras con tilde, como hace Gemini cuando escribe mal un bloque."""
    return "".join(c for c in texto.lower() if c.isascii())


def nombre_danado(b: dict) -> str:
    """Si el bloque trae las claves sin tildes, devuelve el nombre de la palabra."""
    for k, v in b.items():
        if re.fullmatch(r"T\w*rmino en fr\w*s", k) and isinstance(v, str):
            return v.strip()
    return ""


def validar(b: dict, temas: set, fecha: str) -> tuple[dict | None, str]:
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
    if fecha:
        tarjeta["fecha"] = fecha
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
    existentes_ascii = {solo_ascii(n) for n in existentes}
    temas = {c.get("categoría") for c in vocab if c.get("categoría")}

    nuevas, avisos = [], []
    for fecha, bloque in bloques(texto):
        try:
            datos = json.loads(bloque)
        except json.JSONDecodeError:
            avisos.append(f"bloque mal escrito: {bloque[:60]!r}")
            continue
        tarjeta, aviso = validar(datos, temas, fecha)
        if aviso and solo_ascii(nombre_danado(datos)) in existentes_ascii:
            continue  # bloque sin tildes de una palabra que ya está en la app (corregida a mano)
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
