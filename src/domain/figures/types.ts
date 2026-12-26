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
}

export type Side = 'near' | 'far'
export type JointName = 'hip' | 'shoulder' | 'head' | `${Side}${'Knee' | 'Ankle' | 'Toe' | 'Elbow' | 'Hand' | 'Hip' | 'Shoulder'}`
export type Skeleton = Record<JointName, Pt>

export type Gear =
  | { kind: 'bar'; at: 'hands' | 'shoulders' | 'hips'; radius: number; offset?: Pt }
  | { kind: 'dumbbells'; only?: Side }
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
}

export type Figure = {
  name: string
  /** Otros nombres con los que aparece en las rutinas. */
  aliases: string[]
  view: 'side' | 'front'
  /** Achica a la persona cuando el movimiento no entra (brazos arriba, cajón). */
  scale?: number
  anchor: JointName
  /** Apoyos que no se pueden mover en todo el movimiento. */
  fixed: JointName[]
  /** `poses[0]` es la inicial. Una sola = ejercicio que se sostiene. */
  poses: Pose[]
  /** El ritmo en bucle; la primera arranca en `poses[0]` y la última tiene que volver ahí. */
  phases: Phase[]
  /** Pose que se muestra quieta (movimiento reducido). */
  still: number
  gear: Gear[]
  /** Zona a cuidar: una articulación, o un punto entre dos (`at` de 0 a 1). */
  zone: { joint: JointName; toward?: JointName; at?: number }
  /** 2 o 3 cuidados cortos. */
  cues: string[]
}
