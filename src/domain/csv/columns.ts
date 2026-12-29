export type CsvColumn = { name: string; required: boolean; description: string }

export const CSV_COLUMNS: CsvColumn[] = [
  { name: 'dia', required: true, description: 'Agrupa los ejercicios de un día. El orden de los días es el de su primera aparición.' },
  { name: 'titulo_dia', required: false, description: 'Título del día. Se toma el primero que no esté vacío.' },
  { name: 'aviso_dia', required: false, description: 'Aviso del día. Se toma el primero que no esté vacío.' },
  { name: 'bloque', required: true, description: 'Sección dentro del día (entrada en calor, fuerza, etc.).' },
  { name: 'ejercicio', required: true, description: 'Nombre del ejercicio.' },
  { name: 'series', required: true, description: 'Cantidad de series, un número entero de 1 o más.' },
  { name: 'reps', required: true, description: 'Repeticiones o tiempo: "5", "8-10", "6 c/lado", "30 seg".' },
  { name: 'tempo', required: false, description: 'Tempo de ejecución.' },
  { name: 'carga', required: false, description: 'Carga objetivo: texto libre ("Sem 1-2: 75 kg") o un porcentaje de tu RM ("75%", "70/75/80%" uno por serie, o "Sem 1-2: 70% · Sem 3-4: 75%").' },
  { name: 'descanso_seg', required: false, description: 'Descanso en segundos. Vacío significa sin cronómetro.' },
  { name: 'grupo', required: false, description: 'Filas seguidas del mismo día con el mismo valor forman un par o superserie.' },
  { name: 'notas', required: false, description: 'Notas técnicas del ejercicio.' },
  { name: 'alternativas', required: false, description: 'Opciones separadas con |. Cada una puede llevar una nota después de ::.' },
]
