import { useState } from "react"

import { MonthPicker } from "../../components/ui/month-picker"
import { Stack } from "../parts"

export function MonthPickerDemo() {
  const [selectedMonth, setSelectedMonth] = useState("2026-07")
  const [emptyMonth, setEmptyMonth] = useState("")

  return (
    <div className="space-y-6 rounded-xl border bg-card p-6 text-card-foreground">
      <Stack label="Selected month · Portuguese">
        <div className="w-full max-w-[240px] rounded-lg border bg-popover p-3">
          <MonthPicker
            value={selectedMonth}
            locale="pt-BR"
            labels={{
              previousYear: "Ano anterior",
              nextYear: "Próximo ano",
              clear: "Limpar mês",
            }}
            onChange={setSelectedMonth}
            onClear={() => setSelectedMonth("")}
          />
        </div>
      </Stack>
      <Stack label="No selection">
        <div className="w-full max-w-sm rounded-lg border bg-popover p-3">
          <MonthPicker
            value={emptyMonth || undefined}
            locale="en"
            onChange={setEmptyMonth}
          />
        </div>
      </Stack>
    </div>
  )
}
