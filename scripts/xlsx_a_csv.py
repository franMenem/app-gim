#!/usr/bin/env python3
"""Convierte una rutina en planilla (xlsx) al CSV v1 de la app.

Uso: python3 -I scripts/xlsx_a_csv.py <ruta.xlsx> <salida.csv>

Se puede volver a correr cuantas veces haga falta: lee el xlsx (sin modificarlo)
y reescribe el CSV completo. Las alternativas viven en este archivo
(ver ALTERNATIVAS), así que regenerar no las pierde.
"""
import csv
import re
import sys
import unicodedata

import openpyxl

COLUMNAS = [
    "dia", "titulo_dia", "aviso_dia", "bloque", "ejercicio", "series", "reps",
    "tempo", "carga", "descanso_seg", "grupo", "notas", "alternativas",
]

# (prefijo de la hoja, título exacto del día)
DIAS = [
    ("LUNES", "Gym A · Piernas (cuádriceps) + pecho + tríceps + core"),
    ("MARTES", "Movilidad y estabilidad 1 · Pie y cadera"),
    ("MIÉRCOLES", "Gym B · Espalda + hombros + bíceps + core"),
    ("JUEVES", "Movilidad y estabilidad 2 · Control y cadera"),
    ("VIERNES", "Gym C · Piernas (posterior + potencia) + pecho/espalda + brazos"),
]

SIGLAS = {"V", "VMO", "TKE"}  # siglas y nombres propios: conservan esta mayúscula

# Ejercicios sin prefijo que forman grupo igual: (día, nombre limpio) -> grupo
GRUPOS_EXTRA = {
    ("Viernes", "Curl con mancuernas supinando"): "D",
    ("Viernes", "Fondos en paralelas (tronco vertical)"): "D",
}

PREFIJO = re.compile(r"^([A-Z])\d+\s+(?:↳\s+)?")
DESCANSO = re.compile(r"^(\d+)(?:\s*-\s*(\d+))?\s*(seg|min)$")


class Fallo(Exception):
    pass


def sin_emojis(texto):
    """Quita emojis y selectores de variación; conserva letras, números y signos."""
    salida = []
    for ch in texto:
        if unicodedata.category(ch) in ("So", "Sk", "Cf", "Mn") and ch not in "́":
            continue
        salida.append(ch)
    return re.sub(r"\s+", " ", "".join(salida)).strip()


def nombre_dia(hoja):
    return sin_emojis(hoja).capitalize()


def bloque(texto):
    limpio = sin_emojis(texto).lower()
    limpio = limpio[:1].upper() + limpio[1:]
    partes = re.split(r"(\W+)", limpio)
    canonicas = {sigla.upper(): sigla for sigla in SIGLAS}
    return "".join(canonicas.get(p.upper(), p) for p in partes)


def nombre_ejercicio(texto):
    nombre = PREFIJO.sub("", texto.strip())
    nombre = nombre.replace(" (transferencia)", "")
    return nombre.replace("AL cajón", "al cajón").strip()


def grupo_de(texto):
    m = PREFIJO.match(texto.strip())
    return m.group(1) if m else ""


def redondear_5(x):
    return int(5 * round(x / 5))


def descanso_seg(valor):
    if valor is None:
        return ""
    texto = str(valor).split("→")[0].strip()
    if texto in ("", "—"):
        return ""
    m = DESCANSO.match(texto)
    if not m:
        raise Fallo(f'formato de descanso no reconocido: "{valor}"')
    desde, hasta, unidad = int(m.group(1)), m.group(2), m.group(3)
    factor = 60 if unidad == "min" else 1
    if hasta is None:
        return desde * factor
    hasta = int(hasta)
    if (desde, hasta, unidad) == (15, 30, "seg"):
        return 20
    if (desde, hasta, unidad) == (2, 3, "min"):
        return 150
    return redondear_5((desde + hasta) / 2 * factor)


def texto_o_vacio(valor):
    if valor is None:
        return ""
    texto = str(valor).strip()
    return "" if texto == "—" else texto


