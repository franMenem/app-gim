/** "Te queda Creatina para 3 días. Comprá más.", one for each active supplement running low. */
import { Link } from 'react-router-dom'
import { useReminderViews } from '../data/hooks'
import { stockWarning } from '../lib/format'

export function StockWarnings() {
  const low = useReminderViews()?.filter(v => v.reminder.isActive && v.stock?.low)
  return low?.map(({ reminder, stock }) => (
    <div key={reminder.id} className="flex items-center gap-2 rounded-xl bg-powerbg py-1 pl-3.5 pr-2">
      <p className="m-0 min-w-0 flex-1 py-2 text-[15px] text-powersoft [overflow-wrap:anywhere]">{stockWarning(reminder.name, stock!)}</p>
      <Link
        to={`/avisos/${reminder.id}/stock`}
        aria-label={`Ver la cuenta de ${reminder.name}`}
        className="flex h-11 flex-none items-center px-2 font-semibold text-power underline"
      >
        Ver
      </Link>
    </div>
  ))
}
