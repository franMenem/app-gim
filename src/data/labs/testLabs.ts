/** Made-up lab reports for the tests. */
import type { LabData } from '../repositories'

export const labData = (fields: Partial<LabData> = {}): LabData => ({
  day: '2026-12-20', source: 'manual', results: [{ id: 'res1', name: 'Glucosa', sample: 'sangre', valueText: '90' }], ...fields,
})