def entero(valor, etiqueta):
    if isinstance(valor, bool) or valor is None:
        raise Fallo(f'{etiqueta} no es un número: "{valor}"')
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    if isinstance(valor, int) and valor >= 1:
        return valor
    if isinstance(valor, str) and re.fullmatch(r"\d+", valor.strip()) and int(valor) >= 1:
        return int(valor)
    raise Fallo(f'{etiqueta} no es un entero mayor que 0: "{valor}"')


# Alternativas: (día, ejercicio) -> "Nombre :: cuándo usarla | Otro nombre"
# Criterio: una opción sin impacto para los saltos; peso libre o peso corporal
# si la máquina está ocupada.
ALTERNATIVAS = {
    # ---------------------------------------------------------------- LUNES
    ("Lunes", "Foam roller cuádriceps, aductores, gemelos"):
        "Pelota de lacrosse en cuádriceps, aductores y gemelos :: si no hay rodillo | Masaje manual con las dos manos en cada zona",
    ("Lunes", "CARs de cadera y tobillo"):
        "CARs de cadera en cuadrupedia y círculos de tobillo sentado :: si preferís no estar de pie | CARs de cadera acostado de lado y alfabeto con el pie",
    ("Lunes", "Clamshell con banda"):
        "Elevación lateral de pierna acostado de lado | Abducción de cadera de pie con banda",
    ("Lunes", "Puente de glúteo"):
        "Puente de glúteo con banda en las rodillas | Hip thrust en banco sin peso",
    ("Lunes", "Apoyo unipodal en Airex"):
        "Apoyo unipodal sobre una toalla doblada :: si no hay Airex | Apoyo unipodal en el piso con ojos cerrados",
    ("Lunes", "Back Squat"):
        "Sentadilla goblet con mancuerna pesada :: si el rack está ocupado | Sentadilla frontal con barra :: si te falta movilidad de hombro",
    ("Lunes", "Box Jump al cajón"):
        "Sprint en bici de 6 seg :: si preferís algo sin impacto | Sentadilla goblet con subida explosiva sin despegar los pies :: si la bici está ocupada",
    ("Lunes", "Press banca con barra"):
        "Press banca con mancuernas :: si el rack o el banco están ocupados | Flexiones lastradas con chaleco",
    ("Lunes", "Lanzamiento de balón medicinal de pecho contra pared"):
        "Flexiones explosivas sobre las rodillas :: si la pared está ocupada | Press de pecho explosivo con banda elástica",
    ("Lunes", "Bulgarian Split Squat con mancuernas"):
        "Estocada reversa con mancuernas :: si no hay un banco libre | Step-up al cajón con mancuernas (rodilla a 90°)",
    ("Lunes", "Press inclinado con mancuernas"):
        "Press inclinado con barra :: si no hay mancuernas del peso | Flexiones con los pies elevados en un banco",
    ("Lunes", "Flexiones con déficit lastradas (manos en paralelas bajas o discos)"):
        "Flexiones con déficit y empeines apoyados en un banco :: si preferís otro apoyo | Fondos en paralelas con tronco inclinado",
    ("Lunes", "Leg Extension rango 90°→45°"):
        "Extensión de rodilla sentado con banda, rango 90°→45° :: si la máquina está ocupada | Sentadilla isométrica en la pared a 60° de flexión",
    ("Lunes", "Fondos en paralelas (tronco vertical)"):
        "Fondos en banco con disco sobre las piernas :: si las paralelas están ocupadas | Flexiones con los codos pegados y chaleco",
    ("Lunes", "Flexiones diamante"):
        "Flexiones diamante con las manos elevadas en un banco :: si cuesta llegar a las repeticiones | Press de banca agarre cerrado con barra",
    ("Lunes", "Hanging Leg Raises"):
        "Elevación de piernas apoyado en antebrazos (silla romana) :: si no hay dónde colgarte | Elevación de piernas acostado en banco declinado",
    ("Lunes", "Reverse Crunch en banco declinado"):
        "Reverse crunch en el piso con las piernas flexionadas :: si el banco declinado está ocupado | Elevación de pelvis colgado con rodillas flexionadas",
    ("Lunes", "Cable Crunch arrodillado"):
        "Crunch en banco declinado con disco en el pecho :: si la polea está ocupada | Crunch arrodillado con banda anclada arriba",
    ("Lunes", "Ab Wheel (rueda)"):
        "Roll-out con barra olímpica cargada :: si no hay rueda | Plancha larga deslizando los antebrazos sobre una toalla",
    ("Lunes", "Respiración diafragmática 90/90"):
        "Respiración diafragmática acostado con las piernas sobre una silla | Respiración diafragmática en posición del niño",
    ("Lunes", "Pelota en planta + hielo si molesta"):
        "Botella congelada rodada bajo la planta :: si no hay pelota | Masaje de planta con los pulgares y toalla fría",
    # --------------------------------------------------------------- MARTES
    ("Martes", "Pelota lacrosse en planta"):
        "Botella congelada rodada bajo la planta :: si no hay pelota | Pelota de tenis bajo la planta",
    ("Martes", "Foam roller gemelos y sóleo"):
        "Pelota de lacrosse en gemelos y sóleo, sentado :: si no hay rodillo | Masaje manual de gemelos con las dos manos",
    ("Martes", "Dorsiflexión rodilla a la pared"):
        "Dorsiflexión de tobillo con banda tirando hacia atrás | Sentadilla goblet profunda en pausa de 5 seg",
    ("Martes", "CARs de tobillo"):
        "Círculos de tobillo sentado con la pierna estirada | Alfabeto con el pie sentado",
    ("Martes", "Short Foot (pie corto), sentado → de pie"):
        "Short foot solo sentado :: si de pie todavía no sale | Doming del pie con los dedos apoyados sobre una toalla",
    ("Martes", "Toe Yoga (dedo gordo vs resto)"):
        "Toe yoga sentado :: si de pie todavía no sale | Elevación del dedo gordo con ayuda de la mano",
    ("Martes", "Arrastre de toalla con los dedos"):
        "Arrastre de toalla sin peso encima :: si querés menos carga | Recoger canicas con los dedos del pie",
    ("Martes", "Elevación de talón unipodal con toalla bajo los dedos"):
        "Elevación de talón a dos piernas con toalla bajo los dedos :: si a una pierna todavía no sale | Elevación de talón unipodal en escalón con toalla bajo los dedos, sin lastre :: si no hay mochila ni mancuerna",
    ("Martes", "Calf Raise sentado (sóleo)"):
        "Calf raise sentado con mancuerna sobre la rodilla :: si la máquina está ocupada | Calf raise sentado a dos piernas sin peso :: si querés menos carga",
    ("Martes", "Spanish Squat isométrico (banda detrás de las rodillas)"):
        "Sentadilla isométrica en la pared a 70° de flexión :: si no hay banda o el ancla está ocupada | Sentadilla goblet isométrica en el punto bajo, rodillas a 70°",
    ("Martes", "Prensa a una pierna"):
        "Sentadilla a una pierna a un cajón con apoyo en TRX :: si la prensa está ocupada | Step-up al cajón con mancuernas (rodilla a 90°)",
    ("Martes", "Terminal Knee Extension (TKE) con banda"):
        "TKE en polea baja con carga liviana :: si no hay banda | Peterson step-up (VMO) sin peso",
    ("Martes", "Nordic Hamstring Curl"):
        "Nordic asistido con banda elástica :: si no hay dónde trabar los talones | Curl femoral deslizante con toalla en puente",
    ("Martes", "Apoyo unipodal en Airex, ojos cerrados"):
        "Apoyo unipodal en el piso con ojos cerrados :: si no hay Airex | Apoyo unipodal en BOSU del lado plano",
    ("Martes", "Y-Balance (alcances)"):
        "Alcances en tres direcciones con una mano apoyada en la pared :: si perdés el equilibrio | Alcances en tres direcciones tocando conos",
    ("Martes", "90/90 transitions"):
        "90/90 con las manos apoyadas atrás | Rotación interna y externa de cadera sentado (limpiaparabrisas)",
    ("Martes", "Frog stretch con balanceo"):
        "Postura de la mariposa con inclinación | Aductores en posición del niño con las rodillas abiertas",
    ("Martes", "Couch stretch (flexor de cadera)"):
        "Estocada baja con rodilla apoyada sobre un almohadón y glúteo apretado :: si no tenés un banco | Estiramiento de flexor de cadera de pie con el pie atrás sobre un banco",
    ("Martes", "Respiración + botella congelada en planta"):
        "Respiración diafragmática con toalla fría bajo la planta | Respiración diafragmática con pelota rodando suave bajo la planta",
    # ------------------------------------------------------------ MIÉRCOLES
    ("Miércoles", "Foam roller dorsal + espalda alta"):
        "Pelota de lacrosse contra la pared en la espalda alta :: si no hay rodillo | Toalla enrollada a lo largo de la columna, acostado",
    ("Miércoles", "CARs de hombro"):
        "Círculos de hombro con el brazo apoyado en la pared | Círculos amplios de brazos con un palo",
    ("Miércoles", "Band Pull-Apart"):
        "Y-T-W boca abajo en banco con mancuernas livianas :: si no hay banda | Face pull con banda anclada",
    ("Miércoles", "Rotación externa con banda (codo pegado)"):
        "Rotación externa con mancuerna liviana acostado de lado :: si no hay banda | Rotación externa en polea baja con el codo pegado",
    ("Miércoles", "Unipodal en Airex + pases de pelota contra pared"):
        "Unipodal en el piso con pases de pelota contra la pared :: si no hay Airex | Unipodal sobre una toalla doblada con pases de pelota",
    ("Miércoles", "Dominadas (lastradas si podés)"):
        "Dominadas con banda de asistencia :: si no llegás a las 5 repeticiones | Jalón al pecho agarre ancho, pesado 4×6 :: si la barra está ocupada",
    ("Miércoles", "Med Ball Slam"):
        "Lanzamiento de balón medicinal por arriba de la cabeza contra la pared :: si no hay balón de slam | Hachazo con banda elástica anclada abajo",
    ("Miércoles", "Press militar con barra de pie"):
        "Press militar con mancuernas de pie :: si el rack está ocupado | Press militar con mancuernas sentado :: si preferís más apoyo",
    ("Miércoles", "Landmine Push Press explosivo"):
        "Push press con mancuerna a un brazo :: si la landmine está ocupada | Press landmine a un brazo sin impulso",
    ("Miércoles", "Remo con barra a 45°"):
        "Remo con mancuernas inclinado a dos manos :: si la barra o el rack están ocupados | Remo invertido en anillas con los pies elevados",
    ("Miércoles", "Lanzamiento rotacional de balón medicinal contra pared"):
        "Slam rotacional de balón al piso, con el pie de atrás pivotando :: si la pared está ocupada | Golpe rotacional con banda anclada, girando desde la cadera",
    ("Miércoles", "Remo con mancuerna unilateral"):
        "Remo con mancuerna apoyado en un banco inclinado :: si preferís más apoyo | Remo unilateral en anillas",
    ("Miércoles", "Elevaciones laterales"):
        "Elevaciones laterales sentado con mancuernas :: si hay balanceo | Elevaciones laterales con banda",
    ("Miércoles", "Face Pull en polea"):
        "Face pull con banda anclada :: si la polea está ocupada | Pájaros con mancuernas inclinado sobre un banco",
    ("Miércoles", "Dominadas supinas agarre cerrado (chin-ups)"):
        "Chin-ups con banda de asistencia :: si no llegás a las 6 repeticiones | Curl con barra recta de pie :: si la barra de dominadas está ocupada",
    ("Miércoles", "Curl corporal en anillas o barra baja"):
        "Curl de bíceps con mancuernas en banco inclinado :: si no hay anillas | Curl con barra recta de pie",
    ("Miércoles", "Curl martillo"):
        "Curl martillo con banda | Curl cruzado con mancuernas (cross-body)",
    ("Miércoles", "Woodchopper polea alta → baja"):
        "Woodchopper con banda elástica anclada arriba :: si la polea está ocupada | Leñador con balón medicinal de arriba hacia abajo",
    ("Miércoles", "Oblique Cable Crunch de pie"):
        "Flexión lateral de pie con mancuerna :: si la polea está ocupada | Crunch oblicuo en el piso",
    ("Miércoles", "Pallof Press"):
        "Pallof press con banda anclada :: si la polea está ocupada | Plancha con toque de hombro",
    ("Miércoles", "Side Plank"):
        "Plancha lateral con la rodilla de abajo apoyada :: si todavía no llegás a los 30 seg | Caminata de maleta con una mancuerna pesada",
    ("Miércoles", "Estiramiento de pectoral en marco + colgarse de la barra"):
        "Estiramiento de pectoral contra la pared y colgarse de anillas | Apertura de pecho acostado sobre un foam roller a lo largo",
    ("Miércoles", "Pelota en planta"):
        "Botella congelada rodada bajo la planta :: si no hay pelota | Pelota de tenis bajo la planta",
    # --------------------------------------------------------------- JUEVES
    ("Jueves", "Pelota lacrosse en planta"):
        "Botella congelada rodada bajo la planta :: si no hay pelota | Pelota de tenis bajo la planta",
    ("Jueves", "Foam roller cuádriceps, banda IT, aductores"):
        "Pelota de lacrosse en cuádriceps, banda iliotibial y aductores :: si no hay rodillo | Masaje manual con las dos manos en cada zona",
    ("Jueves", "Monster walk lateral con banda"):
        "Caminata lateral con minibanda en las rodillas | Abducción de cadera de pie con banda",
    ("Jueves", "Puente de glúteo unipodal"):
        "Puente de glúteo a dos piernas con banda :: si a una pierna todavía no sale | Hip thrust unipodal en banco sin peso",
    ("Jueves", "Unipodal en BOSU (lado domo) + pases de pelota"):
        "Unipodal en Airex con pases de pelota :: si no hay BOSU | Unipodal en el piso con pases de pelota y empujones leves",
    ("Jueves", "Pallof unipodal en Airex"):
        "Pallof con banda anclada, unipodal en el piso :: si no hay Airex o la polea está ocupada | Pallof press arrodillado en media altura",
    ("Jueves", "Lateral Step-Down (cajón 15-20 cm)"):
        "Step-down frontal desde un cajón de 15 cm :: si preferís bajar de frente | Step-down lateral con una mano apoyada en la pared",
    ("Jueves", "Peterson Step-Up (VMO)"):
        "Step-up frontal a un cajón bajo con la rodilla alineada | Sentadilla en declinada (tabla de 25°) sin carga",
    ("Jueves", "Lateral Lunge excéntrico (frenada)"):
        "Sentadilla sumo goblet con pausa abajo | Estocada lateral con peso corporal y ida corta, pie completo apoyado",
    ("Jueves", "Arrastre de trineo hacia atrás"):
        "Caminata hacia atrás en cinta inclinada :: si el trineo está ocupado | TKE con banda 3×15 :: si no hay trineo ni cinta",
    ("Jueves", "Copenhagen Plank (palanca larga, pie apoyado en banco)"):
        "Copenhagen con la rodilla apoyada (palanca corta) :: si cuesta mantener los 20 seg | Aducción de cadera acostado apretando una pelota entre las rodillas",
    ("Jueves", "Elevación de talón unipodal con toalla bajo los dedos"):
        "Elevación de talón a dos piernas con toalla bajo los dedos :: si a una pierna todavía no sale | Elevación de talón unipodal en escalón con toalla bajo los dedos, sin lastre :: si no hay mochila ni mancuerna",
    ("Jueves", "CARs de cadera"):
        "CARs de cadera en cuadrupedia | Círculos de rodilla en cuadrupedia (fire hydrants)",
    ("Jueves", "Cossack Squat asistido (TRX)"):
        "Sentadilla lateral asistida agarrado de una columna :: si no hay TRX | Sentadilla sumo profunda con pausa",
    ("Jueves", "Pancake con soporte (sentado, piernas abiertas)"):
        "Pancake sentado sobre un almohadón | Postura de la mariposa con inclinación",
    ("Jueves", "Half Split con PAILs/RAILs"):
        "Half split sentado con la pierna estirada sobre un banco | Estiramiento de isquios acostado con banda, con PAILs/RAILs",
    ("Jueves", "Respiración + botella congelada en planta"):
        "Respiración diafragmática con toalla fría bajo la planta | Respiración diafragmática con pelota rodando suave bajo la planta",
    # -------------------------------------------------------------- VIERNES
    ("Viernes", "Foam roller isquios, glúteos, gemelos"):
        "Pelota de lacrosse en isquios, glúteos y gemelos :: si no hay rodillo | Masaje manual con las dos manos en cada zona",
    ("Viernes", "CARs de cadera"):
        "CARs de cadera en cuadrupedia | Círculos de rodilla en cuadrupedia (fire hydrants)",
    ("Viernes", "Puente de glúteo con banda"):
        "Hip thrust en banco sin peso, con banda en las rodillas | Puente de glúteo sin banda con pausa de 3 seg",
    ("Viernes", "Single Leg RDL sin carga en Airex"):
        "Peso muerto a una pierna sin carga en el piso :: si no hay Airex | Peso muerto con apoyo de los dedos del otro pie (kickstand), sin carga",
    ("Viernes", "Peso muerto convencional"):
        "Peso muerto con mancuernas pesadas :: si la barra o el rack están ocupados | Peso muerto desde bloques (rack pull) :: si preferís un recorrido más corto",
    ("Viernes", "Box Jump sentado al cajón"):
        "Sprint en bici de 6 seg :: si preferís algo sin impacto | Levantada explosiva desde un banco con mancuerna al pecho, sin saltar :: si la bici está ocupada",
    ("Viernes", "Hip Thrust con barra"):
        "Hip thrust con mancuerna sobre la cadera :: si la barra está ocupada | Hip thrust unipodal con peso corporal",
    ("Viernes", "Kettlebell Swing"):
        "Swing con mancuerna agarrada con las dos manos :: si no hay kettlebell | Pull-through con banda",
    ("Viernes", "Press inclinado con barra"):
        "Press inclinado con mancuernas :: si el rack o el banco están ocupados | Flexiones con los pies elevados y chaleco",
    ("Viernes", "Flexiones explosivas"):
        "Flexiones explosivas con los empeines apoyados en un banco :: si preferís otro apoyo | Lanzamiento de balón medicinal de pecho contra la pared",
    ("Viernes", "Peso muerto rumano (RDL)"):
        "RDL con mancuernas :: si la barra está ocupada | RDL a una pierna con mancuerna",
    ("Viernes", "Step-Up al cajón (rodilla a 90°)"):
        "Estocada reversa con mancuernas :: si el cajón está ocupado | Step-up a un banco con mancuernas",
    ("Viernes", "Nordic Hamstring Curl"):
        "Nordic asistido con banda elástica :: si no hay dónde trabar los talones | Curl femoral deslizante con toalla en puente",
    ("Viernes", "Jalón al pecho agarre neutro"):
        "Dominadas con agarre neutro y banda de asistencia :: si el jalón está ocupado | Remo invertido en barra baja o anillas",
    ("Viernes", "Curl con mancuernas supinando"):
        "Curl con barra recta de pie | Curl alterno sentado en banco inclinado",
    ("Viernes", "Fondos en paralelas (tronco vertical)"):
        "Fondos en banco con disco sobre las piernas :: si las paralelas están ocupadas | Flexiones diamante",
    ("Viernes", "Hanging Knee Raises con giro"):
        "Elevación de rodillas hacia un costado acostado en banco declinado :: si no hay dónde colgarte | Elevación de rodillas con giro apoyado en antebrazos (silla romana)",
    ("Viernes", "V-Ups"):
        "V-ups con las rodillas flexionadas (tuck-ups) :: si la lumbar se despega | Crunch en V sentado en banco",
    ("Viernes", "Woodchopper polea baja → alta (explosivo)"):
        "Woodchopper con banda elástica anclada abajo :: si la polea está ocupada | Lanzamiento de balón medicinal en diagonal hacia arriba, con el pie de atrás pivotando",
    ("Viernes", "Hollow Hold"):
        "Hollow hold con las rodillas flexionadas :: si la lumbar se despega | Dead bug con brazos extendidos",
    ("Viernes", "Sprints en bici Assault / spinning"):
        "Sprints en bici fija o de spinning :: si la Assault está ocupada | Sprints en remoergómetro, sin impacto",
    ("Viernes", "Respiración diafragmática + pelota en planta"):
        "Respiración diafragmática con botella congelada bajo la planta | Respiración diafragmática con pelota de tenis bajo la planta",
}


