import type { ReactNode } from 'react';
import './record-list.css';

export function RecordList<T>({
  rows,
  rowKey,
  title,
  description,
  context,
  currentId,
}: {
  rows: readonly T[];
  rowKey(row: T): string;
  title(row: T): ReactNode;
  description?(row: T): ReactNode;
  context?(row: T): ReactNode;
  currentId?: string;
}) {
  return (
    <ul className="engine-record-list">
      {rows.map((row) => (
        <li key={rowKey(row)} data-current={rowKey(row) === currentId || undefined}>
          <div className="engine-record-copy">
            <div className="engine-record-title">{title(row)}</div>
            {description && <div className="engine-record-description">{description(row)}</div>}
          </div>
          {context && <div className="engine-record-context">{context(row)}</div>}
        </li>
      ))}
    </ul>
  );
}
export function ListReader({ list, reader }: { list: ReactNode; reader?: ReactNode }) {
  return (
    <div className="engine-reader-layout" data-open={Boolean(reader)}>
      <div className="engine-reader-layout-inner">
        <div className="engine-reader-list">{list}</div>
        {reader && <div className="engine-reader-content">{reader}</div>}
      </div>
    </div>
  );
}
