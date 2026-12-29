export type Pt = [number, number]

/**
 * Un miembro de dos segmentos. Con ángulos: en la pierna [tibia (tobillo→rodilla), muslo (rodilla→cadera)];
 * en el brazo [brazo (hombro→codo), antebrazo (codo→mano)]. Se miden desde la vertical hacia arriba,
 * positivo a la derecha. Con contacto: el pie o la mano van a `to` (punto del dibujo) o a `rel`
 * (desplazamiento desde la cadera o el hombro) y `bend` elige hacia qué lado dobla la articulación.
 */
export type Limb = [number, number] | { to: Pt; bend: 1 | -1 } | { rel: Pt; bend: 1 | -1 }

export type Pose = {
  /** Dónde queda la articulación de anclaje. */
  anchor: Pt
  /** Cadera→hombro. */
  torso: number
  /** Hombro→cabeza; si falta, sigue al torso. */
  neck?: number
  leg: Limb
  farLeg?: Limb
  arm: Limb
  farArm?: Limb
  /** Tobillo→punta del pie (90 = apoyado mirando a la derecha). */
  foot?: number
  farFoot?: number
  /** Balón suelto; si falta, está en las manos. */
  ball?: Pt
  /**
   * Escorzo: cuánto se ve de cada segmento cuando apunta hacia quien mira (1 = entero, en el plano).
   * En la pierna [tibia, muslo] y en el brazo [brazo, antebrazo], como los ángulos.
   */
  legShort?: [number, number]
  farLegShort?: [number, number]
  armShort?: [number, number]
  farArmShort?: [number, number]
  /** Cuánto se arquea el tronco, perpendicular a la línea cadera→hombro (positivo: a la derecha si está de pie). */
  curve?: number
}

export type Side = 'near' | 'far'
export type JointName = 'hip' | 'shoulder' | 'head' | `${Side}${'Knee' | 'Ankle' | 'Toe' | 'Elbow' | 'Hand' | 'Hip' | 'Shoulder'}`
export type Skeleton = Record<JointName, Pt>

/** Un punto del dibujo, una articulación, o una articulación corrida. */
export type Spot = Pt | JointName | { at: JointName; toward?: JointName; along?: number; dx?: number; dy?: number }

export type Tone = 'body' | 'far' | 'gear' | 'care' | 'floor'

export type Gear =
  | { kind: 'bar'; at: 'hands' | 'shoulders' | 'hips'; radius: number; offset?: Pt }
  | { kind: 'dumbbells'; only?: Side }
  /** Línea libre: cable, banda, correa, máquina o almohadón. `front` = por delante de la persona. */
  | { kind: 'path'; points: Spot[]; width?: number; tone?: Tone; dash?: string; front?: boolean }
  /** Círculo libre: pelota, rodillo, rueda, apoyo o recorrido. */
  | { kind: 'disc'; at: Spot; r: number; width?: number; tone?: Tone; dash?: string; solid?: boolean; front?: boolean }
  /** Paralelas vistas de frente: un caño con su poste bajo cada mano. */
  | { kind: 'dipbars'; y: number; xs: [number, number] }
  | { kind: 'kettlebell' }
  | { kind: 'ball'; radius: number }
  /** Disco o chaleco sobre la espalda. */
  | { kind: 'load' }
  /** Banco: tablón de `from` a `to` con patas hasta el piso (`bare` = sin patas). */
  | { kind: 'bench'; from: Pt; to: Pt; bare?: boolean }
  | { kind: 'box'; x: number; y: number; width: number }
  | { kind: 'wall'; x: number }
  /** Barra fija vista de costado (punto) o de frente (`width`). */
  | { kind: 'pullbar'; at: Pt; width?: number }
  | { kind: 'rail'; from: Pt; to: Pt }
  | { kind: 'band'; from: Pt; to: JointName }
  | { kind: 'towel'; at: Pt }
  | { kind: 'arrow'; from: Pt; to: Pt }
  /** Recuadro que muestra las manos en rombo. */
  | { kind: 'diamond'; at: Pt }

export type Phase = {
  /** Pose a la que se llega (índice en `poses`). Cada fase arranca donde terminó la anterior. */
  to: number
  /** 0 = salto directo, sin animar. */
  seconds: number
  text: string
  /** Altura extra del anclaje a mitad del recorrido (saltos). */
  lift?: number
  /** Sin frenar en las puntas: para recorridos de varios tramos (pedaleo, círculos). */
  linear?: boolean
}

type Info = {
  name: string
  /** Otros nombres con los que aparece en las rutinas. */
  aliases: string[]
  /** El ritmo en bucle; la primera arranca en `poses[0]` y la última tiene que volver ahí. */
  phases: Phase[]
  /** Pose que se muestra quieta (movimiento reducido). */
  still: number
  /** 2 o 3 cuidados cortos. */
  cues: string[]
}

/** La persona entera, de costado o de frente. */
export type BodyFigure = Info & {
  view: 'side' | 'front'
  /** Achica a la persona cuando el movimiento no entra (brazos arriba, cajón). */
  scale?: number
  anchor: JointName
  /** Apoyos que no se pueden mover en todo el movimiento. */
  fixed: JointName[]
  /** `poses[0]` es la inicial. Una sola = ejercicio que se sostiene. */
  poses: Pose[]
  gear: Gear[]
  /** Zona a cuidar: una articulación, o un punto entre dos (`at` de 0 a 1). */
  zone: { joint: JointName; toward?: JointName; at?: number }
}

export type Shape =
  | { type: 'line'; points: Pt[]; tone: Tone; width: number; dash?: string }
  | { type: 'circle'; center: Pt; r: number; tone: Tone; width: number; dash?: string; fill?: 'surface' | 'tone' }

/** Primer plano (el pie) o vista desde arriba: cada pose es el dibujo entero, con las mismas piezas en el mismo orden. */
export type SketchFigure = Info & {
  view: 'sketch'
  /** Desde dónde se mira, para rotular el dibujo (las vistas de costado y de frente no lo necesitan). */
  viewLabel?: string
  poses: Shape[][]
}

export type Figure = BodyFigure | SketchFigure