def filas_de_hoja(ws, dia, titulo):
    filas = []
    aviso = texto_o_vacio(ws["B4"].value).replace("⚠️", "").replace("⚠", "").strip()
    bloque_actual = None
    for fila in range(7, ws.max_row + 1):
        b, c = ws.cell(fila, 2).value, ws.cell(fila, 3).value
        if b is None and c is None:
            continue
        try:
            if b is not None and c is None:
                bloque_actual = bloque(str(b))
                continue
            if bloque_actual is None:
                raise Fallo("ejercicio antes de cualquier encabezado de bloque")
            bruto = str(b)
            nombre = nombre_ejercicio(bruto)
            grupo = grupo_de(bruto) or GRUPOS_EXTRA.get((dia, nombre), "")
            filas.append({
                "dia": dia,
                "titulo_dia": titulo if not filas else "",
                "aviso_dia": aviso if not filas else "",
                "bloque": bloque_actual,
                "ejercicio": nombre,
                "series": entero(c, "series"),
                "reps": texto_o_vacio(ws.cell(fila, 4).value),
                "tempo": texto_o_vacio(ws.cell(fila, 5).value),
                "carga": texto_o_vacio(ws.cell(fila, 6).value),
                "descanso_seg": descanso_seg(ws.cell(fila, 7).value),
                "grupo": grupo,
                "notas": texto_o_vacio(ws.cell(fila, 8).value),
                "alternativas": ALTERNATIVAS.get((dia, nombre), ""),
            })
        except Fallo as e:
            raise Fallo(f'hoja "{ws.title}", fila {fila}: {e}') from None
    return filas


