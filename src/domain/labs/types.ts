export type LabSample = 'sangre' | 'orina' | 'otra'
export type LabSource = 'manual' | 'ia' | 'pdf'

export interface LabResult {
  id: string
  name: string
  sample: LabSample
  valueText: string
  unit?: string
  refText?: string
  labMark?: string
  labAlert?: boolean
}

export interface LabReport {
  id: string
  day: string
  lab?: string
  note?: string
  source: LabSource
  results: LabResult[]
  createdAt: string
  updatedAt: string
}

export const LAB_LIMITS = {
  results: 150, lab: 80, note: 1000, name: 120, valueText: 60, unit: 30, refText: 300, labMark: 80,
} as const
