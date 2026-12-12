import { useState } from 'react';
import { ptBR } from 'date-fns/locale';
import { Calendar } from '../../components/ui/calendar';

const PT_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('pt-BR', { weekday: 'narrow' });

export function CalendarDemo() {
  const [selected, setSelected] = useState<Date | undefined>(
    new Date(2026, 6, 20),
  );

  return (
    <div className="w-full max-w-[272px] rounded-xl border bg-card p-3">
      <Calendar
        mode="single"
        defaultMonth={new Date(2026, 6, 1)}
        selected={selected}
        onSelect={setSelected}
        locale={ptBR}
        formatters={{
          formatWeekdayName: (day) => PT_WEEKDAY_FORMATTER.format(day),
        }}
      />
    </div>
  );
}