def main(argv):
    if len(argv) != 3:
        print("Uso: python3 -I scripts/xlsx_a_csv.py <ruta.xlsx> <salida.csv>", file=sys.stderr)
        return 2
    origen, destino = argv[1], argv[2]
    wb = openpyxl.load_workbook(origen, read_only=False, data_only=True)

    todas = []
    for prefijo, titulo in DIAS:
        hojas = [n for n in wb.sheetnames if n.startswith(prefijo)]
        if len(hojas) != 1:
            raise Fallo(f'se esperaba una hoja que empiece con "{prefijo}" y hay {len(hojas)}')
        dia = nombre_dia(hojas[0])
        todas.extend(filas_de_hoja(wb[hojas[0]], dia, titulo))

    usadas = {(f["dia"], f["ejercicio"]) for f in todas}
    sin_alt = [k for k in usadas if not ALTERNATIVAS.get(k)]
    huerfanas = [k for k in ALTERNATIVAS if k not in usadas]
    for dia, ej in sorted(sin_alt):
        print(f'AVISO: sin alternativas: {dia} / {ej}', file=sys.stderr)
    for dia, ej in sorted(huerfanas):
        print(f'AVISO: alternativas sin ejercicio en el xlsx: {dia} / {ej}', file=sys.stderr)

    with open(destino, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNAS, lineterminator="\n")
        w.writeheader()
        w.writerows(todas)
    print(f"{len(todas)} ejercicios escritos en {destino}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Fallo as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
