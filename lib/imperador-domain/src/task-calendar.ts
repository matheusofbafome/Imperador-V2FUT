import type { Task } from '@imperador/contracts';
import { parseCivilDate } from './task-planning';

/** Date-only projection, stable in any computer timezone. No scheduling or writes. */
export function taskCalendar(tasks: readonly Task[], month: string) {
  parseCivilDate(`${month}-01`);
  const first = new Date(`${month}-01T12:00:00Z`);
  const cursor = new Date(first);
  cursor.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const byDay = new Map<string, Task[]>();
  for (const task of tasks)
    if (task.dueDate) {
      const items = byDay.get(task.dueDate) || [];
      items.push(task);
      byDay.set(task.dueDate, items);
    }
  const days = Array.from({ length: 42 }, () => {
    const valid = cursor.getUTCFullYear() >= 1 && cursor.getUTCFullYear() <= 9999;
    const date = valid ? cursor.toISOString().slice(0, 10) : `outside-${cursor.getTime()}`;
    const day = { date, inMonth: date.startsWith(`${month}-`), tasks: byDay.get(date) || [] };
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    return day;
  });
  return { days, undated: tasks.filter((task) => !task.dueDate) };
}
