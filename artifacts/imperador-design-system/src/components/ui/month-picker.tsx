"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { Button } from "./button"
import { cn } from "../../lib/utils"

export type MonthPickerLabels = {
  previousYear: string
  nextYear: string
  clear: string
}

export type MonthPickerProps = {
  /** Selected month in YYYY-MM format. */
  value?: string
  onChange: (value: string) => void
  onClear?: () => void
  locale?: string
  labels?: Partial<MonthPickerLabels>
  className?: string
}

const DEFAULT_LABELS: MonthPickerLabels = {
  previousYear: "Previous year",
  nextYear: "Next year",
  clear: "Clear month",
}

function getValidMonth(value?: string) {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return undefined
  const month = Number(value.slice(5, 7))
  return month >= 1 && month <= 12 ? value : undefined
}

function formatMonth(year: number, monthIndex: number, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "short" })
    .format(new Date(year, monthIndex, 1))
    .replace(/\.$/, "")
}

function formatYear(year: number) {
  return String(year).padStart(4, "0")
}

function MonthPicker({
  value,
  onChange,
  onClear,
  locale = "en",
  labels,
  className,
}: MonthPickerProps) {
  const selectedValue = getValidMonth(value)
  const initialYear = selectedValue
    ? Number(selectedValue.slice(0, 4))
    : new Date().getFullYear()
  const [year, setYear] = React.useState(initialYear)
  const resolvedLabels = { ...DEFAULT_LABELS, ...labels }

  React.useEffect(() => {
    setYear(initialYear)
  }, [initialYear])

  const months = React.useMemo(
    () => Array.from({ length: 12 }, (_, index) => formatMonth(year, index, locale)),
    [locale, year],
  )

  return (
    <div className={cn("w-full min-w-0", className)}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-10 w-10 shrink-0"
          aria-label={resolvedLabels.previousYear}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setYear((current) => current - 1)
          }}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <strong className="text-control font-semibold tabular-nums text-popover-foreground">
          {formatYear(year)}
        </strong>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-10 w-10 shrink-0"
          aria-label={resolvedLabels.nextYear}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            setYear((current) => current + 1)
          }}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {months.map((month, index) => {
          const monthValue = `${formatYear(year)}-${String(index + 1).padStart(2, "0")}`
          const selected = monthValue === selectedValue

          return (
            <Button
              key={monthValue}
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10 w-full border-border bg-muted/60 px-2 text-xs capitalize text-popover-foreground hover:bg-accent hover:text-accent-foreground data-[selected=true]:border-primary data-[selected=true]:bg-primary data-[selected=true]:font-semibold data-[selected=true]:text-primary-foreground"
              data-selected={selected}
              aria-label={`${month} ${formatYear(year)}`}
              aria-pressed={selected}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                onChange(monthValue)
              }}
            >
              {month}
            </Button>
          )
        })}
      </div>

      {onClear && selectedValue ? (
        <div className="mt-2.5 border-t border-border pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-10 w-full text-muted-foreground"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onClear()
            }}
          >
            {resolvedLabels.clear}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export { MonthPicker }
